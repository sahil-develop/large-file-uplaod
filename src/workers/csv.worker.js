const { Worker } = require('bullmq');
const fs = require('fs');
const path = require('path');
const csv = require('csv-parser');
const { z } = require('zod');

const Import = require('../models/Import');
const Contact = require('../models/Contact');
const config = require('../config/env');
const logger = require('../utils/logger');

// Redis connection
const connection = {
  host: config.REDIS_HOST,
  port: config.REDIS_PORT,
  maxRetriesPerRequest: null,
};

const BATCH_SIZE = 1000;
const ERRORS_DIR = path.join(__dirname, '../../storage/errors');

// Zod validation schema
const rowSchema = z.object({
  name: z.string().min(1),
  email: z.string().email(),
  phone: z.string().min(1),
});

const processCsvImport = async (job) => {
  const { importId } = job.data;

  console.log('WORKER: started', importId);

  // --------------------------------------------------
  // 1. Find import record
  // --------------------------------------------------

  const importRecord = await Import.findById(importId);

  console.log('WORKER: import found:', !!importRecord);

  if (!importRecord) {
    throw new Error(`Import ${importId} not found`);
  }

  if (importRecord.status === 'CANCELLED') {
    console.log('WORKER: import already cancelled');
    return { success: false, cancelled: true };
  }

  // --------------------------------------------------
  // 2. Make sure error directory exists
  // --------------------------------------------------

  await fs.promises.mkdir(ERRORS_DIR, {
    recursive: true,
  });

  // --------------------------------------------------
  // 3. Set PROCESSING
  // --------------------------------------------------

  importRecord.status = 'PROCESSING';
  await importRecord.save();

  console.log('WORKER: status saved as PROCESSING');

  // --------------------------------------------------
  // 4. Error file
  // --------------------------------------------------

  const errorFilePath = path.join(
    ERRORS_DIR,
    `${importId}-errors.csv`
  );

  const errorStream = fs.createWriteStream(errorFilePath);

  await new Promise((resolve, reject) => {
    errorStream.once('open', resolve);
    errorStream.once('error', reject);

    errorStream.write('name,email,phone,error\n');
  });

  console.log('WORKER: error stream ready');

  // --------------------------------------------------
  // Counters
  // --------------------------------------------------

  let batch = [];

  let totalRows = 0;
  let validRowsCount = 0;
  let invalidRowsCount = 0;
  let duplicateRowsCount = 0;

  // --------------------------------------------------
  // Helper: write error row
  // --------------------------------------------------

  const writeErrorRow = (data, reason) => {
    const name = String(data.name || '').replace(/"/g, '""');
    const email = String(data.email || '').replace(/"/g, '""');
    const phone = String(data.phone || '').replace(/"/g, '""');
    const error = String(reason || '').replace(/"/g, '""');

    errorStream.write(
      `"${name}","${email}","${phone}","${error}"\n`
    );
  };

  // --------------------------------------------------
  // Helper: flush current batch
  // --------------------------------------------------

  const flushBatch = async () => {
    if (batch.length === 0) {
      return;
    }

    console.log(
      `WORKER: flushing batch of ${batch.length} rows`
    );

    // Check cancellation
    const currentImport = await Import.findById(importId)
      .select('status');

    if (
      currentImport &&
      currentImport.status === 'CANCELLED'
    ) {
      throw new Error('Import cancelled');
    }

    const currentBatch = batch;

    // Clear immediately so we don't accidentally process
    // the same batch twice.
    batch = [];

    const operations = currentBatch.map((row) => ({
      insertOne: {
        document: row,
      },
    }));

    try {
      const result = await Contact.bulkWrite(
        operations,
        {
          ordered: false,
        }
      );

      validRowsCount += result.insertedCount || 0;

      console.log(
        `WORKER: batch inserted: ${result.insertedCount || 0
        }`
      );
    } catch (err) {
      // Mongo duplicate key error
      if (
        err.code === 11000 ||
        err.name === 'MongoBulkWriteError' ||
        err.name === 'BulkWriteError'
      ) {
        const insertedCount =
          err.result?.nInserted ??
          err.result?.insertedCount ??
          0;

        validRowsCount += insertedCount;

        const writeErrors = err.writeErrors || [];

        duplicateRowsCount += writeErrors.length;

        console.log(
          `WORKER: duplicate rows: ${writeErrors.length}`
        );

        for (const writeError of writeErrors) {
          const index = writeError.index;

          const doc = currentBatch[index];

          if (doc) {
            writeErrorRow(
              doc,
              'Duplicate phone number'
            );
          }
        }
      } else {
        throw err;
      }
    }

    // --------------------------------------------------
    // Update Mongo progress
    // --------------------------------------------------

    importRecord.processedRows = totalRows;
    importRecord.validRows = validRowsCount;
    importRecord.invalidRows = invalidRowsCount;
    importRecord.duplicateRows = duplicateRowsCount;

    // We don't know total rows until the CSV finishes,
    // so progress here is based on processed rows.
    if (importRecord.totalRows > 0) {
      importRecord.progress = Math.min(
        100,
        Math.round(
          (totalRows / importRecord.totalRows) * 100
        )
      );
    }

    await importRecord.save();

    // --------------------------------------------------
    // Update BullMQ progress
    // --------------------------------------------------

    await job.updateProgress({
      processedRows: totalRows,
      validRows: validRowsCount,
      invalidRows: invalidRowsCount,
      duplicateRows: duplicateRowsCount,
    });

    console.log(
      `WORKER: progress updated: ${totalRows}`
    );
  };

  // --------------------------------------------------
  // 5. Process CSV
  // --------------------------------------------------

  try {
    console.log(
      'WORKER: opening file:',
      importRecord.filePath
    );

    // Check that file exists
    await fs.promises.access(
      importRecord.filePath,
      fs.constants.R_OK
    );

    console.log('WORKER: file exists');

    const readStream = fs.createReadStream(
      importRecord.filePath
    );

    readStream.on('error', (err) => {
      console.error(
        'WORKER: read stream error:',
        err
      );
    });

    const stream = readStream.pipe(csv());

    stream.on('error', (err) => {
      console.error(
        'WORKER: CSV parser error:',
        err
      );
    });

    console.log('WORKER: CSV stream created');

    // --------------------------------------------------
    // Sequential processing
    // --------------------------------------------------

    for await (const data of stream) {
      totalRows++;

      // ------------------------------------------------
      // Validate row
      // ------------------------------------------------

      const validation = rowSchema.safeParse(data);

      if (!validation.success) {
        invalidRowsCount++;

        const reason = validation.error.issues
          .map((issue) => {
            const field = issue.path[0] || 'row';

            return `${field}: ${issue.message}`;
          })
          .join('; ');

        writeErrorRow(data, reason);

        continue;
      }

      // ------------------------------------------------
      // Valid row
      // ------------------------------------------------

      batch.push({
        name: validation.data.name,
        email: validation.data.email,
        phone: validation.data.phone,
        importId: importRecord._id,
      });

      // ------------------------------------------------
      // Flush every 1000 rows
      // ------------------------------------------------

      if (batch.length >= BATCH_SIZE) {
        await flushBatch();
      }
    }

    console.log(
      `WORKER: CSV reading finished. Total rows: ${totalRows}`
    );

    // --------------------------------------------------
    // Flush remaining rows
    // --------------------------------------------------

    await flushBatch();

    console.log('WORKER: final batch flushed');

    // --------------------------------------------------
    // Close error stream
    // --------------------------------------------------

    await new Promise((resolve, reject) => {
      errorStream.once('finish', resolve);
      errorStream.once('error', reject);

      errorStream.end();
    });

    console.log('WORKER: error stream closed');

    // --------------------------------------------------
    // Mark completed
    // --------------------------------------------------

    importRecord.status = 'COMPLETED';

    importRecord.totalRows = totalRows;
    importRecord.processedRows = totalRows;
    importRecord.validRows = validRowsCount;
    importRecord.invalidRows = invalidRowsCount;
    importRecord.duplicateRows = duplicateRowsCount;
    importRecord.progress = 100;

    if (
      invalidRowsCount > 0 ||
      duplicateRowsCount > 0
    ) {
      importRecord.errorFilePath = errorFilePath;
    } else {
      // No errors, remove empty error file
      try {
        await fs.promises.unlink(errorFilePath);
      } catch (err) {
        if (err.code !== 'ENOENT') {
          logger.warn(
            `Could not delete error file: ${err.message}`
          );
        }
      }
    }

    await importRecord.save();

    console.log(
      `WORKER: COMPLETED import ${importId}`
    );

    return {
      success: true,
      processed: totalRows,
      valid: validRowsCount,
      invalid: invalidRowsCount,
      duplicates: duplicateRowsCount,
    };
  } catch (err) {
    console.error(
      `WORKER: processing failed for ${importId}:`,
      err
    );

    // Try to close error stream
    if (!errorStream.destroyed) {
      errorStream.end();
    }

    throw err;
  }
};

// ------------------------------------------------------
// BullMQ Worker
// ------------------------------------------------------

const worker = new Worker(
  'csv-import',
  processCsvImport,
  {
    connection,
    concurrency: 5,
  }
);

// ------------------------------------------------------
// Worker events
// ------------------------------------------------------

worker.on('completed', (job, result) => {
  logger.info(
    `Job with id ${job?.id} has been completed`
  );

  console.log(
    'WORKER COMPLETED:',
    job?.id,
    result
  );
});

worker.on('failed', async (job, err) => {
  logger.error(
    `Job with id ${job?.id} has failed with ${err?.message || 'Unknown error'
    }`
  );

  console.error(
    'WORKER FAILED:',
    job?.id,
    err
  );

  if (job?.data?.importId) {
    try {
      await Import.findByIdAndUpdate(
        job.data.importId,
        {
          status: 'FAILED',
        }
      );
    } catch (dbErr) {
      logger.error(
        `Error updating import status to FAILED: ${dbErr.message
        }`
      );
    }
  }
});

worker.on('error', (err) => {
  logger.error(
    `BullMQ worker error: ${err.message}`
  );

  console.error(
    'BULLMQ WORKER ERROR:',
    err
  );
});

worker.on('stalled', (jobId) => {
  logger.warn(
    `BullMQ job ${jobId} has stalled`
  );

  console.warn(
    `WORKER STALLED: ${jobId}`
  );
});

// ------------------------------------------------------
// Export
// ------------------------------------------------------

module.exports = worker;