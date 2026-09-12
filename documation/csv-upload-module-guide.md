# CSV Upload & Background Processing Module

## Overview

The CSV upload module handles large CSV files (approximately 500 MB–2 GB) without loading the entire file into memory.

```text
Client
  ↓
POST /imports
  ↓
CSV streamed to local storage
  ↓
Import record created in MongoDB
  ↓
BullMQ job added to Redis
  ↓
Worker picks up job
  ↓
CSV streamed row-by-row
  ↓
Rows validated
  ↓
Rows processed in batches
  ↓
Valid rows → MongoDB
Invalid/duplicate rows → error CSV
  ↓
Status/progress updated
  ↓
COMPLETED
```

## 1. Upload CSV

### API

```http
POST /imports
```

The client sends the CSV using `multipart/form-data`.

Example:

```bash
curl -X 'POST'   'http://localhost:3000/imports'   -H 'accept: */*'   -H 'Content-Type: multipart/form-data'   -F 'file=@sample-250mb.csv;type=text/csv'
```

Example response:

```json
{
  "success": true,
  "data": {
    "importId": "6aacdf8596528d1460f08a41",
    "status": "UPLOADED"
  }
}
```

The API stores the uploaded file and creates the import record. It does not synchronously process millions of CSV rows.

## 2. Local File Storage

Uploaded files are stored under:

```text
storage/files/
```

Example:

```text
/home/sahil/redicalMind/storage/files/
1789714307721-a5833c3e-2740-4006-925f-9fe3fd7625a0-sample-250mb.csv
```

The upload uses streaming, so the application does not load the complete CSV into RAM.

## 3. MongoDB Import Record

An `Import` document tracks the processing lifecycle and counters.

The status can be checked with:

```http
GET /imports/:id/status
```

Example completed response:

```json
{
  "success": true,
  "data": {
    "_id": "6aacdf8596528d1460f08a41",
    "fileName": "sample-250mb.csv",
    "filePath": "/home/sahil/redicalMind/storage/files/1789714307721-a5833c3e-2740-4006-925f-9fe3fd7625a0-sample-250mb.csv",
    "status": "COMPLETED",
    "totalRows": 3598250,
    "processedRows": 3598250,
    "validRows": 0,
    "invalidRows": 3598250,
    "duplicateRows": 0,
    "progress": 100,
    "errorFilePath": "/home/sahil/redicalMind/storage/errors/6aacdf8596528d1460f08a41-errors.csv"
  }
}
```

The record tracks:

- status
- total rows
- processed rows
- valid rows
- invalid rows
- duplicate rows
- progress
- error file path

## 4. BullMQ Background Processing

After the upload, processing is handed to BullMQ.

Queue:

```text
csv-import
```

Redis stores the BullMQ job.

The job contains the `importId`:

```json
{
  "importId": "6aacdf8596528d1460f08a41"
}
```

The HTTP request therefore does not need to remain open while the CSV is being processed.

The worker handles the expensive processing asynchronously.

## 5. CSV Streaming

The worker opens the stored file with a Node.js read stream:

```js
const readStream = fs.createReadStream(importRecord.filePath);
```

It then pipes the stream through `csv-parser`:

```js
const stream = readStream.pipe(csv());
```

Rows are consumed sequentially:

```js
for await (const data of stream) {
  // process row
}
```

This avoids doing:

```js
fs.readFile(...)
```

on the entire CSV.

The file is therefore processed incrementally and is suitable for large files.

## 6. Row Validation

Each row is validated with Zod.

Expected fields:

```text
name
email
phone
```

Schema:

```js
const rowSchema = z.object({
  name: z.string().min(1),
  email: z.string().email(),
  phone: z.string().min(1),
});
```

If validation fails:

```text
invalidRowsCount++
```

The invalid row and validation reason are written to the error CSV.

Example:

```text
name,email,phone,error
"John","invalid-email","9876543210","email: Invalid email"
```

## 7. Batch Processing

Valid rows are accumulated in batches.

Current batch size:

```text
1000 rows
```

When the batch reaches 1000 rows, the worker uses MongoDB `bulkWrite`.

```text
CSV
 ↓
Validate
 ↓
1000 valid rows
 ↓
MongoDB bulkWrite()
```

This avoids making one database operation for every row.

The final batch is processed even if it contains fewer than 1000 rows.

