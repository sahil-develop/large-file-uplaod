const fs = require('fs');
const fsPromises = require('fs/promises');
const path = require('path');
const { pipeline } = require('stream/promises');
const busboy = require('busboy');
const Upload = require('../models/Upload');
const UploadChunk = require('../models/UploadChunk');
const config = require('../config/env');
const { generateSafeFileName } = require('../utils/file.utils');
const { AppError } = require('../middleware/error.middleware');
const logger = require('../utils/logger');

const CHUNKS_DIR = path.join(__dirname, '../../storage/chunks');
const FILES_DIR = path.join(__dirname, '../../storage/files');

const initiateUpload = async ({ fileName, fileSize, contentType, chunkSize = config.CHUNK_SIZE }) => {
  if (fileSize > config.MAX_FILE_SIZE) {
    throw new AppError('File size exceeds maximum allowed', 413, 'PAYLOAD_TOO_LARGE');
  }

  const totalChunks = Math.ceil(fileSize / chunkSize);

  const upload = new Upload({
    fileName,
    fileSize,
    contentType,
    chunkSize,
    totalChunks,
    status: 'INITIATED',
  });

  await upload.save();

  // Create a directory for this upload's chunks
  const uploadDir = path.join(CHUNKS_DIR, upload._id.toString());
  await fsPromises.mkdir(uploadDir, { recursive: true });

  return {
    uploadId: upload._id,
    chunkSize,
    totalChunks,
    status: upload.status,
  };
};

const uploadChunk = async (req, uploadId) => {
  const upload = await Upload.findById(uploadId);
  if (!upload) throw new AppError('Upload not found', 404, 'UPLOAD_NOT_FOUND');
  if (upload.status !== 'INITIATED' && upload.status !== 'UPLOADING') {
    throw new AppError('Upload is not in a valid state to receive chunks', 400, 'INVALID_STATE');
  }

  return new Promise((resolve, reject) => {
    let bb;
    try {
      bb = busboy({ headers: req.headers });
    } catch (err) {
      return reject(new AppError('Invalid content-type headers', 400, 'INVALID_HEADERS'));
    }

    let chunkNumber = null;
    let fileStreamPromise = null;
    let chunkProcessed = false;
    let fields = {};

    bb.on('field', (name, val) => {
      fields[name] = val;
      if (name === 'chunkNumber') {
        chunkNumber = parseInt(val, 10);
      }
    });

    bb.on('file', async (name, fileStream, info) => {
      chunkProcessed = true;
      // We must have chunkNumber by now, or it was sent after the file part which is bad client behavior.
      // Assuming chunkNumber is sent before the file part.
      if (chunkNumber === null && fields.chunkNumber !== undefined) {
        chunkNumber = parseInt(fields.chunkNumber, 10);
      }

      if (chunkNumber === null || isNaN(chunkNumber)) {
        fileStream.resume(); // drain
        return reject(new AppError('Missing or invalid chunkNumber (must be a number)', 400, 'INVALID_CHUNK_NUMBER'));
      }
      
      if (chunkNumber < 0 || chunkNumber >= upload.totalChunks) {
        fileStream.resume(); // drain
        return reject(new AppError(`chunkNumber ${chunkNumber} is out of bounds (totalChunks: ${upload.totalChunks})`, 400, 'INVALID_CHUNK_NUMBER'));
      }

      // Check for duplicate chunk using DB before writing to disk
      const existingChunk = await UploadChunk.findOne({ uploadId, chunkNumber });
      if (existingChunk) {
        fileStream.resume(); // drain stream
        return resolve({ chunkNumber, status: 'ALREADY_UPLOADED' });
      }

      const expectedChunkSize = chunkNumber === upload.totalChunks - 1
        ? upload.fileSize - (chunkNumber * upload.chunkSize)
        : upload.chunkSize;

      const chunkPath = path.join(CHUNKS_DIR, uploadId.toString(), `${chunkNumber}.part`);
      const writeStream = fs.createWriteStream(chunkPath);
      let bytesWritten = 0;

      fileStream.on('data', (data) => {
        bytesWritten += data.length;
      });

      try {
        fileStreamPromise = pipeline(fileStream, writeStream).then(async () => {
          if (bytesWritten > expectedChunkSize) {
            fs.unlink(chunkPath, () => {});
            throw new AppError(`Chunk size ${bytesWritten} exceeds expected size ${expectedChunkSize}`, 400, 'INVALID_CHUNK_SIZE');
          }

          try {
            await UploadChunk.create({
              uploadId,
              chunkNumber,
              size: bytesWritten,
              path: chunkPath,
              status: 'UPLOADED',
            });
          } catch (dbErr) {
            // Duplicate key error (E11000) means it was uploaded concurrently
            if (dbErr.code === 11000) {
              return { chunkNumber, status: 'ALREADY_UPLOADED' };
            }
            throw dbErr;
          }

          if (upload.status === 'INITIATED') {
            await Upload.findByIdAndUpdate(uploadId, { status: 'UPLOADING' });
          }
          return { chunkNumber, status: 'UPLOADED' };
        });
      } catch (err) {
        fs.unlink(chunkPath, () => {});
        reject(new AppError('Error writing chunk to disk', 500, 'CHUNK_WRITE_ERROR'));
      }
    });

    bb.on('finish', async () => {
      if (!chunkProcessed) {
        return reject(new AppError('No chunk file provided in request', 400, 'BAD_REQUEST'));
      }
      try {
        const result = await fileStreamPromise;
        resolve(result);
      } catch (err) {
        reject(err);
      }
    });

    bb.on('error', (err) => {
      reject(new AppError(`Chunk upload error: ${err.message}`, 500, 'UPLOAD_ERROR'));
    });

    req.pipe(bb);
  });
};

