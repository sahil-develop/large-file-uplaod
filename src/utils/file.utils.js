const path = require('path');
const { v4: uuidv4 } = require('uuid');

const sanitizeFileName = (originalName) => {
  // Remove any path traversal components
  const baseName = path.basename(originalName);
  // Replace anything that is not alphanumeric, dot, or dash with underscore
  return baseName.replace(/[^a-zA-Z0-9.-]/g, '_');
};

const generateSafeFileName = (originalName) => {
  const sanitized = sanitizeFileName(originalName);
  const ext = path.extname(sanitized);
  const nameWithoutExt = path.basename(sanitized, ext);
  
  // E.g., timestamp-uuid-filename.ext
  return `${Date.now()}-${uuidv4()}-${nameWithoutExt}${ext}`;
};

module.exports = {
  sanitizeFileName,
  generateSafeFileName
};
