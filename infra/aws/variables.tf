variable "aws_region" {
  type    = string
  default = "eu-central-1"
}

variable "azure_tenant_id" {
  type    = string
  default = "322cd220-9e9b-4d08-8327-ad001b9d29c2"
}

variable "permissions_boundary_arn" {
  description = "Required on every role the pipeline creates (see infra/bootstrap)."
  type        = string
  default     = "arn:aws:iam::aws:policy/PowerUserAccess"
}

# Outputs of infra/azure. Read with Entra ID auth (ARM_* variables in CI, az login locally).
data "terraform_remote_state" "azure" {
  backend = "azurerm"
  config = {
    resource_group_name  = "ccproj-bootstrap-rg"
    storage_account_name = "ccprojtfr8m6zpeo"
    container_name       = "tfstate"
    key                  = "azure.tfstate"
    use_azuread_auth     = true
  }

  # Placeholders so a plan works before infra/azure has been applied once.
  defaults = {
    web_url                       = "https://placeholder.invalid"
    dev_origin                    = "http://localhost:5500"
    api_url                       = "https://placeholder.invalid"
    api_principal_id              = "00000000-0000-0000-0000-000000000000"
    api_aws_identity_client_id    = "00000000-0000-0000-0000-000000000000"
    api_aws_identity_principal_id = "00000000-0000-0000-0000-000000000000"
    aws_federation_client_id      = "00000000-0000-0000-0000-000000000000"
    notify_key                    = "placeholder"
  }
}

data "aws_caller_identity" "current" {}

locals {
  azure      = data.terraform_remote_state.azure.outputs
  account_id = data.aws_caller_identity.current.account_id

  # Must match infra/azure (locals.photos_bucket / aws_api_role_arn).
  photos_bucket = "ccproj-photos-${local.account_id}"
  api_role_name = "ccproj-api-s3"

  entra_issuer = "login.microsoftonline.com/${var.azure_tenant_id}/v2.0"
}
