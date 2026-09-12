# Local AWS S3 Setup with LocalStack

This guide documents the local AWS/S3 setup used for the S3 multipart upload assessment.

We used **LocalStack** to run an S3-compatible service locally instead of uploading assessment files to a real AWS S3 bucket.

## 1. Prerequisites

- Docker
- Node.js application
- AWS CLI v2

Check Docker:

```bash
docker --version
```

## 2. Start LocalStack

S3 was enabled on LocalStack port `4566`:

```bash
docker run --rm -d \
  --name localstack \
  -p 4566:4566 \
  -e SERVICES=s3 \
  localstack/localstack:latest
```

The LocalStack version used during testing required an authentication token. If your installation requires one:

```bash
docker run --rm -d \
  --name localstack \
  -p 4566:4566 \
  -e SERVICES=s3 \
  -e LOCALSTACK_AUTH_TOKEN="YOUR_LOCALSTACK_TOKEN" \
  localstack/localstack:latest
```

**Do not commit or share the real token.**

## 3. Verify LocalStack

```bash
docker ps
```

Then:

```bash
curl http://localhost:4566/_localstack/info
```

A successful response confirms LocalStack is running.

## 4. Install AWS CLI v2

The Ubuntu package was unavailable in the environment used for this setup, so AWS CLI v2 was installed using:

```bash
curl -fsSL https://awscli.amazonaws.com/v2/install.sh | sudo bash -s -- --system
```

Verify:

```bash
aws --version
```

## 5. Configure dummy LocalStack credentials

Run:

```bash
aws configure
```

Use:

```text
AWS Access Key ID: test
AWS Secret Access Key: test
Default region name: us-east-1
Default output format: json
```

These are LocalStack credentials, not real AWS credentials.

## 6. Create the S3 bucket

Bucket used by the application:

```text
my-upload-bucket
```

Create it:

```bash
aws --endpoint-url=http://localhost:4566 \
  s3 mb s3://my-upload-bucket
```

Verify:

```bash
aws --endpoint-url=http://localhost:4566 s3 ls
```

## 7. Application `.env`

LocalStack mode:

```env
S3_PROVIDER=localstack

AWS_REGION=us-east-1
AWS_ACCESS_KEY_ID=test
AWS_SECRET_ACCESS_KEY=test
AWS_S3_BUCKET=my-upload-bucket
AWS_ENDPOINT_URL=http://localhost:4566
```

Real AWS mode:

```env
S3_PROVIDER=aws
```

Real AWS should use the real AWS region, credentials, and bucket. Do not use the LocalStack endpoint in the AWS environment.

## 8. Node.js S3 client

In LocalStack mode the S3 client points to:

```text
http://localhost:4566
```

and uses path-style addressing (`forcePathStyle: true`).

In AWS mode it uses the normal AWS S3 endpoint.

## 9. Architecture

```text
Client
  |
  | initiate
  v
Node.js API
  |
  | CreateMultipartUpload
  v
LocalStack S3

Client
  |
  | PUT part using presigned URL
  v
LocalStack S3

Client
  |
  | complete + ETags
  v
Node.js API
  |
  | CompleteMultipartUpload
  v
LocalStack S3
```

The large file bytes go directly from the client to S3/LocalStack using presigned URLs. Node.js coordinates the multipart upload.

## 10. Useful commands

List buckets:

```bash
aws --endpoint-url=http://localhost:4566 s3 ls
```

List objects:

```bash
aws --endpoint-url=http://localhost:4566 \
  s3 ls s3://my-upload-bucket --recursive
```

Check LocalStack:

```bash
docker ps
curl http://localhost:4566/_localstack/info
```

Stop it:

```bash
docker stop localstack
```

Because the container was started with `--rm`, it is removed after stopping.

## 11. Troubleshooting

### `NoCredentials`

Run:

```bash
aws configure
```

Use `test`, `test`, `us-east-1`, and `json`.

### `aws: command not found`

Install AWS CLI v2:

```bash
curl -fsSL https://awscli.amazonaws.com/v2/install.sh | sudo bash -s -- --system
```

### LocalStack is unreachable

Check:

```bash
docker ps
curl http://localhost:4566/_localstack/info
```

### Bucket does not exist

```bash
aws --endpoint-url=http://localhost:4566 \
  s3 mb s3://my-upload-bucket
```

## Final local setup

```text
Application :3000
    |
    +-- MongoDB
    |
    +-- Redis
    |
    +-- LocalStack :4566
             |
             +-- S3
                  |
                  +-- my-upload-bucket
```
