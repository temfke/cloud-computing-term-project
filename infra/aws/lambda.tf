# ---------- Serverless: thumbnail Lambda, triggered by S3 uploads ----------

# Copy of the shared notify key from Azure Key Vault (via infra/azure state).
resource "aws_secretsmanager_secret" "notify_key" {
  name                    = "ccproj/notify-key"
  description             = "Shared key for the Lambda -> Azure API notification"
  recovery_window_in_days = 0 # delete immediately on destroy, so the name can be reused
}

resource "aws_secretsmanager_secret_version" "notify_key" {
  secret_id     = aws_secretsmanager_secret.notify_key.id
  secret_string = local.azure.notify_key
}

# function/ must contain node_modules (npm ci on Linux x64; the pipeline does it).
data "archive_file" "thumbnail" {
  type        = "zip"
  source_dir  = "${path.module}/../../function"
  output_path = "${path.module}/.build/thumbnail.zip"
  excludes    = ["test", "test/**", ".build"]
}

resource "aws_cloudwatch_log_group" "thumbnail" {
  name              = "/aws/lambda/ccproj-thumbnail"
  retention_in_days = 7
}

data "aws_iam_policy_document" "lambda_trust" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "thumbnail" {
  name                 = "ccproj-thumbnail"
  assume_role_policy   = data.aws_iam_policy_document.lambda_trust.json
  permissions_boundary = var.permissions_boundary_arn
}

data "aws_iam_policy_document" "thumbnail" {
  statement {
    sid       = "ReadOriginals"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.photos.arn}/originals/*"]
  }

  statement {
    sid       = "WriteThumbnails"
    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.photos.arn}/thumbnails/*"]
  }

  statement {
    sid       = "ReadNotifyKey"
    actions   = ["secretsmanager:GetSecretValue"]
    resources = [aws_secretsmanager_secret.notify_key.arn]
  }

  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.thumbnail.arn}:*"]
  }
}

resource "aws_iam_role_policy" "thumbnail" {
  name   = "thumbnail"
  role   = aws_iam_role.thumbnail.id
  policy = data.aws_iam_policy_document.thumbnail.json
}

resource "aws_lambda_function" "thumbnail" {
  function_name    = "ccproj-thumbnail"
  role             = aws_iam_role.thumbnail.arn
  runtime          = "nodejs22.x"
  architectures    = ["x86_64"]
  handler          = "index.handler"
  filename         = data.archive_file.thumbnail.output_path
  source_code_hash = data.archive_file.thumbnail.output_base64sha256
  memory_size      = 512
  timeout          = 60

  environment {
    variables = {
      API_URL           = local.azure.api_url
      NOTIFY_SECRET_ARN = aws_secretsmanager_secret.notify_key.arn
    }
  }

  depends_on = [aws_cloudwatch_log_group.thumbnail, aws_iam_role_policy.thumbnail]
}

resource "aws_lambda_permission" "s3_invoke" {
  statement_id   = "AllowS3Invoke"
  action         = "lambda:InvokeFunction"
  function_name  = aws_lambda_function.thumbnail.function_name
  principal      = "s3.amazonaws.com"
  source_arn     = aws_s3_bucket.photos.arn
  source_account = local.account_id
}
