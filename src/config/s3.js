const { S3Client } = require('@aws-sdk/client-s3');
const config = require('./env');
const logger = require('../utils/logger');

let s3Client;

if (config.AWS.ACCESS_KEY_ID && config.AWS.SECRET_ACCESS_KEY && config.AWS.REGION) {
  if (config.AWS.PROVIDER === 'localstack') {
    s3Client = new S3Client({
      region: config.AWS.REGION,
      endpoint: config.AWS.ENDPOINT_URL || 'http://localhost:4566',
      credentials: {
        accessKeyId: config.AWS.ACCESS_KEY_ID,
        secretAccessKey: config.AWS.SECRET_ACCESS_KEY,
      },
      forcePathStyle: true, // Required for LocalStack
    });
    logger.info('LocalStack S3 Client initialized successfully');
  } else {
    s3Client = new S3Client({
      region: config.AWS.REGION,
      credentials: {
        accessKeyId: config.AWS.ACCESS_KEY_ID,
        secretAccessKey: config.AWS.SECRET_ACCESS_KEY,
      }
    });
    logger.info('AWS S3 Client initialized successfully');
  }
} else {
  logger.warn('AWS credentials not found in env, S3 functionality will fail if invoked.');
  // Create dummy client to prevent startup crash, but will throw on actual usage
  s3Client = new S3Client({ region: 'us-east-1' });
}

module.exports = s3Client;