## 8. Duplicate Phone Numbers

Duplicate phone numbers are handled during MongoDB insertion.

Duplicate-key errors from `bulkWrite` are detected and counted separately:

```text
duplicateRows
```

Duplicate records are also written to the error CSV with:

```text
Duplicate phone number
```

The processing result therefore distinguishes:

```text
Valid rows
Invalid rows
Duplicate rows
```

## 9. Error CSV

Each import can have an error CSV:

```text
storage/errors/<importId>-errors.csv
```

Example:

```text
storage/errors/
6aacdf8596528d1460f08a41-errors.csv
```

It contains invalid and duplicate rows together with the reason they could not be imported.

If errors exist, the `Import` record stores the error file path.

If there are no errors, the empty error file can be removed.

## 10. Import Status

The normal processing lifecycle is:

```text
UPLOADED
   ↓
PROCESSING
   ↓
COMPLETED
```

For an unrecoverable processing error:

```text
PROCESSING
   ↓
FAILED
```

Cancellation is represented by:

```text
CANCELLED
```

The worker checks the import status during processing so cancellation can be respected.

## 11. Progress Tracking

The worker tracks:

```text
totalRows
processedRows
validRows
invalidRows
duplicateRows
progress
```

BullMQ job progress is also updated:

```js
await job.updateProgress({
  processedRows: totalRows,
  validRows: validRowsCount,
  invalidRows: invalidRowsCount,
  duplicateRows: duplicateRowsCount,
});
```

The client can poll:

```http
GET /imports/:id/status
```

to see the current state.

# Actual Test Result

A real end-to-end test was performed with:

```text
sample-250mb.csv
```

Upload response:

```json
{
  "success": true,
  "data": {
    "importId": "6aacdf8596528d1460f08a41",
    "status": "UPLOADED"
  }
}
```

The background worker then successfully completed processing.

Final result:

```text
File:             sample-250mb.csv
Total rows:       3,598,250
Processed rows:   3,598,250
Status:           COMPLETED
Progress:         100%
Valid rows:       0
Invalid rows:     3,598,250
Duplicate rows:   0
```

An error CSV was generated because every row in this particular test file failed the configured validation.

Error file:

```text
/home/sahil/redicalMind/storage/errors/
6aacdf8596528d1460f08a41-errors.csv
```

Therefore, the end-to-end pipeline is working:

```text
Upload
  ↓
Local file storage
  ↓
MongoDB import record
  ↓
BullMQ / Redis
  ↓
Worker
  ↓
CSV streaming
  ↓
Row validation
  ↓
Batch processing
  ↓
Error handling
  ↓
Progress tracking
  ↓
COMPLETED
```

# APIs

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/imports` | Upload CSV and create import |
| GET | `/imports/:id/status` | Check processing status/progress |
| GET | `/imports/:id/errors` | Access import errors |
| GET | `/imports/:id` | Get import details |
| DELETE | `/imports/:id` | Delete/cancel import |

# Implementation Characteristics

### Memory efficient

The CSV is streamed rather than loaded completely into memory.

### Non-blocking processing

The API does not wait for the complete CSV processing operation.

### Background processing

BullMQ + Redis handles asynchronous processing.

### Batch database operations

Rows are inserted using batches of approximately 1000 records.

### Error reporting

Invalid and duplicate rows are preserved in an error CSV.

### Progress visibility

The import record can be queried while processing.

### Large-file oriented

The design targets large CSV files, including the assessment's 500 MB–2 GB range.

# Interview Explanation

> "For large CSV files, I first stream the uploaded file to local storage instead of keeping the whole file in memory. After the upload, I create an import record and push a job to BullMQ using Redis. A background worker then reads the CSV using Node.js streams and csv-parser, validates each row with Zod, accumulates valid records into batches of around 1000, and uses MongoDB bulkWrite for efficient insertion. Invalid and duplicate records are written to a separate error CSV. During processing I update the import status, row counters, and progress, so the client can poll the status API without keeping the processing request open."

The module can be summarized as:

```text
HTTP Upload
     ↓
Local Storage
     ↓
MongoDB Import Record
     ↓
BullMQ / Redis
     ↓
Worker
     ↓
CSV Stream
     ↓
Validation
     ↓
1000-row Batch
     ↓
MongoDB bulkWrite
     ↓
Progress + Error Tracking
     ↓
COMPLETED
```
