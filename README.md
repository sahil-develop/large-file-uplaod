# Node.js Large File Upload Backend

A production-style backend Node.js project demonstrating advanced techniques for handling large file uploads, resumable/chunked uploads, AWS S3 multipart uploads using presigned URLs, and large CSV background processing.

## 1. Project Overview

This API is designed to efficiently handle multiple large files (up to 5 GB) without running out of memory. It strictly avoids loading entire files into memory by heavily utilizing Node.js Streams, backpressure handling, and background processing with BullMQ and Redis.

## 2. Architecture

- **Node.js + Express**: Core web server handling incoming requests via stream-based parsing (`busboy`).
- **MongoDB + Mongoose**: Metadata storage for files, upload tracking, and imported CSV contacts.
- **Redis + BullMQ**: Background job queuing and processing (ideal for heavy CSV workloads).
- **AWS S3 SDK v3**: Used for generating presigned URLs, keeping Node.js out of the data path for massive files going to cloud storage.

### Directory Structure

```text
src/
  app.js (Express setup)
  server.js (HTTP server & graceful shutdown)
  config/ (env, db, redis, s3)
  controllers/ (HTTP handlers)
  middleware/ (global error handler, etc.)
  models/ (Mongoose schemas)
  queues/ (BullMQ queue definitions)
  routes/ (Express routers)
  services/ (Core business logic & stream handling)
  utils/ (File sanitization, logger)
  workers/ (BullMQ workers)
storage/
  files/ (Final local uploads)
  chunks/ (Temporary upload chunks)
  errors/ (CSV validation error files)
tests/
docs/
```

## 3. Installation

Requires Node.js v20+ and NPM.

```bash
npm install
```

## 4. Environment Variables

Copy the example file and modify as needed:

```bash
cp .env.example .env
```

Ensure `MONGO_URI` and `REDIS_HOST` are correct depending on whether you run locally or via Docker.

## 5. Running Locally

Requires a local MongoDB and Redis instance.

```bash
npm run dev
```

## 6. Running with Docker

The easiest way to test everything together.

```bash
docker compose up --build
```
This starts the Node app, MongoDB, and Redis containers.

## 7. MongoDB Setup

The app connects automatically via the URI in `.env`. Mongoose schemas define indexes on important fields like `status` and `createdAt` for fast queries, and a unique compound index on `UploadChunk` (`uploadId` + `chunkNumber`) to enforce idempotency.

## 8. Redis & BullMQ Setup

Redis handles the BullMQ queue (`csv-import`). The worker (`src/workers/csv.worker.js`) runs in the same process for this demo, configured to process up to 5 jobs concurrently, ensuring we don't overwhelm the DB.

## 9. AWS S3 Setup

Set `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`, and `AWS_S3_BUCKET` in your `.env`. If you omit them, the S3 module will fail gracefully on usage.

---

## 10. Large-File Testing Instructions & Memory Considerations

### How Streams Work Here
When a `POST /files/upload` request arrives, `busboy` parses the multipart form without buffering to RAM. We pipe (`pipeline`) the incoming stream directly to a writable stream (`fs.createWriteStream`). 
**Memory remains low and constant** regardless of whether the file is 5MB or 5GB because data chunks are flushed to disk as soon as they arrive.

### Backpressure
`pipeline` automatically handles backpressure. If the disk writes slower than the network receives, `pipeline` pauses the incoming readable stream, preventing the Node buffer from ballooning.

### Concurrency Considerations
Simultaneous large uploads are safe. Each upload gets a distinct writable stream and safe UUID-based filename. Node.js's asynchronous I/O handles disk writes efficiently in the background thread pool.

---

## 11. Module Flows & cURL Examples

### Module 1: Basic Large File Upload
Streams the payload directly to `storage/files/`.

```bash
# Upload a file
curl -X POST http://localhost:3000/files/upload \
  -H "Content-Type: multipart/form-data" \
  -F "file=@/path/to/large-video.mp4"

# Check status
curl http://localhost:3000/files/{id}/status
```

### Module 2: Chunk Upload Flow (Resumable)

