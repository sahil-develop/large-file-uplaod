const express = require('express');
const router = express.Router();
const fileController = require('../controllers/file.controller');

router.post('/upload', fileController.uploadFile);
router.get('/:id/status', fileController.getFileStatus);
router.get('/:id', fileController.getFileStatus);
router.get('/:id/download', fileController.downloadFile);
router.delete('/:id', fileController.deleteFile);

module.exports = router;
