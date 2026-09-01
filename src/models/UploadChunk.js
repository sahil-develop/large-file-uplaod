const mongoose = require('mongoose');

const uploadChunkSchema = new mongoose.Schema({
  uploadId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Upload',
    required: true,
  },
  chunkNumber: {
    type: Number,
    required: true,
  },
  size: {
    type: Number,
    required: true,
  },
  path: {
    type: String,
    required: true,
  },
  status: {
    type: String,
    enum: ['UPLOADED', 'FAILED'],
    default: 'UPLOADED',
  },
}, {
  timestamps: true,
});

// Important index for enforcing idempotency on chunk uploads
uploadChunkSchema.index({ uploadId: 1, chunkNumber: 1 }, { unique: true });

module.exports = mongoose.model('UploadChunk', uploadChunkSchema);
