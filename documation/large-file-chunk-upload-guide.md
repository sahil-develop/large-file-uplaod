Large File Size & Chunk Upload Command Guide

This guide shows how to:

Check the exact size of a file.

Decide how many chunks to create.

Split a large file into a specific number of chunks.

See the generated chunk files and their sizes.

Upload the chunks to the resumable upload API.

Important: The examples below use the same 0-based chunk numbering expected by the backend:
chunk 0, chunk 1, chunk 2, ...

1. Get the exact file size

On Linux, use:

stat -c%s ~/Downloads/my-large-file.bin

Example:

$ stat -c%s ~/Downloads/my-large-file.bin
1073741824

1073741824 bytes = exactly 1 GiB (commonly called 1 GB).

You can also get a human-readable size:

ls -lh ~/Downloads/my-large-file.bin

For the upload API, use the exact byte value from stat -c%s.

2. Example: Split a 1 GiB file into 5 chunks

If the file size is:

1,073,741,824 bytes

and you want:

5 chunks

the chunk size is:

ceil(1,073,741,824 / 5)
= 214,748,365 bytes

This is approximately 204.8 MiB per chunk.

Because the file size does not divide evenly by 5, the final chunk will be slightly smaller.

For the exact 1 GiB file, the chunks will be approximately:

chunk 0 = 214,748,365 bytes
chunk 1 = 214,748,365 bytes
chunk 2 = 214,748,365 bytes
chunk 3 = 214,748,365 bytes
chunk 4 = 214,748,364 bytes

Total:

214,748,365 × 4 + 214,748,364
= 1,073,741,824 bytes

3. Create a directory for the chunks

mkdir -p ~/Downloads/my-large-file-chunks

4. Split the file into 5 chunks

For an exactly 1 GiB file, use a chunk size of 214,748,365 bytes:

split -b 214748365 ~/Downloads/my-large-file.bin ~/Downloads/my-large-file-chunks/chunk_

This creates files similar to:

~/Downloads/my-large-file-chunks/
├── chunk_aa
└── chunk_ab

Check them:

ls -lh ~/Downloads/my-large-file-chunks/

Check exact sizes:

