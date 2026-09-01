const mongoose = require('mongoose');

const uploadSchema = new mongoose.Schema({
  fileName: {
    type: String,
    required: true,
  },
  fileSize: {
    type: Number,
    required: true,
  },
  contentType: {
    type: String,
    required: true,
  },
  chunkSize: {
    type: Number,
    required: true,
  },
  totalChunks: {
    type: Number,
    required: true,
  },
  status: {
    type: String,
    enum: ['INITIATED', 'UPLOADING', 'COMPLETED', 'FAILED'],
    default: 'INITIATED',
  },
  finalFilePath: {
    type: String,
  },
}, {
  timestamps: true,
});

uploadSchema.index({ status: 1 });
uploadSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Upload', uploadSchema);