const getUploadStatus = async (uploadId) => {
  const upload = await Upload.findById(uploadId);
  if (!upload) throw new AppError('Upload not found', 404, 'UPLOAD_NOT_FOUND');

  const uploadedChunks = await UploadChunk.find({ uploadId }).sort({ chunkNumber: 1 });
  const uploadedChunkNumbers = uploadedChunks.map(c => c.chunkNumber);
  
  const missingChunks = [];
  let uploadedBytes = 0;
  
  let i = 0, j = 0;
  for (i = 0; i < upload.totalChunks; i++) {
    if (uploadedChunkNumbers[j] === i) {
      uploadedBytes += uploadedChunks[j].size;
      j++;
    } else {
      missingChunks.push(i);
    }
  }

  const percentage = upload.fileSize > 0 ? Math.floor((uploadedBytes / upload.fileSize) * 100) : 0;

  return {
    uploadId: upload._id,
    status: upload.status,
    totalChunks: upload.totalChunks,
    uploadedChunks: uploadedChunkNumbers.length,
    missingChunks,
    uploadedBytes,
    totalBytes: upload.fileSize,
    percentage,
  };
};

const completeUpload = async (uploadId) => {
  const upload = await Upload.findById(uploadId);
  if (!upload) throw new AppError('Upload not found', 404, 'UPLOAD_NOT_FOUND');
  if (upload.status === 'COMPLETED') return { status: 'COMPLETED' };

  const status = await getUploadStatus(uploadId);
  if (status.missingChunks.length > 0) {
    throw new AppError(`Cannot complete. Missing chunks: ${status.missingChunks.join(',')}`, 400, 'MISSING_CHUNKS');
  }

  // Assemble file
  const storedName = generateSafeFileName(upload.fileName);
  const finalFilePath = path.join(FILES_DIR, storedName);
  const writeStream = fs.createWriteStream(finalFilePath);

  try {
    for (let i = 0; i < upload.totalChunks; i++) {
      const chunkPath = path.join(CHUNKS_DIR, uploadId.toString(), `${i}.part`);
      if (!fs.existsSync(chunkPath)) {
         throw new Error(`Chunk file missing on disk: ${i}.part`);
      }
      
      const chunkStream = fs.createReadStream(chunkPath);
      await new Promise((resolve, reject) => {
        chunkStream.pipe(writeStream, { end: false });
        chunkStream.on('end', resolve);
        chunkStream.on('error', reject);
      });
    }
    
    writeStream.end();
    
    await new Promise((resolve, reject) => {
      writeStream.on('finish', resolve);
      writeStream.on('error', reject);
    });

    upload.status = 'COMPLETED';
    upload.finalFilePath = finalFilePath;
    await upload.save();

    // Clean up chunks
    const uploadDir = path.join(CHUNKS_DIR, uploadId.toString());
    await fsPromises.rm(uploadDir, { recursive: true, force: true }).catch(err => logger.error(`Error deleting chunks for ${uploadId}:`, err));
    await UploadChunk.deleteMany({ uploadId });

    return { status: 'COMPLETED', uploadId };
  } catch (err) {
    writeStream.end();
    fs.unlink(finalFilePath, () => {});
    upload.status = 'FAILED';
    await upload.save();
    throw new AppError(`Error assembling chunks: ${err.message}`, 500, 'ASSEMBLY_ERROR');
  }
};

const deleteUpload = async (uploadId) => {
  const upload = await Upload.findById(uploadId);
  if (!upload) throw new AppError('Upload not found', 404, 'UPLOAD_NOT_FOUND');

  // Delete chunks dir
  const uploadDir = path.join(CHUNKS_DIR, uploadId.toString());
  await fsPromises.rm(uploadDir, { recursive: true, force: true }).catch(() => {});
  
  // Delete final file if exists
  if (upload.finalFilePath && fs.existsSync(upload.finalFilePath)) {
    await fsPromises.unlink(upload.finalFilePath).catch(() => {});
  }

  await UploadChunk.deleteMany({ uploadId });
  await Upload.findByIdAndDelete(uploadId);

  return { message: 'Upload deleted successfully' };
};

module.exports = {
  initiateUpload,
  uploadChunk,
  getUploadStatus,
  completeUpload,
  deleteUpload,
};