stat -c '%n %s bytes' ~/Downloads/my-large-file-chunks/*

Expected result for an exactly 1 GiB file:

chunk_aa 214748365 bytes
chunk_ab 214748365 bytes
chunk_ac 214748365 bytes
chunk_ad 214748365 bytes
chunk_ae 214748364 bytes

5. Map the generated files to API chunk numbers

The shell-generated names are not the API chunk numbers.

For this example:

chunk_aa  -> chunkNumber 0
chunk_ab  -> chunkNumber 1
chunk_ac  -> chunkNumber 2
chunk_ad  -> chunkNumber 3
chunk_ae  -> chunkNumber 4

The order in which you upload them does NOT matter.

For example, this is valid:

chunk 1 -> upload first
chunk 0 -> upload second

But the content must match the correct chunk number.

Do NOT do:

chunk_aa -> chunkNumber 1
chunk_ab -> chunkNumber 0

because that would assemble the file in the wrong order.

6. Start the resumable upload

First get the exact original file size:

FILE_SIZE=$(stat -c%s ~/Downloads/my-large-file.bin)
echo $FILE_SIZE

For the 1 GiB example:

1073741824

Then initiate the upload.

Example:

curl -X POST http://localhost:3000/uploads/initiate   -H "Content-Type: application/json"   -d '{
    "fileName": "my-large-file.bin",
    "fileSize": 1073741824,
    "contentType": "application/octet-stream",
    "chunkSize": 214748365
  }'

The server should return an upload ID, for example:

{
  "uploadId": "abc123",
  "status": "INITIATED",
  "chunkSize": 536870912,
  "totalChunks": 2
}

Save the returned uploadId.

7. Upload chunk 0

curl -X POST http://localhost:3000/uploads/abc123/chunk   -F "chunkNumber=0"   -F "file=@$HOME/Downloads/my-large-file-chunks/chunk_aa"

Expected conceptually:

chunkNumber: 0
file: chunk_aa
size: 536870912 bytes

8. Upload chunk 1

curl -X POST http://localhost:3000/uploads/abc123/chunk   -F "chunkNumber=1"   -F "file=@$HOME/Downloads/my-large-file-chunks/chunk_ab"

Expected:

chunkNumber: 1
file: chunk_ab
size: 536870912 bytes

You can also upload them in reverse order:

# First
curl -X POST http://localhost:3000/uploads/abc123/chunk   -F "chunkNumber=1"   -F "file=@$HOME/Downloads/my-large-file-chunks/chunk_ab"

# Then
curl -X POST http://localhost:3000/uploads/abc123/chunk   -F "chunkNumber=0"   -F "file=@$HOME/Downloads/my-large-file-chunks/chunk_aa"

The final assembled file is still:

chunk 0 + chunk 1

9. Check upload status

curl http://localhost:3000/uploads/abc123/status

After both chunks are uploaded, the status should conceptually show:

{
  "uploadedChunks": 2,
  "missingChunks": [],
  "uploadedBytes": 1073741824,
  "totalBytes": 1073741824,
  "percentage": 100
}

10. Complete the upload

curl -X POST http://localhost:3000/uploads/abc123/complete

The backend then:

chunk 0
   ↓
chunk 1
   ↓
assemble sequentially
   ↓
final file
   ↓
storage/files/

The important part is that the server reads:

0.part
1.part
2.part
...

in numerical order, regardless of the order in which the chunks arrived.

11. Verify the final file

After completion, find the generated final file in your configured files directory:

ls -lh storage/files/

Check its exact size:

stat -c '%n %s bytes' storage/files/*

For the 1 GiB example, the final file should be:

1073741824 bytes

12. General formula: file size + desired number of chunks

If you have:

fileSize = N bytes
numberOfChunks = C

then:

chunkSize = ceil(fileSize / numberOfChunks)

For example:

1 GiB / 2
= 536,870,912 bytes per chunk

For a file that does not divide evenly, the final chunk will be smaller.

Example:

1,000 bytes
3 chunks

chunk 0 = approximately 334 bytes
chunk 1 = approximately 334 bytes
chunk 2 = approximately 332 bytes

The exact splitting command should be based on the chosen chunk size, and the backend should validate the actual chunk sizes.

13. Easier approach when using a fixed chunk size

Your backend can also use a fixed chunk size instead of asking the user how many chunks they want.

Example: 10 MiB chunks:

split -b 10M ~/Downloads/my-large-file.bin ~/Downloads/chunks/chunk_

Then calculate:

totalChunks = ceil(fileSize / chunkSize)

For example, a 1 GiB file with 10 MiB chunks produces approximately:

102 chunks

The last chunk contains the remaining bytes.

14. Important distinction

Module 1 — single streaming upload

Original file
     ↓
HTTP request
     ↓
Node.js stream
     ↓
Disk

Cancelling the request does NOT automatically resume from the previous byte.

Module 2 — resumable/chunked upload

Original file
     ↓
split into chunks

chunk 0 ──→ API
chunk 1 ──→ API
chunk 2 ──→ API
...

If the upload is interrupted:

chunk 0 ✅
chunk 1 ✅
chunk 2 ❌
chunk 3 ❌

the client can call:

curl http://localhost:3000/uploads/<uploadId>/status

and upload only the missing chunks.

Quick Command Reference

Get exact size

stat -c%s ~/Downloads/my-large-file.bin

Create chunk directory

mkdir -p ~/Downloads/chunks

Split into a known byte size

split -b 214748365 ~/Downloads/my-large-file.bin ~/Downloads/chunks/chunk_

List chunks

ls -lh ~/Downloads/chunks/

Get exact chunk sizes

stat -c '%n %s bytes' ~/Downloads/chunks/*

Initiate upload

curl -X POST http://localhost:3000/uploads/initiate   -H "Content-Type: application/json"   -d '{
    "fileName": "my-large-file.bin",
    "fileSize": 1073741824,
    "contentType": "application/octet-stream",
    "chunkSize": 214748365
  }'

Upload a chunk

curl -X POST http://localhost:3000/uploads/<uploadId>/chunk   -F "chunkNumber=0"   -F "file=@$HOME/Downloads/chunks/chunk_aa"

Check status

curl http://localhost:3000/uploads/<uploadId>/status

Complete

curl -X POST http://localhost:3000/uploads/<uploadId>/complete

Verify final file size

stat -c '%n %s bytes' storage/files/*