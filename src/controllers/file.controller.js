const fileService = require('../services/file.service');
const { AppError } = require('../middleware/error.middleware');
const path = require('path');
const fs = require('fs');

const uploadFile = async (req, res, next) => {
  try {
    const fileRecord = await fileService.uploadFile(req);
    res.status(201).json({
      success: true,
      data: fileRecord,
    });
  } catch (error) {
    next(error);
  }
};

const getFileStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const file = await fileService.getFileStatus(id);
    res.status(200).json({
      success: true,
      data: file,
    });
  } catch (error) {
    next(error);
  }
};

const downloadFile = async (req, res, next) => {
  try {
    const { id } = req.params;
    const file = await fileService.getFileStatus(id);
    
    if (file.status !== 'UPLOADED') {
      return next(new AppError('File is not ready for download', 400, 'FILE_NOT_READY'));
    }

    if (!fs.existsSync(file.path)) {
      return next(new AppError('File not found on disk', 404, 'FILE_NOT_FOUND'));
    }

    res.download(file.path, file.originalName, (err) => {
      if (err) {
        next(new AppError('Error downloading file', 500, 'DOWNLOAD_ERROR'));
      }
    });
  } catch (error) {
    next(error);
  }
};

const deleteFile = async (req, res, next) => {
  try {
    const { id } = req.params;
    await fileService.deleteFile(id);
    res.status(200).json({
      success: true,
      data: { message: 'File deleted successfully' },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  uploadFile,
  getFileStatus,
  downloadFile,
  deleteFile,
};
