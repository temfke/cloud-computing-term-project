data "azurerm_client_config" "current" {}

data "azurerm_resource_group" "app" {
  name = var.resource_group_name
}

# Globally unique names (Key Vault, Cosmos DB, App Service) need a suffix.
resource "random_string" "suffix" {
  length  = 6
  special = false
  upper   = false
}

# ---------- Database: Cosmos DB for NoSQL, free tier ----------
resource "azurerm_cosmosdb_account" "db" {
  name                = "ccproj-db-${local.suffix}"
  location            = var.location
  resource_group_name = data.azurerm_resource_group.app.name
  offer_type          = "Standard"
  kind                = "GlobalDocumentDB"
  tags                = local.tags

  # Free tier: first 1000 RU/s and 25 GB free. One per subscription, set at creation.
  free_tier_enabled = true
  # Hard cap at the free amount, so a mistake cannot cost money.
  capacity {
    total_throughput_limit = 1000
  }

  # No keys at all: only Entra ID identities (the API's managed identity).
  local_authentication_enabled = false
  automatic_failover_enabled   = false

  consistency_policy {
    consistency_level = "Session"
  }

  geo_location {
    location          = var.location
    failover_priority = 0
    zone_redundant    = false # zone redundancy costs extra
  }

  backup {
    type                = "Periodic"
    interval_in_minutes = 1440
    retention_in_hours  = 48
    storage_redundancy  = "Local"
  }
}

resource "azurerm_cosmosdb_sql_database" "gallery" {
  name                = "gallery"
  resource_group_name = data.azurerm_resource_group.app.name
  account_name        = azurerm_cosmosdb_account.db.name
  throughput          = 400 # shared by containers, within the free 1000 RU/s
}

resource "azurerm_cosmosdb_sql_container" "photos" {
  name                = "photos"
  resource_group_name = data.azurerm_resource_group.app.name
  account_name        = azurerm_cosmosdb_account.db.name
  database_name       = azurerm_cosmosdb_sql_database.gallery.name
  partition_key_paths = ["/userId"]
}

# Data-plane role "Cosmos DB Built-in Data Contributor" for the API's managed identity.
resource "azurerm_cosmosdb_sql_role_assignment" "api" {
  resource_group_name = data.azurerm_resource_group.app.name
  account_name        = azurerm_cosmosdb_account.db.name
  role_definition_id  = "${azurerm_cosmosdb_account.db.id}/sqlRoleDefinitions/00000000-0000-0000-0000-000000000002"
  principal_id        = azurerm_linux_web_app.api.identity[0].principal_id
  scope               = azurerm_cosmosdb_account.db.id
}

# Same role for you (admin_object_id), to look at or clean up data with your own
# az login: the account has no keys, so this is the only way in besides the API.
resource "azurerm_cosmosdb_sql_role_assignment" "admin" {
  count               = var.admin_object_id == "" ? 0 : 1
  resource_group_name = data.azurerm_resource_group.app.name
  account_name        = azurerm_cosmosdb_account.db.name
  role_definition_id  = "${azurerm_cosmosdb_account.db.id}/sqlRoleDefinitions/00000000-0000-0000-0000-000000000002"
  principal_id        = var.admin_object_id
  scope               = azurerm_cosmosdb_account.db.id
}
