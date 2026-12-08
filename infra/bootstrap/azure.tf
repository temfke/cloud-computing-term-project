data "azurerm_client_config" "current" {}

locals {
  # The only roles the pipeline may grant, and only inside the app resource group.
  delegable_role_ids = join(", ", [
    "4633458b-17de-408a-b874-0445c86b69e6", # Key Vault Secrets User   (API reads secrets)
    "b86a8fe4-44ce-4948-aee5-eccb2c155cd7", # Key Vault Secrets Officer (pipeline writes secrets)
    "21090545-7ca7-4776-b22c-e363652d74d2", # Key Vault Reader          (see secret names in portal)
  ])
}

resource "azurerm_resource_group" "bootstrap" {
  name     = "${var.project}-bootstrap-rg"
  location = var.azure_location
  tags     = local.tags
}

# All application resources go here. The pipeline has rights on this group only.
resource "azurerm_resource_group" "app" {
  name     = "${var.project}-rg"
  location = var.azure_location
  tags     = local.tags
}

# ---------- Remote state ----------
resource "random_string" "suffix" {
  length  = 8
  special = false
  upper   = false
}

resource "azurerm_storage_account" "tfstate" {
  name                            = "${var.project}tf${random_string.suffix.result}"
  resource_group_name             = azurerm_resource_group.bootstrap.name
  location                        = azurerm_resource_group.bootstrap.location
  account_tier                    = "Standard"
  account_replication_type        = "LRS"
  min_tls_version                 = "TLS1_2"
  allow_nested_items_to_be_public = false
  tags                            = local.tags

  blob_properties {
    versioning_enabled = true
  }
}

resource "azurerm_storage_container" "tfstate" {
  name                  = "tfstate"
  storage_account_id    = azurerm_storage_account.tfstate.id
  container_access_type = "private"
}

# ---------- GitHub OIDC ----------
resource "azurerm_user_assigned_identity" "github" {
  name                = "github-${var.project}"
  resource_group_name = azurerm_resource_group.bootstrap.name
  location            = azurerm_resource_group.bootstrap.location
  tags                = local.tags
}

resource "azurerm_federated_identity_credential" "pull_request" {
  name                      = "pull-request"
  user_assigned_identity_id = azurerm_user_assigned_identity.github.id
  audience                  = ["api://AzureADTokenExchange"]
  issuer                    = "https://token.actions.githubusercontent.com"
  subject                   = local.github_subjects["pull-request"]
}

resource "azurerm_federated_identity_credential" "main" {
  name                      = "main"
  user_assigned_identity_id = azurerm_user_assigned_identity.github.id
  audience                  = ["api://AzureADTokenExchange"]
  issuer                    = "https://token.actions.githubusercontent.com"
  subject                   = local.github_subjects["main"]

  # Azure rejects parallel writes to the same identity.
  depends_on = [azurerm_federated_identity_credential.pull_request]
}

# ---------- Permissions (app resource group only) ----------
resource "azurerm_role_assignment" "contributor" {
  scope                = azurerm_resource_group.app.id
  role_definition_name = "Contributor"
  principal_id         = azurerm_user_assigned_identity.github.principal_id
  principal_type       = "ServicePrincipal"
}

# Lets the pipeline give the API access to Key Vault. The condition limits it to
# the Key Vault roles above, so it cannot hand out Owner or Contributor.
resource "azurerm_role_assignment" "rbac_admin" {
  scope                = azurerm_resource_group.app.id
  role_definition_name = "Role Based Access Control Administrator"
  principal_id         = azurerm_user_assigned_identity.github.principal_id
  principal_type       = "ServicePrincipal"
  condition_version    = "2.0"
  condition            = <<-EOT
    (
     (
      !(ActionMatches{'Microsoft.Authorization/roleAssignments/write'})
     )
     OR
     (
      @Request[Microsoft.Authorization/roleAssignments:RoleDefinitionId] ForAnyOfAnyValues:GuidEquals {${local.delegable_role_ids}}
     )
    )
    AND
    (
     (
      !(ActionMatches{'Microsoft.Authorization/roleAssignments/delete'})
     )
     OR
     (
      @Resource[Microsoft.Authorization/roleAssignments:RoleDefinitionId] ForAnyOfAnyValues:GuidEquals {${local.delegable_role_ids}}
     )
    )
  EOT
}

resource "azurerm_role_assignment" "state_pipeline" {
  scope                = azurerm_storage_account.tfstate.id
  role_definition_name = "Storage Blob Data Contributor"
  principal_id         = azurerm_user_assigned_identity.github.principal_id
  principal_type       = "ServicePrincipal"
}

# So you can also run the azure stack locally with Entra ID auth (no storage keys).
resource "azurerm_role_assignment" "state_me" {
  scope                = azurerm_storage_account.tfstate.id
  role_definition_name = "Storage Blob Data Contributor"
  principal_id         = data.azurerm_client_config.current.object_id
}

# ---------- Entra ID: manage only the app registrations it creates ----------
# A data source, not a resource: Terraform must never try to delete Microsoft Graph.
data "azuread_service_principal" "msgraph" {
  client_id = "00000003-0000-0000-c000-000000000000" # Microsoft Graph (well-known ID)
}

resource "azuread_app_role_assignment" "manage_own_apps" {
  app_role_id         = data.azuread_service_principal.msgraph.app_role_ids["Application.ReadWrite.OwnedBy"]
  principal_object_id = azurerm_user_assigned_identity.github.principal_id
  resource_object_id  = data.azuread_service_principal.msgraph.object_id
}
