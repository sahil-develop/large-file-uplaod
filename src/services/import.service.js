const fs = require('fs');
const fsPromises = require('fs/promises');
const path = require('path');
const { pipeline } = require('stream/promises');
const busboy = require('busboy');
const csvQueue = require('../queues/csv.queue');
const Import = require('../models/Import');
const { generateSafeFileName } = require('../utils/file.utils');
const { AppError } = require('../middleware/error.middleware');
const config = require('../config/env');

const FILES_DIR = path.join(__dirname, '../../storage/files');
const ERRORS_DIR = path.join(__dirname, '../../storage/errors');

const uploadCsv = async (req) => {
  return new Promise((resolve, reject) => {
    let bb;
    try {
      bb = busboy({ 
        headers: req.headers,
        limits: {
          fileSize: config.MAX_FILE_SIZE,
          files: 1
        }
      });
    } catch (err) {
      return reject(new AppError('Invalid content-type headers', 400, 'INVALID_HEADERS'));
    }

    let fileProcessed = false;

    bb.on('file', async (name, fileStream, info) => {
      fileProcessed = true;
      const { filename, mimeType } = info;
      
      // Basic validation
      if (!filename.toLowerCase().endsWith('.csv')) {
        fileStream.resume();
        return reject(new AppError('Only CSV files are allowed', 400, 'INVALID_EXTENSION'));
      }

      const storedName = generateSafeFileName(filename);
      const filePath = path.join(FILES_DIR, storedName);
      const writeStream = fs.createWriteStream(filePath);

      try {
        await pipeline(fileStream, writeStream);
        
        // After successful upload to disk, create the Import record
        const importRecord = new Import({
          fileName: filename,
          filePath,
          status: 'UPLOADED',
        });
        
        await importRecord.save();

        // Enqueue the background job
        await csvQueue.add('process-import', {
          importId: importRecord._id.toString(),
        });

        resolve({ importId: importRecord._id, status: importRecord.status });
      } catch (err) {
        fs.unlink(filePath, () => {});
        reject(new AppError(`Error saving CSV file: ${err.message}`, 500, 'FILE_SAVE_ERROR'));
      }
    });

    bb.on('finish', () => {
      if (!fileProcessed) {
        reject(new AppError('No file provided', 400, 'BAD_REQUEST'));
      }
    });

    bb.on('error', (err) => {
      reject(new AppError(`Upload error: ${err.message}`, 500, 'UPLOAD_ERROR'));
    });

    req.pipe(bb);
  });
};

const getImportStatus = async (id) => {
  const importRecord = await Import.findById(id);
  if (!importRecord) throw new AppError('Import not found', 404, 'IMPORT_NOT_FOUND');
  return importRecord;
};

const deleteImport = async (id) => {
  const importRecord = await Import.findById(id);
  if (!importRecord) throw new AppError('Import not found', 404, 'IMPORT_NOT_FOUND');

  // We should theoretically cancel any running job here. 
  // For simplicity, we mark it CANCELLED so the worker can abort on next chunk.
  if (importRecord.status === 'PROCESSING') {
    importRecord.status = 'CANCELLED';
    await importRecord.save();
  }

  // Delete files
  if (fs.existsSync(importRecord.filePath)) fsPromises.unlink(importRecord.filePath).catch(() => {});
  if (importRecord.errorFilePath && fs.existsSync(importRecord.errorFilePath)) {
    fsPromises.unlink(importRecord.errorFilePath).catch(() => {});
  }

  await Import.findByIdAndDelete(id);
  return { message: 'Import deleted successfully' };
};

module.exports = {
  uploadCsv,
  getImportStatus,
  deleteImport,
};
