const logger = require('../utils/logger');

const errorHandler = (err, req, res, next) => {
  logger.error({ err, req }, err.message || 'An unexpected error occurred');

  const status = err.status || 500;
  const errorResponse = {
    success: false,
    error: {
      code: err.code || 'INTERNAL_SERVER_ERROR',
      message: err.isOperational ? err.message : 'Internal Server Error',
    }
  };

  // If we are in development, include stack trace for non-operational errors
  if (process.env.NODE_ENV === 'development' && !err.isOperational) {
    errorResponse.error.stack = err.stack;
  }

  res.status(status).json(errorResponse);
};

const notFoundHandler = (req, res, next) => {
  res.status(404).json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: `Cannot ${req.method} ${req.originalUrl}`
    }
  });
};

class AppError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

module.exports = { errorHandler, notFoundHandler, AppError };
