const express = require('express');
const router = express.Router();
const importController = require('../controllers/import.controller');

router.post('/', importController.uploadCsv);
router.get('/:id/status', importController.getImportStatus);
router.get('/:id', importController.getImportStatus);
router.get('/:id/errors', importController.getImportErrors);
router.delete('/:id', importController.deleteImport);

module.exports = router;
