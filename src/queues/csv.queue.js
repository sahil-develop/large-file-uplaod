const { Queue } = require('bullmq');
const config = require('../config/env');
const logger = require('../utils/logger');

const connection = {
  host: config.REDIS_HOST,
  port: config.REDIS_PORT,
  maxRetriesPerRequest: null,
};

const csvQueue = new Queue('csv-import', { 
  connection,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 5000,
    },
    removeOnComplete: true,
  }
});

csvQueue.on('error', (err) => {
  logger.error(`BullMQ CSV Queue Error: ${err.message}`);
});

module.exports = csvQueue;
