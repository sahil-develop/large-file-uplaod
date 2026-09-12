# S3 Multipart Upload — Complete Test Process

This document records the actual successful **2.3 GB multipart upload** test performed with the Node.js API and LocalStack.

We split the file into exactly **3 parts**, uploaded each part using a presigned URL, collected the ETags, completed the multipart upload, and generated a presigned download URL.

## 1. Check the original file size

Original file:

```text
~/Downloads/testfile.MOV
```

Command:

```bash
stat -c%s ~/Downloads/testfile.MOV
```

Actual size:

```text
2301048341 bytes
```

## 2. Create a folder for the three parts

```bash
mkdir -p ~/Downloads/"2 GB test file"
```

## 3. Split the file into exactly 3 parts

```bash
split -n 3 \
  ~/Downloads/testfile.MOV \
  ~/Downloads/"2 GB test file"/chunk-
```

The result was:

```text
chunk-aa
chunk-ab
chunk-ac
```

Check sizes:

```bash
stat -c '%n %s bytes' ~/Downloads/"2 GB test file"/chunk-*
```

Actual sizes:

```text
chunk-aa 767016114 bytes
chunk-ab 767016114 bytes
chunk-ac 767016113 bytes
```

Total:

```text
767016114
+ 767016114
+ 767016113
-----------
2301048341 bytes
```

## 4. Map local chunks to S3 part numbers

The mapping used was:

```text
chunk-aa -> Part 1
chunk-ab -> Part 2
chunk-ac -> Part 3
```

The content must match its declared part number.

## 5. Initiate the multipart upload

Endpoint:

```http
POST http://localhost:3000/s3/uploads/initiate
```

Command:

```bash
curl -X POST \
  'http://localhost:3000/s3/uploads/initiate' \
  -H 'Content-Type: application/json' \
  -d '{
    "fileName": "testfile.MOV",
    "fileSize": 2301048341,
    "contentType": "video/quicktime"
  }'
```

Successful test IDs:

### Application/Mongo ID

```text
6aacf9bf68c98ae1536cc0ec
```

### S3 multipart upload ID

```text
Pw2DrxclhaybJHEdEoUzJQpR-NdLncylnm22DynqiLDlu-63S9DadFbNk5iXWb1qNd6XgBV6niPBoQ-8gbzkeRp73H3lkKYYJECBiqDPf9yn807icS5ATf3n_h9t7QtX
```

### S3 key

```text
uploads/1789721023301-7b5d02b2-4ffa-4aa1-b7b8-059d92302728-testfile.MOV
```

The application/Mongo ID is used in the Node.js API paths. The S3 upload ID is used internally for the S3 multipart operation.

## 6. Generate Part 1 presigned URL

```bash
curl -X POST \
  'http://localhost:3000/s3/uploads/6aacf9bf68c98ae1536cc0ec/presigned-url' \
  -H 'Content-Type: application/json' \
  -d '{
    "partNumber": 1
  }'
```

Use the returned URL to upload Part 1.

## 7. Upload Part 1

```bash
curl -X PUT \
  --upload-file ~/Downloads/"2 GB test file"/chunk-aa \
  'PASTE_PART_1_PRESIGNED_URL_HERE' \
  -i
```

Actual result:

```text
HTTP 200
Content-Length: 767016114
ETag: "ecbe958bae0284c5cad0d982ec5a9b3e"
```

Part 1 ETag:

```text
"ecbe958bae0284c5cad0d982ec5a9b3e"
```

## 8. Generate Part 2 presigned URL

```bash
curl -X POST \
  'http://localhost:3000/s3/uploads/6aacf9bf68c98ae1536cc0ec/presigned-url' \
  -H 'Content-Type: application/json' \
  -d '{
    "partNumber": 2
  }'
```

## 9. Upload Part 2

```bash
curl -X PUT \
  --upload-file ~/Downloads/"2 GB test file"/chunk-ab \
  'PASTE_PART_2_PRESIGNED_URL_HERE' \
  -i
```

Actual result:

```text
HTTP 200
Content-Length: 767016114
ETag: "09d968d7177b9c6c5f67464e648bf442"
```

Part 2 ETag:

```text
"09d968d7177b9c6c5f67464e648bf442"
```

## 10. Generate Part 3 presigned URL

```bash
curl -X POST \
  'http://localhost:3000/s3/uploads/6aacf9bf68c98ae1536cc0ec/presigned-url' \
  -H 'Content-Type: application/json' \
  -d '{
    "partNumber": 3
  }'
```

## 11. Upload Part 3

```bash
curl -X PUT \
  --upload-file ~/Downloads/"2 GB test file"/chunk-ac \
  'PASTE_PART_3_PRESIGNED_URL_HERE' \
  -i
```

Actual result:

```text
HTTP 200
Content-Length: 767016113
ETag: "d9bf9a16c3234d9292a60998f3cc4e58"
```

Part 3 ETag:

```text
"d9bf9a16c3234d9292a60998f3cc4e58"
```

## 12. ETag summary

