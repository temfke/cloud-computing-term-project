# None of these are secrets. They go into GitHub Actions "Variables" (see README).
output "AWS_REGION" {
  value = var.aws_region
}

output "AWS_ROLE_ARN" {
  value = aws_iam_role.github.arn
}

output "AWS_STATE_BUCKET" {
  value = aws_s3_bucket.tfstate.bucket
}

output "AWS_PERMISSIONS_BOUNDARY_ARN" {
  value = local.permissions_boundary_arn
}

output "AZURE_CLIENT_ID" {
  value = azurerm_user_assigned_identity.github.client_id
}

output "AZURE_TENANT_ID" {
  value = var.azure_tenant_id
}

output "AZURE_SUBSCRIPTION_ID" {
  value = var.azure_subscription_id
}

output "AZURE_RESOURCE_GROUP" {
  value = azurerm_resource_group.app.name
}

output "AZURE_STATE_RESOURCE_GROUP" {
  value = azurerm_resource_group.bootstrap.name
}

output "AZURE_STATE_STORAGE_ACCOUNT" {
  value = azurerm_storage_account.tfstate.name
}

output "AZURE_STATE_CONTAINER" {
  value = azurerm_storage_container.tfstate.name
}
