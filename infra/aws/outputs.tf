output "photos_bucket" {
  value = aws_s3_bucket.photos.bucket
}

output "api_role_arn" {
  value = aws_iam_role.api.arn
}

output "thumbnail_function" {
  value = aws_lambda_function.thumbnail.function_name
}

output "notify_secret_arn" {
  value = aws_secretsmanager_secret.notify_key.arn
}
