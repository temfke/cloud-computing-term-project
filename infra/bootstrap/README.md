# Bootstrap

Run **once** from a local machine, because the pipeline needs these before it can run.
Its own state is local (`terraform.tfstate`, git-ignored, backed up outside the repo).
That state holds the state storage account keys: treat it as sensitive.

## What it creates

| Cloud | Resource | Purpose |
|---|---|---|
| AWS | S3 bucket `ccproj-tfstate-<account>` (versioned, public access blocked, TLS only) | Remote state of `infra/aws` (S3 backend, `use_lockfile`) |
| AWS | IAM OIDC provider + role `github-ccproj` | GitHub Actions login, no keys |
| Azure | Resource groups `ccproj-bootstrap-rg`, `ccproj-rg` | Bootstrap resources / all application resources |
| Azure | Storage account (Standard LRS) + private container `tfstate` (versioned) | Remote state of `infra/azure` |
| Azure | User-assigned managed identity `github-ccproj` + federated credentials | GitHub Actions login, no secrets |
| Entra ID | Microsoft Graph `Application.ReadWrite.OwnedBy` for the identity | Pipeline manages the app registrations it creates |

The OIDC trust accepts exactly two subjects (immutable-ID format, used by repositories
created after mid-2026; check with `gh api repos/OWNER/REPO/actions/oidc/customization/sub`):

    repo:temfke@183845458/cloud-computing-term-project@1476444183:pull_request
    repo:temfke@183845458/cloud-computing-term-project@1476444183:ref:refs/heads/main

## Least privilege

- **AWS:** `PowerUserAccess` (no IAM) plus IAM only on `ccproj-*` roles, users and policies.
  Every role or user the pipeline creates **must** carry the permissions boundary
  `PowerUserAccess`, and the boundary cannot be removed, so nothing the pipeline creates
  can be more powerful than the pipeline. It may also manage the one IAM OIDC provider for
  our Entra tenant (keyless Azure API -> S3 access, see infra/aws). The role is named `github-ccproj` (not `ccproj-*`),
  so it cannot edit itself. Checked with `aws iam simulate-principal-policy`.
- **Azure:** Contributor and *Role Based Access Control Administrator* on `ccproj-rg` only,
  not the subscription. A condition limits role grants to Key Vault Secrets User,
  Key Vault Secrets Officer and Key Vault Reader. Resource providers are registered here,
  so the pipeline needs no subscription-wide rights.
- **Known trade-offs:** pull request and main runs share one identity per cloud (a PR can
  in principle change infrastructure); the state storage account still allows shared keys
  (the pipeline itself uses Entra ID auth).

## Run (PowerShell)

    az login
    aws login
    gh auth login
    Copy-Item terraform.tfvars.example terraform.tfvars   # then fill it in
    terraform init
    terraform plan -out=tfplan
    terraform apply tfplan

Then copy the outputs into GitHub Actions **Variables** (they are not secrets):

    $out = terraform output -json | ConvertFrom-Json
    foreach ($p in $out.PSObject.Properties) { gh variable set $p.Name --body "$($p.Value.value)" }

## Tear down (at the very end)

Destroy `infra/azure` and `infra/aws` first (their state lives here), then this stack.
