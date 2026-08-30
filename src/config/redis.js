const Redis = require('ioredis');
const config = require('./env');
const logger = require('../utils/logger');

const redisClient = new Redis({
  host: config.REDIS_HOST,
  port: config.REDIS_PORT,
  maxRetriesPerRequest: null, // Required by bullmq
});

redisClient.on('connect', () => {
  logger.info('Redis client connected');
});

redisClient.on('error', (err) => {
  logger.error('Redis connection error: ', err);
});

module.exports = redisClient;
