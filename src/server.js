const http = require('http');
const app = require('./app');
const config = require('./config/env');
const logger = require('./utils/logger');
const { connectDB, disconnectDB } = require('./config/db');
const redisClient = require('./config/redis');
const csvWorker = require('./workers/csv.worker'); // Initialize worker

// Server setup
const server = http.createServer(app);

const startServer = async () => {
  await connectDB();
  
  server.listen(config.PORT, () => {
    logger.info(`Server running in ${config.NODE_ENV} mode on port ${config.PORT}`);
  });
};

startServer();

// Graceful Shutdown
const shutdown = async (signal) => {
  logger.info(`Received ${signal}. Shutting down gracefully...`);
  
  server.close(async () => {
    logger.info('HTTP server closed.');
    
    try {
      await disconnectDB();
      logger.info('MongoDB disconnected.');
      
      redisClient.quit();
      logger.info('Redis disconnected.');
      
      await csvWorker.close();
      logger.info('BullMQ worker closed.');
      
      process.exit(0);
    } catch (err) {
      logger.error('Error during shutdown', err);
      process.exit(1);
    }
  });

  // Force close if it takes too long
  setTimeout(() => {
    logger.error('Could not close connections in time, forcefully shutting down');
    process.exit(1);
  }, 10000);
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason, promise) => {
  logger.error({ reason, promise }, 'Unhandled Rejection');
  shutdown('unhandledRejection');
});

process.on('uncaughtException', (error) => {
  logger.error(error, 'Uncaught Exception');
  shutdown('uncaughtException');
});
