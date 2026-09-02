const fs = require('fs');
const path = require('path');
const { pipeline } = require('stream/promises');
const busboy = require('busboy');
const File = require('../models/File');
const config = require('../config/env');
const { generateSafeFileName } = require('../utils/file.utils');
const { AppError } = require('../middleware/error.middleware');
const logger = require('../utils/logger');

const STORAGE_DIR = path.join(__dirname, '../../storage/files');

const uploadFile = (req) => {
  return new Promise((resolve, reject) => {
    let bb;
    try {
      bb = busboy({ 
        headers: req.headers,
        limits: {
          fileSize: config.MAX_FILE_SIZE, // e.g. 5 GB
          files: 1 // only 1 file per request for this endpoint
        }
      });
    } catch (err) {
      return reject(new AppError('Invalid content-type headers for multipart/form-data', 400, 'INVALID_HEADERS'));
    }

    let fileProcessed = false;

    bb.on('file', async (name, fileStream, info) => {
      const { filename, encoding, mimeType } = info;
      fileProcessed = true;
      
      const expectedSize = parseInt(req.headers['content-length'], 10);
      if (isNaN(expectedSize) || expectedSize > config.MAX_FILE_SIZE) {
        fileStream.resume(); // drain stream
        return reject(new AppError('File size exceeds maximum allowed size or content-length not set', 413, 'PAYLOAD_TOO_LARGE'));
      }

      const storedName = generateSafeFileName(filename);
      const filePath = path.join(STORAGE_DIR, storedName);

      // Create initial DB record
      const fileRecord = new File({
        originalName: filename,
        storedName,
        path: filePath,
        mimeType,
        size: expectedSize,
        status: 'UPLOADING',
        progress: {
          uploadedBytes: 0,
          totalBytes: expectedSize,
          percentage: 0
        }
      });
      
      await fileRecord.save();
      const fileId = fileRecord._id;

      let uploadedBytes = 0;
      let lastReportedPercentage = 0;

      // Track progress
      fileStream.on('data', (data) => {
        uploadedBytes += data.length;
        const percentage = Math.floor((uploadedBytes / expectedSize) * 100);
        
        // Update DB progress every 5% to avoid hammering the DB
        if (percentage >= lastReportedPercentage + 5) {
          lastReportedPercentage = percentage;
          // Fire and forget. Add status: 'UPLOADING' to prevent racing with the final complete update.
          File.updateOne(
            { _id: fileId, status: 'UPLOADING' },
            {
              'progress.uploadedBytes': uploadedBytes,
              'progress.percentage': percentage
            }
          ).catch(err => logger.error(`Error updating progress for ${fileId}: ${err.message}`));
        }
      });

      fileStream.on('limit', async () => {
        // File exceeded busboy size limit
        await File.updateOne({ _id: fileId }, { status: 'FAILED' });
        fs.unlink(filePath, () => {}); // clean up partial file
        reject(new AppError('File size exceeds maximum allowed size', 413, 'PAYLOAD_TOO_LARGE'));
      });

      const writeStream = fs.createWriteStream(filePath);

      try {
        await pipeline(fileStream, writeStream);
        
        // Final update upon successful pipeline, explicitly setting 100% progress
        const finalFile = await File.findByIdAndUpdate(
          fileId,
          { 
            status: 'UPLOADED',
            'progress.uploadedBytes': uploadedBytes,
            'progress.percentage': 100,
            size: uploadedBytes // Use the actual payload size, not the multipart size
          },
          { new: true }
        );
        resolve(finalFile);
      } catch (err) {
        await File.updateOne({ _id: fileId }, { status: 'FAILED' });
        fs.unlink(filePath, () => {});
        reject(new AppError(`File stream error: ${err.message}`, 500, 'STREAM_ERROR'));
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

const getFileStatus = async (id) => {
  const file = await File.findById(id);
  if (!file) throw new AppError('File not found', 404, 'FILE_NOT_FOUND');
  return file;
};

const deleteFile = async (id) => {
  const file = await File.findById(id);
  if (!file) throw new AppError('File not found', 404, 'FILE_NOT_FOUND');
  
  if (fs.existsSync(file.path)) {
    fs.unlinkSync(file.path);
  }
  
  file.status = 'DELETED';
  await file.save();
  return file;
};

module.exports = {
  uploadFile,
  getFileStatus,
  deleteFile,
};
