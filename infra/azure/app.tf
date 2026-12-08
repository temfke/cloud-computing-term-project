# ---------- Front end: Static Web Apps, Free plan ----------
resource "azurerm_static_web_app" "web" {
  name                = "ccproj-web"
  location            = var.static_web_app_location
  resource_group_name = data.azurerm_resource_group.app.name
  sku_tier            = "Free"
  sku_size            = "Free"
  tags                = local.tags

  lifecycle {
    # Set by the static-web-apps-deploy action on every deploy; not drift.
    ignore_changes = [repository_url, repository_branch]
  }
}

# ---------- API: App Service, Linux, F1 (Free) ----------
resource "azurerm_service_plan" "api" {
  name                = "ccproj-plan"
  location            = var.app_service_location
  resource_group_name = data.azurerm_resource_group.app.name
  os_type             = "Linux"
  sku_name            = "F1" # free; never B1 or above
  tags                = local.tags
}

# Identity the API uses only for AWS. User-assigned so its client id is known to
# Terraform: Entra v2 tokens carry it in "azp", and AWS STS checks azp (not aud)
# against the OIDC provider's client id list. Free.
resource "azurerm_user_assigned_identity" "api_aws" {
  name                = "ccproj-api-aws"
  location            = var.app_service_location
  resource_group_name = data.azurerm_resource_group.app.name
  tags                = local.tags
}

resource "azurerm_linux_web_app" "api" {
  name                = "ccproj-api-${local.suffix}"
  location            = var.app_service_location
  resource_group_name = data.azurerm_resource_group.app.name
  service_plan_id     = azurerm_service_plan.api.id
  https_only          = true
  tags                = local.tags

  # Deploy with Entra ID (az webapp deploy), never with publishing passwords.
  ftp_publish_basic_authentication_enabled       = false
  webdeploy_publish_basic_authentication_enabled = false

  # System-assigned: Cosmos DB and Key Vault. User-assigned: AWS federation.
  identity {
    type         = "SystemAssigned, UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.api_aws.id]
  }

  # Keep the API's stdout/stderr for troubleshooting (read via Kudu or the portal).
  logs {
    detailed_error_messages = false
    failed_request_tracing  = false

    application_logs {
      file_system_level = "Information"
    }

    http_logs {
      file_system {
        retention_in_days = 3
        retention_in_mb   = 35
      }
    }
  }

  site_config {
    always_on           = false # not available on F1
    ftps_state          = "Disabled"
    minimum_tls_version = "1.2"
    app_command_line    = "node server.js"

    application_stack {
      node_version = "22-lts"
    }
  }

  # No secret values here: NOTIFY_KEY is a Key Vault reference, resolved by the
  # platform with the app's managed identity.
  app_settings = {
    SCM_DO_BUILD_DURING_DEPLOYMENT = "false"
    TENANT_ID                      = data.azurerm_client_config.current.tenant_id
    API_CLIENT_ID                  = azuread_application.api.client_id
    API_SCOPE                      = local.api_scope
    ALLOWED_ORIGINS                = "${local.web_origin},${var.dev_origin}"
    COSMOS_ENDPOINT                = azurerm_cosmosdb_account.db.endpoint
    COSMOS_DATABASE                = azurerm_cosmosdb_sql_database.gallery.name
    COSMOS_CONTAINER               = azurerm_cosmosdb_sql_container.photos.name
    PHOTOS_BUCKET                  = local.photos_bucket
    AWS_REGION                     = var.aws_region
    AWS_ROLE_ARN                   = local.aws_api_role_arn
    AWS_IDENTITY_CLIENT_ID         = azurerm_user_assigned_identity.api_aws.client_id
    AWS_TOKEN_SCOPE                = "api://${azuread_application.aws_federation.client_id}/.default"
    NOTIFY_KEY                     = "@Microsoft.KeyVault(SecretUri=${azurerm_key_vault_secret.notify_key.versionless_id})"
  }
}
