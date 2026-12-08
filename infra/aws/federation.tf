# ---------- Keyless access for the Azure API ----------
# The API's user-assigned managed identity gets an Entra ID token (audience:
# ccproj-aws-federation) and exchanges it with AWS STS (AssumeRoleWithWebIdentity)
# for credentials that last one hour. Only that one identity in our tenant is trusted.
# Entra v2 tokens carry both "aud" and "azp"; STS then uses azp (the identity's
# client id) as the audience, so that is what the client id list must hold.
resource "aws_iam_openid_connect_provider" "entra" {
  url            = "https://${local.entra_issuer}"
  client_id_list = [local.azure.api_aws_identity_client_id]

  # AWS checks the TLS chain of login.microsoftonline.com against these (it only
  # skips the check for a few IdPs such as GitHub). Microsoft serves two chains
  # from different front ends, so one auto-computed thumbprint fails at random
  # ("InvalidIdentityToken"). SHA-1 of the top certificate of each chain:
  #   echo | openssl s_client -connect login.microsoftonline.com:443 -showcerts
  thumbprint_list = [
    "b5ee89e77326ab2bf1775bd99c19a28947ff8184", # Microsoft TLS RSA Root G2
    "1b511abead59c6ce207077c0bf0e0043b1382612", # DigiCert Global G2 TLS RSA SHA256 2020 CA1
  ]
}

data "aws_iam_policy_document" "api_trust" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]

    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.entra.arn]
    }

    condition {
      test     = "StringEquals"
      variable = "${local.entra_issuer}:aud"
      # azp if present, else aud (either value is ours; sub pins the identity).
      values = [local.azure.api_aws_identity_client_id, local.azure.aws_federation_client_id]
    }

    condition {
      test     = "StringEquals"
      variable = "${local.entra_issuer}:sub"
      values   = [local.azure.api_aws_identity_principal_id]
    }
  }
}

resource "aws_iam_role" "api" {
  name                 = local.api_role_name
  assume_role_policy   = data.aws_iam_policy_document.api_trust.json
  permissions_boundary = var.permissions_boundary_arn
  max_session_duration = 3600
}

# Just enough to sign upload links for originals and view links for both prefixes.
data "aws_iam_policy_document" "api" {
  statement {
    sid       = "UploadOriginals"
    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.photos.arn}/originals/*"]
  }

  statement {
    sid     = "ViewPhotos"
    actions = ["s3:GetObject"]
    resources = [
      "${aws_s3_bucket.photos.arn}/originals/*",
      "${aws_s3_bucket.photos.arn}/thumbnails/*",
    ]
  }
}

resource "aws_iam_role_policy" "api" {
  name   = "photos"
  role   = aws_iam_role.api.id
  policy = data.aws_iam_policy_document.api.json
}
