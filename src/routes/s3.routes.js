const express = require('express');
const router = express.Router();
const s3Controller = require('../controllers/s3.controller');

router.post('/initiate', s3Controller.initiateS3Upload);
router.post('/:id/presigned-url', s3Controller.getPresignedUrl);
router.post('/:id/complete', s3Controller.completeS3Upload);
router.get('/:id/status', s3Controller.getS3UploadStatus);
router.get('/:id/download-url', s3Controller.getDownloadUrl);
router.delete('/:id', s3Controller.deleteS3Upload);

module.exports = router;
