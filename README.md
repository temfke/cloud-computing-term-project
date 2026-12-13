# Bulut Galeri: a multi-cloud photo gallery

Users sign in with **Microsoft Entra ID**, upload photos, get an automatic thumbnail and
browse their own gallery. The front end, API, database and secrets run on **Azure**; the
photo files, the event-driven thumbnail function and its secret run on **AWS**. Everything
is created by **Terraform** and shipped by **GitHub Actions** with OIDC (no stored cloud keys).

- Demo video: https://www.youtube.com/watch?v=6Kyw9M2jhLU
- Live site: https://lemon-wave-0b206860f.6.azurestaticapps.net (removed with `terraform destroy` after grading)

## Architecture

```mermaid
flowchart LR
  user([Browser])
  entra[Microsoft Entra ID]
  ga[Google Analytics 4]

  subgraph Azure
    swa[Static Web Apps<br/>front end]
    api[App Service F1<br/>Node.js API]
    cosmos[(Cosmos DB<br/>free tier)]
    kv[Key Vault]
  end

  subgraph AWS
    s3[(S3 bucket<br/>private)]
    lambda[Lambda<br/>thumbnail]
    sm[Secrets Manager]
    sts[STS]
  end

  user -- sign in (MSAL.js) --> entra
  user -- page --> swa
  user -- events --> ga
  user -- "API calls + access token" --> api
  api -- managed identity --> cosmos
  api -. "Key Vault reference" .-> kv
  api -- "Entra token -> temporary AWS credentials" --> sts
  api -- "presigned links" --> user
  user -- "PUT photo (presigned URL)" --> s3
  s3 -- "ObjectCreated event" --> lambda
  lambda -- thumbnail --> s3
  lambda -. shared key .-> sm
  lambda -- "POST /api/internal/.../ready" --> api
```

### Flow
1. The browser signs the user in with MSAL.js and gets an access token for the API scope `Photos.ReadWrite`.
2. `POST /api/photos`: the API validates the token (signature, issuer, audience, expiry, tenant, scope),
   stores a `processing` record in Cosmos DB and returns a **presigned S3 PUT link** (5 minutes).
3. The browser uploads the file **directly to the private S3 bucket** and sends the GA4 event `upload_photo`.
4. The S3 `ObjectCreated` event **triggers the Lambda**, which writes a 320 px thumbnail and calls the API's
   internal endpoint with a shared key (stored in Secrets Manager on AWS and Key Vault on Azure).
5. The API marks the photo `ready`; the gallery shows it through short-lived presigned GET links.

### Which component runs where, and why

| Component | Cloud / service | Why there |
|---|---|---|
| Front end | Azure Static Web Apps (Free) | Free static hosting with global CDN and HTTPS |
| Sign-in | Microsoft Entra ID | Required identity provider; same tenant as the Azure resources |
| API | Azure App Service, Linux F1 (Free) | Free tier, managed identity, Key Vault references |
| Database | Azure Cosmos DB for NoSQL (free tier) | 1000 RU/s and 25 GB free; keyless access with managed identity |
| Secrets (Azure) | Azure Key Vault | Holds the notify key; the API reads it as a Key Vault reference |
| Object storage | AWS S3 (private) | Cheap durable storage; S3 events trigger Lambda natively |
| Serverless function | AWS Lambda (Node.js), S3-triggered | Event-driven, scales to zero, covered by AWS credits |
| Secrets (AWS) | AWS Secrets Manager | The Lambda's copy of the notify key |
| Analytics | Google Analytics 4 | `gtag.js`, custom event `upload_photo` (+ `login`) |
| IaC / CI/CD | Terraform, GitHub Actions | Remote state in both clouds, OIDC to both clouds |

**Regions.** AWS: `eu-central-1` (Frankfurt). Azure: Cosmos DB and Key Vault in Germany West Central
(Frankfurt, next to AWS); App Service in Sweden Central, because this new subscription had an F1
quota of 0 in Germany West Central and North Europe; Static Web Apps in East US 2, because West Europe
was not accepting new customers (its content is served from a global CDN anyway).

The two clouds talk to each other in both directions: the API signs S3 links with temporary
AWS credentials, and the Lambda calls the API when a thumbnail is ready.

## Security

- **No long-lived cloud keys anywhere.** GitHub Actions uses OIDC to both clouds. The API reaches
  AWS by exchanging a **managed identity token** for one-hour STS credentials
  (`AssumeRoleWithWebIdentity`). It uses a user-assigned identity made only for this; the AWS role
  trusts tokens from our tenant whose subject is that identity and nothing else.
  Cosmos DB has key authentication **disabled**; the API uses its managed identity.
- **Secrets** live only in Key Vault and Secrets Manager. App settings hold a Key Vault reference,
  not the value. The Static Web Apps deployment token is fetched at deploy time and masked.
