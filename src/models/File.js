const mongoose = require('mongoose');

const fileSchema = new mongoose.Schema({
  originalName: {
    type: String,
    required: true,
  },
  storedName: {
    type: String,
    required: true,
  },
  path: {
    type: String,
    required: true,
  },
  mimeType: {
    type: String,
    required: true,
  },
  size: {
    type: Number,
    required: true,
  },
  status: {
    type: String,
    enum: ['UPLOADING', 'UPLOADED', 'FAILED', 'DELETED'],
    default: 'UPLOADING',
  },
  progress: {
    uploadedBytes: {
      type: Number,
      default: 0,
    },
    totalBytes: {
      type: Number,
      required: true,
    },
    percentage: {
      type: Number,
      default: 0,
    }
  },
}, {
  timestamps: true,
});

// Indexes for fast retrieval
fileSchema.index({ status: 1 });
fileSchema.index({ createdAt: -1 });

module.exports = mongoose.model('File', fileSchema);
