const mongoose = require('mongoose');

const contactSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
  },
  email: {
    type: String,
    required: true,
  },
  phone: {
    type: String,
    required: true,
    unique: true, // Crucial for idempotency and duplicate detection
  },
  importId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Import',
    required: true,
  },
}, {
  timestamps: true,
});

module.exports = mongoose.model('Contact', contactSchema);