- **Private bucket**: public access blocked, TLS-only bucket policy, CORS limited to the front end.
- **Least privilege**: see [infra/bootstrap/README.md](infra/bootstrap/README.md) (permissions boundary on
  AWS, resource-group scope and constrained role delegation on Azure).
- **Secret scanning**: gitleaks scans the full git history on every pull request.

## Repository layout

```
frontend/          static site: MSAL.js sign-in, upload, gallery, GA4
api/               Node.js (Express) API for App Service, with tests
function/          Node.js Lambda (sharp) for thumbnails, with tests
infra/bootstrap/   run once locally: state storage + GitHub OIDC identities (local state)
infra/azure/       Azure stack (remote state: Azure Blob)
infra/aws/         AWS stack (remote state: S3 with native locking)
.github/workflows/ pr.yml (checks + plan), deploy.yml (apply + deploy),
                   oidc-test.yml, diagnostics.yml (read-only troubleshooting, run by hand)
```

## Deploy

1. Once, locally: `infra/bootstrap` (see its README). Copy its outputs into GitHub Actions **Variables**.
2. Open a pull request: `pr.yml` runs gitleaks, unit tests, `terraform fmt/validate` and `plan` for both clouds.
3. Merge to `main`: `deploy.yml` applies `infra/azure`, then `infra/aws` (it reads Azure's outputs from
   remote state), deploys the API with `az webapp deploy` and the front end to Static Web Apps.
4. Tear down: `terraform destroy` in `infra/aws`, then `infra/azure`, then `infra/bootstrap`.

## Created outside Terraform (and why)

| Item | Why |
|---|---|
| AWS and Azure budget alerts | Account safety, set up before anything else was built |
| Root MFA (AWS) | Account security setting, not an infrastructure resource |
| `infra/bootstrap` state (local file) | The state backends it creates cannot hold their own state |
| GA4 property and web stream | Needs a Google account; no Terraform provider used |
| Resource provider registrations | Done by the bootstrap's azurerm provider, not as resources |

## Cost

| Service | Plan | Expected cost |
|---|---|---|
| Static Web Apps | Free | $0 |
| App Service | F1 Free | $0 |
| Cosmos DB | Free tier, capped at 1000 RU/s | $0 |
| Key Vault | Standard, a few operations | < $0.01 |
| Storage account (state) | Standard LRS, KB of data | < $0.01 |
| S3, Lambda, CloudWatch Logs | Free tier / credits | $0 (credits) |
| Secrets Manager | 1 secret, ~$0.40/month prorated | < $0.50 (credits) |

### Actual cost

Screenshots taken on 13 Dec 2026, before `terraform destroy`:

- **Azure** (Cost analysis, 8–14 Dec): actual cost **< $0.01** (Key Vault and the state
  storage account; App Service, Cosmos DB and bandwidth $0.00). Forecast for the period: $0.07.
- **AWS** (December bill): **USD 0.00** charged. About $0.06 of usage in Frankfurt is
  covered by credits; $139.94 of the $140 credit remains.

![Azure Cost analysis, 8–14 Dec 2026](docs/azure-costs.png)

![AWS bill, December 2026](docs/aws-bills.png)

![AWS credits](docs/aws-credits.png)

## Problems met along the way

| Problem | Cause | Fix |
|---|---|---|
| App Service F1 could not be created in Germany West Central | New subscription had an F1 quota of 0 there | App Service in Sweden Central (Cosmos DB and Key Vault stayed in Frankfurt) |
| API could not read the notify key after the first deploy | App Service cached the Key Vault reference before the role assignment existed | A deploy step refreshes the Key Vault references |
| Uploads failed with HTTP 500: AWS STS said `InvalidIdentityToken` | Entra v2 tokens carry both `aud` and `azp`; STS then checks `azp` (the identity that asked for the token) instead of `aud` | A user-assigned identity whose client id Terraform knows; that id is on the IAM OIDC provider. The API logs a startup self-test of this exchange |
| Terraform wanted to replace an Azure role assignment on a clean plan | Windows CRLF line endings inside a heredoc condition | `.gitattributes` forces LF for `*.tf` |
| Pull-request plan failed while a deploy was running | Remote state lock held by the deploy | `-lock-timeout=10m` on plans and applies |

## Contributions

Single-person project: all parts by temfke.

## Possible improvements

- Separate read-only identities for pull-request plans (today PR and main share one identity per cloud).
- Disable shared-key access on the state storage account.
- Content Security Policy on the front end; presigned POST with a size limit instead of PUT.
- Paid App Service tier with Always On (the F1 API cold-starts after idle periods).
- A timer-triggered job that marks photos stuck in `processing` (an upload that never reached S3) as failed.
- Delete and share features (left out on purpose to keep the scope small).
