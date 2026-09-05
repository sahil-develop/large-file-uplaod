const {
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand,
  GetObjectCommand
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const s3Client = require('../config/s3');
const config = require('../config/env');
const { AppError } = require('../middleware/error.middleware');
const { v4: uuidv4 } = require('uuid');

// Since we are not saving S3 state to Mongo per requirements (or keeping it thin),
// let's create a minimal in-memory state or use Mongo to track the S3 multipart upload ID.
// Using mongoose model here for completeness based on user prompt "Store: upload ID, S3 key, etc."
const mongoose = require('mongoose');

const s3UploadSchema = new mongoose.Schema({
  s3UploadId: { type: String, required: true },
  key: { type: String, required: true },
  fileName: { type: String, required: true },
  fileSize: { type: Number, required: true },
  contentType: { type: String, required: true },
  status: { type: String, enum: ['INITIATED', 'COMPLETED', 'FAILED', 'EXPIRED'], default: 'INITIATED' },
}, { timestamps: true });

const S3UploadModel = mongoose.model('S3Upload', s3UploadSchema);

const initiateS3Upload = async ({ fileName, fileSize, contentType }) => {
  const key = `uploads/${Date.now()}-${uuidv4()}-${fileName}`;
  
  try {
    const command = new CreateMultipartUploadCommand({
      Bucket: config.AWS.S3_BUCKET,
      Key: key,
      ContentType: contentType,
    });
    
    const response = await s3Client.send(command);
    
    const s3Upload = new S3UploadModel({
      s3UploadId: response.UploadId,
      key,
      fileName,
      fileSize,
      contentType,
    });
    
    await s3Upload.save();

    return {
      id: s3Upload._id,
      s3UploadId: response.UploadId,
      key,
    };
  } catch (error) {
    throw new AppError(`S3 Initiate Error: ${error.message}`, 500, 'S3_INITIATE_ERROR');
  }
};

const getPresignedUrl = async (id, partNumber) => {
  const upload = await S3UploadModel.findById(id);
  if (!upload) throw new AppError('Upload not found', 404, 'UPLOAD_NOT_FOUND');
  if (upload.status !== 'INITIATED') throw new AppError('Upload is not in INITIATED state', 400, 'INVALID_STATE');

  try {
    const command = new UploadPartCommand({
      Bucket: config.AWS.S3_BUCKET,
      Key: upload.key,
      PartNumber: partNumber,
      UploadId: upload.s3UploadId,
    });
    
    const presignedUrl = await getSignedUrl(s3Client, command, { expiresIn: 3600 });
    return { presignedUrl };
  } catch (error) {
    throw new AppError(`S3 Presign Error: ${error.message}`, 500, 'S3_PRESIGN_ERROR');
  }
};

const completeS3Upload = async (id, parts) => {
  const upload = await S3UploadModel.findById(id);
  if (!upload) throw new AppError('Upload not found', 404, 'UPLOAD_NOT_FOUND');
  if (upload.status !== 'INITIATED') throw new AppError('Upload is not in INITIATED state', 400, 'INVALID_STATE');

  try {
    // Sort parts by PartNumber as required by S3
    const sortedParts = parts.sort((a, b) => a.partNumber - b.partNumber).map(p => ({
      PartNumber: p.partNumber,
      ETag: p.etag,
    }));

    const command = new CompleteMultipartUploadCommand({
      Bucket: config.AWS.S3_BUCKET,
      Key: upload.key,
      UploadId: upload.s3UploadId,
      MultipartUpload: {
        Parts: sortedParts,
      },
    });

    await s3Client.send(command);
    upload.status = 'COMPLETED';
    await upload.save();

    return { id: upload._id, status: upload.status, key: upload.key };
  } catch (error) {
    throw new AppError(`S3 Complete Error: ${error.message}`, 500, 'S3_COMPLETE_ERROR');
  }
};

const getS3UploadStatus = async (id) => {
  const upload = await S3UploadModel.findById(id);
  if (!upload) throw new AppError('Upload not found', 404, 'UPLOAD_NOT_FOUND');

  // Since we don't track individual parts in the DB (relying on client), 
  // in a real prod app we could call ListPartsCommand to AWS to check actual status.
  // For now, we return basic DB status.
  return {
    id: upload._id,
    status: upload.status,
    // percentage and uploadedParts can be queried from AWS ListParts if needed,
    // but typically client manages this state until 'complete' is called.
  };
};

const getDownloadUrl = async (id) => {
  const upload = await S3UploadModel.findById(id);
  if (!upload) throw new AppError('Upload not found', 404, 'UPLOAD_NOT_FOUND');
  if (upload.status !== 'COMPLETED') throw new AppError('Upload is not completed', 400, 'INVALID_STATE');

  try {
    const command = new GetObjectCommand({
      Bucket: config.AWS.S3_BUCKET,
      Key: upload.key,
    });
    const url = await getSignedUrl(s3Client, command, { expiresIn: 3600 });
    return { url };
  } catch (error) {
    throw new AppError(`S3 Download Url Error: ${error.message}`, 500, 'S3_DOWNLOAD_ERROR');
  }
};

const deleteS3Upload = async (id) => {
  const upload = await S3UploadModel.findById(id);
  if (!upload) throw new AppError('Upload not found', 404, 'UPLOAD_NOT_FOUND');

  if (upload.status === 'INITIATED') {
    try {
      const command = new AbortMultipartUploadCommand({
        Bucket: config.AWS.S3_BUCKET,
        Key: upload.key,
        UploadId: upload.s3UploadId,
      });
      await s3Client.send(command);
    } catch (err) {
      // Ignore abort errors if it was already aborted
    }
  }

  await S3UploadModel.findByIdAndDelete(id);
  return { message: 'S3 Upload deleted' };
};

module.exports = {
  initiateS3Upload,
  getPresignedUrl,
  completeS3Upload,
  getS3UploadStatus,
  getDownloadUrl,
  deleteS3Upload,
};
