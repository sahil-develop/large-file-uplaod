const s3Service = require('../services/s3.service');

const initiateS3Upload = async (req, res, next) => {
  try {
    const { fileName, fileSize, contentType } = req.body;
    
    if (!fileName || !fileSize || !contentType) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'fileName, fileSize, and contentType are required' }
      });
    }

    const result = await s3Service.initiateS3Upload({ fileName, fileSize, contentType });
    res.status(201).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

const getPresignedUrl = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { partNumber } = req.body;

    if (!partNumber || typeof partNumber !== 'number') {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'partNumber is required and must be a number' }
      });
    }

    const result = await s3Service.getPresignedUrl(id, partNumber);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

const completeS3Upload = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { parts } = req.body;

    if (!parts || !Array.isArray(parts)) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'parts array is required' }
      });
    }

    const result = await s3Service.completeS3Upload(id, parts);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

const getS3UploadStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await s3Service.getS3UploadStatus(id);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

const getDownloadUrl = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await s3Service.getDownloadUrl(id);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

const deleteS3Upload = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await s3Service.deleteS3Upload(id);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  initiateS3Upload,
  getPresignedUrl,
  completeS3Upload,
  getS3UploadStatus,
  getDownloadUrl,
  deleteS3Upload,
};
