# Read by the deploy workflow (front-end config, API deploy) and by infra/aws
# (terraform_remote_state). Only notify_key is secret.
output "tenant_id" {
  value = data.azurerm_client_config.current.tenant_id
}

output "web_url" {
  value = local.web_origin
}

output "static_web_app_name" {
  value = azurerm_static_web_app.web.name
}

output "api_url" {
  value = "https://${azurerm_linux_web_app.api.default_hostname}"
}

output "api_app_name" {
  value = azurerm_linux_web_app.api.name
}

output "api_principal_id" {
  description = "Managed identity of the API; AWS trusts tokens with this subject."
  value       = azurerm_linux_web_app.api.identity[0].principal_id
}

output "api_aws_identity_client_id" {
  description = "Client id of the API's AWS identity; the 'azp' claim AWS STS checks."
  value       = azurerm_user_assigned_identity.api_aws.client_id
}

output "api_aws_identity_principal_id" {
  description = "Object id of the API's AWS identity; the 'sub' claim AWS trusts."
  value       = azurerm_user_assigned_identity.api_aws.principal_id
}

output "web_client_id" {
  value = azuread_application.web.client_id
}

output "api_client_id" {
  value = azuread_application.api.client_id
}

output "api_scope" {
  value = "api://${azuread_application.api.client_id}/${local.api_scope}"
}

output "aws_federation_client_id" {
  value = azuread_application.aws_federation.client_id
}

output "dev_origin" {
  value = var.dev_origin
}

output "key_vault_name" {
  value = azurerm_key_vault.kv.name
}

output "notify_key" {
  value     = random_password.notify_key.result
  sensitive = true
}
