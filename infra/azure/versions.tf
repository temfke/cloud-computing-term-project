# Azure stack: web front end, API, database, secrets, Entra ID apps.
# Applied by GitHub Actions (OIDC). Run plan locally only; apply from the pipeline,
# because the pipeline identity must own the Entra apps and Key Vault role.
terraform {
  required_version = ">= 1.10"

  required_providers {
    azurerm = { source = "hashicorp/azurerm", version = "~> 4.0" }
    azuread = { source = "hashicorp/azuread", version = "~> 3.0" }
    random  = { source = "hashicorp/random", version = "~> 3.0" }
    time    = { source = "hashicorp/time", version = "~> 0.12" }
  }

  # State storage comes from infra/bootstrap. Entra ID auth, no storage keys.
  backend "azurerm" {
    resource_group_name  = "ccproj-bootstrap-rg"
    storage_account_name = "ccprojtfr8m6zpeo"
    container_name       = "tfstate"
    key                  = "azure.tfstate"
    use_azuread_auth     = true
  }
}

# Subscription, tenant and (in CI) OIDC settings come from ARM_* environment variables.
provider "azurerm" {
  # Providers were registered by infra/bootstrap; the pipeline has no subscription rights.
  resource_provider_registrations = "none"

  features {
    key_vault {
      # Purging needs subscription-wide rights the pipeline does not have. A deleted
      # vault stays soft-deleted (free) for 7 days, then disappears.
      purge_soft_delete_on_destroy    = false
      recover_soft_deleted_key_vaults = true
    }
  }
}

provider "azuread" {}
