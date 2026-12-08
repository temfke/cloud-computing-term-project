# ---------- Secrets: Key Vault (RBAC mode) ----------
resource "azurerm_key_vault" "kv" {
  name                       = "ccproj-kv-${local.suffix}"
  location                   = var.location
  resource_group_name        = data.azurerm_resource_group.app.name
  tenant_id                  = data.azurerm_client_config.current.tenant_id
  sku_name                   = "standard"
  rbac_authorization_enabled = true
  soft_delete_retention_days = 7
  purge_protection_enabled   = false
  tags                       = local.tags
}

# The deploying identity (the pipeline) writes secrets.
resource "azurerm_role_assignment" "kv_deployer" {
  scope                = azurerm_key_vault.kv.id
  role_definition_name = "Key Vault Secrets Officer"
  principal_id         = data.azurerm_client_config.current.object_id
}

# The API reads secrets through Key Vault references.
resource "azurerm_role_assignment" "kv_api" {
  scope                = azurerm_key_vault.kv.id
  role_definition_name = "Key Vault Secrets User"
  principal_id         = azurerm_linux_web_app.api.identity[0].principal_id
  principal_type       = "ServicePrincipal"
}

# You can see secret names (not values) in the portal.
resource "azurerm_role_assignment" "kv_admin" {
  count                = var.admin_object_id == "" ? 0 : 1
  scope                = azurerm_key_vault.kv.id
  role_definition_name = "Key Vault Reader"
  principal_id         = var.admin_object_id
  principal_type       = "User"
}

# Role assignments take a moment to apply.
resource "time_sleep" "kv_rbac" {
  depends_on      = [azurerm_role_assignment.kv_deployer]
  create_duration = "60s"
}

# Shared key: the Lambda sends it with the "thumbnail ready" call. A copy lives in
# AWS Secrets Manager (infra/aws), where the Lambda reads it.
resource "random_password" "notify_key" {
  length  = 48
  special = false
}

resource "azurerm_key_vault_secret" "notify_key" {
  name         = "notify-key"
  value        = random_password.notify_key.result
  key_vault_id = azurerm_key_vault.kv.id
  content_type = "Shared key for the Lambda -> API notification"

  depends_on = [time_sleep.kv_rbac]
}
