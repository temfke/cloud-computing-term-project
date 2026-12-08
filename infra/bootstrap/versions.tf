# Bootstrap stack: run ONCE from your own computer. State stays local (never commit it).
terraform {
  required_version = ">= 1.10"

  required_providers {
    aws     = { source = "hashicorp/aws", version = "~> 6.0" }
    azurerm = { source = "hashicorp/azurerm", version = "~> 4.0" }
    azuread = { source = "hashicorp/azuread", version = "~> 3.0" }
    random  = { source = "hashicorp/random", version = "~> 3.0" }
  }
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = local.tags
  }
}

provider "azurerm" {
  features {}
  subscription_id = var.azure_subscription_id
  tenant_id       = var.azure_tenant_id

  # Register only the resource providers this project uses (the default registers
  # dozens). Doing it here means the pipeline never needs subscription-wide rights.
  resource_provider_registrations = "none"
  resource_providers_to_register = [
    "Microsoft.DocumentDB",
    "Microsoft.KeyVault",
    "Microsoft.ManagedIdentity",
    "Microsoft.Storage",
    "Microsoft.Web",
  ]
}

provider "azuread" {
  tenant_id = var.azure_tenant_id
}
