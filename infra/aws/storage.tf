# ---------- Object storage: PRIVATE photo bucket ----------
# originals/<userId>/<photoId>       uploaded by the browser (presigned PUT)
# thumbnails/<userId>/<photoId>.jpg  written by the Lambda
resource "aws_s3_bucket" "photos" {
  bucket        = local.photos_bucket
  force_destroy = true # lets terraform destroy remove the demo photos at the end
}

resource "aws_s3_bucket_public_access_block" "photos" {
  bucket                  = aws_s3_bucket.photos.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

data "aws_iam_policy_document" "photos_tls_only" {
  statement {
    sid       = "DenyInsecureTransport"
    effect    = "Deny"
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.photos.arn, "${aws_s3_bucket.photos.arn}/*"]

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "photos" {
  bucket     = aws_s3_bucket.photos.id
  policy     = data.aws_iam_policy_document.photos_tls_only.json
  depends_on = [aws_s3_bucket_public_access_block.photos]
}

# The browser uploads straight to S3 with a presigned URL, so the front end's
# origin needs CORS. Images are shown with presigned GET links (<img>, no CORS).
resource "aws_s3_bucket_cors_configuration" "photos" {
  bucket = aws_s3_bucket.photos.id

  cors_rule {
    allowed_origins = [local.azure.web_url, local.azure.dev_origin]
    allowed_methods = ["PUT"]
    allowed_headers = ["content-type"]
    expose_headers  = ["ETag"]
    max_age_seconds = 3000
  }
}

# Only new originals trigger the Lambda (it writes thumbnails/, so no loop).
resource "aws_s3_bucket_notification" "photos" {
  bucket = aws_s3_bucket.photos.id

  lambda_function {
    lambda_function_arn = aws_lambda_function.thumbnail.arn
    events              = ["s3:ObjectCreated:*"]
    filter_prefix       = "originals/"
  }

  depends_on = [aws_lambda_permission.s3_invoke]
}
