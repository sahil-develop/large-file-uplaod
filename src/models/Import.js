const mongoose = require('mongoose');

const importSchema = new mongoose.Schema({
  fileName: {
    type: String,
    required: true,
  },
  filePath: {
    type: String,
    required: true,
  },
  errorFilePath: {
    type: String,
  },
  status: {
    type: String,
    enum: ['UPLOADED', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED'],
    default: 'UPLOADED',
  },
  totalRows: { type: Number, default: 0 },
  processedRows: { type: Number, default: 0 },
  validRows: { type: Number, default: 0 },
  invalidRows: { type: Number, default: 0 },
  duplicateRows: { type: Number, default: 0 },
  progress: { type: Number, default: 0 },
}, {
  timestamps: true,
});

importSchema.index({ status: 1 });
importSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Import', importSchema);
