const uploadService = require('../services/upload.service');

const initiateUpload = async (req, res, next) => {
  try {
    const { fileName, fileSize, contentType, chunkSize } = req.body;
    
    if (!fileName || !fileSize || !contentType) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'fileName, fileSize, and contentType are required' }
      });
    }

    const result = await uploadService.initiateUpload({ fileName, fileSize, contentType, chunkSize });
    res.status(201).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

const uploadChunk = async (req, res, next) => {
  try {
    const { uploadId } = req.params;
    const result = await uploadService.uploadChunk(req, uploadId);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

const getUploadStatus = async (req, res, next) => {
  try {
    const { uploadId } = req.params;
    const status = await uploadService.getUploadStatus(uploadId);
    res.status(200).json({ success: true, data: status });
  } catch (error) {
    next(error);
  }
};

const completeUpload = async (req, res, next) => {
  try {
    const { uploadId } = req.params;
    const result = await uploadService.completeUpload(uploadId);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

const deleteUpload = async (req, res, next) => {
  try {
    const { uploadId } = req.params;
    const result = await uploadService.deleteUpload(uploadId);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  initiateUpload,
  uploadChunk,
  getUploadStatus,
  completeUpload,
  deleteUpload,
};
