const importService = require('../services/import.service');
const fs = require('fs');
const { AppError } = require('../middleware/error.middleware');

const uploadCsv = async (req, res, next) => {
  try {
    const result = await importService.uploadCsv(req);
    // Return 202 Accepted as processing happens in background
    res.status(202).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

const getImportStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await importService.getImportStatus(id);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

const getImportErrors = async (req, res, next) => {
  try {
    const { id } = req.params;
    const importRecord = await importService.getImportStatus(id);
    
    if (!importRecord.errorFilePath) {
      return next(new AppError('No errors file exists for this import', 404, 'ERRORS_NOT_FOUND'));
    }

    if (!fs.existsSync(importRecord.errorFilePath)) {
      return next(new AppError('Errors file not found on disk', 404, 'FILE_NOT_FOUND'));
    }

    res.download(importRecord.errorFilePath, `errors-${importRecord.fileName}`, (err) => {
      if (err) {
        next(new AppError('Error downloading file', 500, 'DOWNLOAD_ERROR'));
      }
    });
  } catch (error) {
    next(error);
  }
};

const deleteImport = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await importService.deleteImport(id);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  uploadCsv,
  getImportStatus,
  getImportErrors,
  deleteImport,
};