1. **Initiate**: The client declares file size and chunk size.
2. **Upload Chunks**: Client sends chunks out of order or concurrently.
3. **Idempotency**: If a duplicate chunk arrives, the DB unique index rejects the second write, and we respond `ALREADY_UPLOADED` without error.
4. **Complete**: When all chunks are present, a writable stream opens for the final file, and read streams pipe each chunk sequentially.

```bash
# Initiate
curl -X POST http://localhost:3000/uploads/initiate \
  -H "Content-Type: application/json" \
  -d '{"fileName": "video.mp4", "fileSize": 104857600, "contentType": "video/mp4", "chunkSize": 10485760}'

# Upload chunk (e.g. chunk 0)
curl -X POST http://localhost:3000/uploads/{uploadId}/chunk \
  -H "Content-Type: multipart/form-data" \
  -F "chunkNumber=0" \
  -F "file=@/path/to/chunk0.part"

# Complete
curl -X POST http://localhost:3000/uploads/{uploadId}/complete
```

### Module 3: S3 Multipart Flow

Node.js should not proxy 5GB of data if it's going to S3. Instead:
1. Node creates an S3 Multipart Upload.
2. Client requests a Presigned URL for Part N.
3. Client uploads directly to S3 via the URL. Node memory usage is ZERO during the upload.
4. Client informs Node to complete the upload with ETags.

```bash
# Initiate
curl -X POST http://localhost:3000/s3/uploads/initiate \
  -H "Content-Type: application/json" \
  -d '{"fileName": "huge.zip", "fileSize": 5242880000, "contentType": "application/zip"}'

# Get Presigned URL
curl -X POST http://localhost:3000/s3/uploads/{id}/presigned-url \
  -H "Content-Type: application/json" \
  -d '{"partNumber": 1}'

# Complete
curl -X POST http://localhost:3000/s3/uploads/{id}/complete \
  -H "Content-Type: application/json" \
  -d '{"parts": [{"partNumber": 1, "etag": "\"hash\""}]}'
```

### Module 4: CSV Processing Flow

1. CSV is uploaded via streams (like Module 1). The endpoint returns `202 Accepted`.
2. A BullMQ job is queued.
3. The Worker reads the CSV using `csv-parser` stream.
4. Rows are accumulated into batches of ~1000.
5. Zod validates each row.
6. Batch is inserted via `Contact.bulkWrite()`. If a phone number is a duplicate (enforced by Mongo unique index), the failed row is written to an Error CSV stream, and valid rows are committed.

```bash
# Upload CSV
curl -X POST http://localhost:3000/imports \
  -H "Content-Type: multipart/form-data" \
  -F "file=@/path/to/contacts.csv"

# Check Progress
curl http://localhost:3000/imports/{importId}/status

# Download Errors
curl http://localhost:3000/imports/{importId}/errors -o errors.csv
```

---

## 12. Security Considerations
- **Path Traversal**: Filenames are rigorously sanitized removing `..` or slashes before writing to disk.
- **UUIDs**: Server-generated names prevent accidental overwrites.
- **Rate Limiting**: `express-rate-limit` prevents spamming initiation endpoints.
- **Helmet & CORS**: Standard security headers are enabled.
- **Size Limits**: Enforced strictly before processing streams.

## 13. Error Handling
A global Express error middleware catches standard `AppError` throws and handles validation/DB errors gracefully, guaranteeing uniform JSON structures:
```json
{
  "success": false,
  "error": {
    "code": "UPLOAD_NOT_FOUND",
    "message": "Upload not found"
  }
}
```

## 14. Production Improvements

To scale this in a real production environment:
1. **Horizontal Scaling**: We'd run multiple Node.js instances behind a Load Balancer.
2. **Shared Storage**: Local storage wouldn't work across multiple instances. We would migrate Module 1 & 2 directly to Object Storage (S3/EFS).
3. **Dedicated Workers**: BullMQ workers should be extracted into their own microservice/container, separate from the API HTTP servers, allowing them to scale based on queue depth.
4. **Lifecycle Policies**: We'd set S3 bucket lifecycle rules to automatically abort incomplete multipart uploads older than 7 days, replacing the need for cron-job sweeps.
5. **CDN / Cache**: All downloads should be served via CloudFront / CDN instead of Node.js.
# RadicalMinds-large-file
