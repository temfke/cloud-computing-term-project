variable "azure_subscription_id" {
  type = string
}

variable "azure_tenant_id" {
  type = string
}

variable "github_owner" {
  type    = string
  default = "temfke"
}

variable "github_repo" {
  type    = string
  default = "cloud-computing-term-project"
}

# Repositories created after mid-2026 put numeric IDs in the OIDC "sub" claim.
# Check: gh api repos/OWNER/REPO/actions/oidc/customization/sub
variable "github_owner_id" {
  type = number
}

variable "github_repo_id" {
  type = number
}

variable "project" {
  type    = string
  default = "ccproj"
}

variable "aws_region" {
  type    = string
  default = "eu-central-1"
}

variable "azure_location" {
  type    = string
  default = "germanywestcentral"
}

locals {
  tags = {
    project    = var.project
    managed-by = "terraform"
    stack      = "bootstrap"
  }

  github_subject = "repo:${var.github_owner}@${var.github_owner_id}/${var.github_repo}@${var.github_repo_id}"

  # One subject for pull requests (plan), one for the main branch (deploy).
  github_subjects = {
    pull-request = "${local.github_subject}:pull_request"
    main         = "${local.github_subject}:ref:refs/heads/main"
  }
}
