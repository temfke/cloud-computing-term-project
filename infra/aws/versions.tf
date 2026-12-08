# AWS stack: private photo bucket, thumbnail Lambda, Secrets Manager, and the
# Entra ID -> AWS trust that gives the Azure API keyless S3 access.
# Applied by GitHub Actions (OIDC role github-ccproj); apply infra/azure first.
terraform {
  required_version = ">= 1.10"

  required_providers {
    aws     = { source = "hashicorp/aws", version = "~> 6.0" }
    archive = { source = "hashicorp/archive", version = "~> 2.0" }
  }

  # State bucket comes from infra/bootstrap. S3-native locking, no DynamoDB.
  backend "s3" {
    bucket       = "ccproj-tfstate-389357515449"
    key          = "aws.tfstate"
    region       = "eu-central-1"
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      project    = "ccproj"
      managed-by = "terraform"
      stack      = "aws"
    }
  }
}