| Part | Local file | Size | ETag |
|---|---|---:|---|
| 1 | `chunk-aa` | 767016114 | `"ecbe958bae0284c5cad0d982ec5a9b3e"` |
| 2 | `chunk-ab` | 767016114 | `"09d968d7177b9c6c5f67464e648bf442"` |
| 3 | `chunk-ac` | 767016113 | `"d9bf9a16c3234d9292a60998f3cc4e58"` |

## 13. Complete the multipart upload

Endpoint:

```http
POST http://localhost:3000/s3/uploads/:id/complete
```

Command:

```bash
curl -X POST \
  'http://localhost:3000/s3/uploads/6aacf9bf68c98ae1536cc0ec/complete' \
  -H 'Content-Type: application/json' \
  -d '{
    "parts": [
      {
        "partNumber": 1,
        "etag": "\"ecbe958bae0284c5cad0d982ec5a9b3e\""
      },
      {
        "partNumber": 2,
        "etag": "\"09d968d7177b9c6c5f67464e648bf442\""
      },
      {
        "partNumber": 3,
        "etag": "\"d9bf9a16c3234d9292a60998f3cc4e58\""
      }
    ]
  }'
```

The escaped quotes are intentional because the ETags returned by S3 included quote characters.

## 14. Actual successful completion response

```json
{
  "success": true,
  "data": {
    "id": "6aacf9bf68c98ae1536cc0ec",
    "status": "COMPLETED",
    "key": "uploads/1789721023301-7b5d02b2-4ffa-4aa1-b7b8-059d92302728-testfile.MOV"
  }
}
```

This confirms that the multipart upload was completed successfully.

## 15. Generate the presigned download URL

Endpoint:

```http
GET /s3/uploads/:id/download-url
```

Command:

```bash
curl -X GET \
  'http://localhost:3000/s3/uploads/6aacf9bf68c98ae1536cc0ec/download-url' \
  -H 'accept: */*'
```

Actual successful response:

```json
{
  "success": true,
  "data": {
    "url": "http://localhost:4566/my-upload-bucket/uploads/1789721023301-7b5d02b2-4ffa-4aa1-b7b8-059d92302728-testfile.MOV?..."
  }
}
```

The full presigned URL is intentionally not stored here because its signature is temporary. The URL generated during testing was valid for 1 hour.

## 16. Download the completed object

Copy the `url` from the API response:

```bash
curl -L \
  -o ~/Downloads/testfile-downloaded.MOV \
  'PASTE_THE_PRESIGNED_DOWNLOAD_URL_HERE'
```

Check its size:

```bash
stat -c%s ~/Downloads/testfile-downloaded.MOV
```

Expected:

```text
2301048341
```

Compare with the original:

```bash
stat -c%s ~/Downloads/testfile.MOV
```

Expected:

```text
2301048341
```

## 17. Verify the downloaded file is identical

```bash
sha256sum ~/Downloads/testfile.MOV
sha256sum ~/Downloads/testfile-downloaded.MOV
```

The two SHA-256 hashes should match exactly.

## 18. Complete flow

```text
testfile.MOV
    |
    | 2301048341 bytes
    v
Split into 3 parts
    |
    +--> chunk-aa -> Part 1 -> ETag 1
    |
    +--> chunk-ab -> Part 2 -> ETag 2
    |
    +--> chunk-ac -> Part 3 -> ETag 3
    |
    v
POST /s3/uploads/initiate
    |
    v
Application ID
6aacf9bf68c98ae1536cc0ec
    |
    v
Generate presigned URLs
    |
    v
Upload parts directly to S3/LocalStack
    |
    v
Collect ETags
    |
    v
POST /complete
    |
    v
S3 CompleteMultipartUpload
    |
    v
Mongo status = COMPLETED
    |
    v
GET /download-url
    |
    v
Presigned download URL
    |
    v
Download completed 2.3 GB object
    |
    v
SHA-256 verification
```

## 19. Important lesson from the earlier test

An earlier test used approximately 1 MiB parts. Multipart completion failed because the non-final parts were below S3's multipart minimum part-size requirement.

The successful test used approximately:

```text
767 MB
767 MB
767 MB
```

All three parts were therefore comfortably above the minimum required size.

## 20. Successful test reference values

```text
Original file:
~/Downloads/testfile.MOV

Original size:
2301048341 bytes

Application/Mongo ID:
6aacf9bf68c98ae1536cc0ec

S3 multipart upload ID:
Pw2DrxclhaybJHEdEoUzJQpR-NdLncylnm22DynqiLDlu-63S9DadFbNk5iXWb1qNd6XgBV6niPBoQ-8gbzkeRp73H3lkKYYJECBiqDPf9yn807icS5ATf3n_h9t7QtX

S3 key:
uploads/1789721023301-7b5d02b2-4ffa-4aa1-b7b8-059d92302728-testfile.MOV

Bucket:
my-upload-bucket

LocalStack:
http://localhost:4566

Node API:
http://localhost:3000
```

## 21. APIs tested

```text
POST /s3/uploads/initiate
POST /s3/uploads/:id/presigned-url
POST /s3/uploads/:id/complete
GET  /s3/uploads/:id/download-url
```

The successful test demonstrated initiation, presigned URL generation, direct multipart uploads, ETag collection, multipart completion, MongoDB completion status, and presigned download URL generation.
