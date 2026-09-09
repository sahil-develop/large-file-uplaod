const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const path = require('path');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yamljs');
const { errorHandler, notFoundHandler } = require('./middleware/error.middleware');

const app = express();

// Security middlewares
app.use(helmet());
app.use(cors());

// Global rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // Limit each IP to 100 requests per windowMs
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_REQUESTS',
      message: 'Too many requests from this IP, please try again after 15 minutes',
    }
  }
});
app.use(limiter);

// Health check endpoint
app.get('/health', async (req, res) => {
  const mongoose = require('mongoose');
  const redisClient = require('./config/redis');

  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    services: {
      database: mongoose.connection.readyState === 1 ? 'ok' : 'error',
      redis: redisClient.status === 'ready' ? 'ok' : 'error',
    }
  });
});

// Parsers for smaller payloads (JSON & URL-encoded)
app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: true, limit: '10kb' }));

// Swagger setup
const swaggerDocument = YAML.load(path.join(__dirname, '../docs/openapi.yaml'));
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

const fileRoutes = require('./routes/file.routes');
const uploadRoutes = require('./routes/upload.routes');
const s3Routes = require('./routes/s3.routes');
const importRoutes = require('./routes/import.routes');

app.use('/files', fileRoutes);
app.use('/uploads', uploadRoutes);
app.use('/s3/uploads', s3Routes);
app.use('/imports', importRoutes);

// Handle 404
app.use(notFoundHandler);

// Global Error Handler
app.use(errorHandler);

module.exports = app;
