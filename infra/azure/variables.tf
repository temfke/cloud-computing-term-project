variable "resource_group_name" {
  description = "Created by infra/bootstrap; the pipeline may only touch this group."
  type        = string
  default     = "ccproj-rg"
}

variable "location" {
  type    = string
  default = "germanywestcentral"
}

variable "static_web_app_location" {
  description = "Static Web Apps exist in few regions; the content itself is served globally."
  type        = string
  default     = "westeurope"
}

variable "aws_account_id" {
  type    = string
  default = "389357515449"
}

variable "aws_region" {
  type    = string
  default = "eu-central-1"
}

variable "admin_object_id" {
  description = "Your own Entra object ID: gets Key Vault Reader to see secret names in the portal."
  type        = string
  default     = ""
}

variable "dev_origin" {
  description = "Local front-end origin allowed for sign-in and API calls during development."
  type        = string
  default     = "http://localhost:5500"
}

locals {
  suffix = random_string.suffix.result

  # Names fixed in advance so the AWS stack and this one need no circular references.
  photos_bucket    = "ccproj-photos-${var.aws_account_id}"
  aws_api_role_arn = "arn:aws:iam::${var.aws_account_id}:role/ccproj-api-s3"

  web_origin = "https://${azurerm_static_web_app.web.default_host_name}"
  api_scope  = "Photos.ReadWrite"

  tags = {
    project    = "ccproj"
    managed-by = "terraform"
    stack      = "azure"
  }
}
