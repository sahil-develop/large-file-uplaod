require('dotenv').config();
const { z } = require('zod');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.string().default('3000'),
  MONGO_URI: z.string().default('mongodb://localhost:27017/file-upload-service'),
  REDIS_HOST: z.string().default('localhost'),
  REDIS_PORT: z.string().default('6379'),
  S3_PROVIDER: z.enum(['aws', 'localstack']).default('aws'),
  AWS_ENDPOINT_URL: z.string().optional(),
  AWS_REGION: z.string().optional(),
  AWS_ACCESS_KEY_ID: z.string().optional(),
  AWS_SECRET_ACCESS_KEY: z.string().optional(),
  AWS_S3_BUCKET: z.string().optional(),
  MAX_FILE_SIZE: z.string().default('5368709120'), // 5 GB
  CHUNK_SIZE: z.string().default('10485760'), // 10 MB
});

const envVars = envSchema.safeParse(process.env);

if (!envVars.success) {
  console.error('Environment variable validation error:', envVars.error.format());
  process.exit(1);
}

module.exports = {
  NODE_ENV: envVars.data.NODE_ENV,
  PORT: parseInt(envVars.data.PORT, 10),
  MONGO_URI: envVars.data.MONGO_URI,
  REDIS_HOST: envVars.data.REDIS_HOST,
  REDIS_PORT: parseInt(envVars.data.REDIS_PORT, 10),
  AWS: {
    PROVIDER: envVars.data.S3_PROVIDER,
    ENDPOINT_URL: envVars.data.AWS_ENDPOINT_URL,
    REGION: envVars.data.AWS_REGION,
    ACCESS_KEY_ID: envVars.data.AWS_ACCESS_KEY_ID,
    SECRET_ACCESS_KEY: envVars.data.AWS_SECRET_ACCESS_KEY,
    S3_BUCKET: envVars.data.AWS_S3_BUCKET,
  },
  MAX_FILE_SIZE: parseInt(envVars.data.MAX_FILE_SIZE, 10),
  CHUNK_SIZE: parseInt(envVars.data.CHUNK_SIZE, 10),
};
