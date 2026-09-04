const express = require('express');
const router = express.Router();
const uploadController = require('../controllers/upload.controller');

router.post('/initiate', uploadController.initiateUpload);
router.post('/:uploadId/chunk', uploadController.uploadChunk);
router.get('/:uploadId/status', uploadController.getUploadStatus);
router.post('/:uploadId/complete', uploadController.completeUpload);
router.delete('/:uploadId', uploadController.deleteUpload);

module.exports = router;
