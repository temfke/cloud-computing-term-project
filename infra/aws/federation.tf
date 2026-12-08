# ---------- Keyless access for the Azure API ----------
# The API's managed identity gets an Entra ID token (audience: ccproj-aws-federation)
# and exchanges it with AWS STS (AssumeRoleWithWebIdentity) for credentials that
# last one hour. Only that one identity in our tenant is trusted.
resource "aws_iam_openid_connect_provider" "entra" {
  url            = "https://${local.entra_issuer}"
  client_id_list = [local.azure.aws_federation_client_id]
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
      values   = [local.azure.aws_federation_client_id]
    }

    condition {
      test     = "StringEquals"
      variable = "${local.entra_issuer}:sub"
      values   = [local.azure.api_principal_id]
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
