# Microsoft Entra ID app registrations. The pipeline identity owns them
# (Graph permission Application.ReadWrite.OwnedBy, granted in infra/bootstrap).
data "azuread_client_config" "current" {}

locals {
  owners = [data.azuread_client_config.current.object_id]
}

resource "random_uuid" "photos_scope" {}

# ---------- API: validates access tokens issued for this app ----------
resource "azuread_application" "api" {
  display_name     = "ccproj-api"
  owners           = local.owners
  sign_in_audience = "AzureADMyOrg"

  api {
    requested_access_token_version = 2

    oauth2_permission_scope {
      id                         = random_uuid.photos_scope.result
      value                      = local.api_scope
      type                       = "User"
      enabled                    = true
      admin_consent_display_name = "Read and upload photos"
      admin_consent_description  = "Lets the gallery read and upload the signed-in user's photos."
      user_consent_display_name  = "Read and upload your photos"
      user_consent_description   = "Lets the gallery read and upload your photos."
    }
  }

  lifecycle {
    ignore_changes = [identifier_uris] # managed by azuread_application_identifier_uri
  }
}

resource "azuread_application_identifier_uri" "api" {
  application_id = azuread_application.api.id
  identifier_uri = "api://${azuread_application.api.client_id}"
}

resource "azuread_service_principal" "api" {
  client_id = azuread_application.api.client_id
  owners    = local.owners
}

# ---------- Web (single-page app): signs users in with MSAL.js ----------
resource "azuread_application" "web" {
  display_name     = "ccproj-web"
  owners           = local.owners
  sign_in_audience = "AzureADMyOrg"

  single_page_application {
    redirect_uris = ["${local.web_origin}/", "${var.dev_origin}/"]
  }

  required_resource_access {
    resource_app_id = azuread_application.api.client_id

    resource_access {
      id   = random_uuid.photos_scope.result
      type = "Scope"
    }
  }
}

resource "azuread_service_principal" "web" {
  client_id = azuread_application.web.client_id
  owners    = local.owners
}

# The web app may request the API scope without a consent prompt.
resource "azuread_application_pre_authorized" "web" {
  application_id       = azuread_application.api.id
  authorized_client_id = azuread_application.web.client_id
  permission_ids       = [random_uuid.photos_scope.result]
}

# ---------- Audience for keyless Azure -> AWS access ----------
# The API's managed identity asks Entra ID for a token for this app; AWS STS trusts
# that token (see infra/aws) and returns short-lived credentials. No AWS keys exist.
resource "azuread_application" "aws_federation" {
  display_name     = "ccproj-aws-federation"
  owners           = local.owners
  sign_in_audience = "AzureADMyOrg"

  api {
    requested_access_token_version = 2
  }

  lifecycle {
    ignore_changes = [identifier_uris]
  }
}

resource "azuread_application_identifier_uri" "aws_federation" {
  application_id = azuread_application.aws_federation.id
  identifier_uri = "api://${azuread_application.aws_federation.client_id}"
}

resource "azuread_service_principal" "aws_federation" {
  client_id = azuread_application.aws_federation.client_id
  owners    = local.owners
}
