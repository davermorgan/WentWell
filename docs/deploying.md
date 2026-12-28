# Deploying

WentWell runs in its own AWS account, `wentwell`, in London (eu-west-2). There are two environments:

| | Address | Deployed |
| --- | --- | --- |
| **dev** | `dev.wentwell.app` | by every merge to `main` |
| **live** | `wentwell.app` | when a GitHub release is published |

Live updates are on `live.` in front of each address. [architecture.md](architecture.md) says what runs where.

`infra/` holds the Terraform:

- `bootstrap/` is applied once, by hand. It makes the bucket for Terraform's state, the roles that GitHub Actions signs in with, and a budget alert.
- `envs/dev` and `envs/live` are applied by GitHub Actions, using `modules/environment`.

GitHub Actions signs in to AWS with OIDC, so no AWS keys are stored anywhere. Pull requests that change `infra/` get a check of the Terraform and a plan for both environments, which only reads.

## How a deploy goes

[deploy.yml](../.github/workflows/deploy.yml) does it, one deploy per environment at a time:

1. It builds the Lambda bundle (`pnpm build:lambda`).
2. It applies the environment's Terraform. Terraform made each function with placeholder code, and never changes the code itself.
3. It uploads the code to `migrate` and runs it. If the migration fails, the deploy stops and the old version carries on.
4. It uploads the code to `live`, then `http`.
5. It checks that `/healthz` answers. That route also queries the database.

On the very first deploy, the functions answer 503 until step 4 is done.

## One-off setup

Do these in order. Setting `TF_STATE_BUCKET` comes last, because that's what turns the deploys on.

The commands use the `gh`, `aws` and `terraform` command lines. They're written for bash (macOS, Linux, or Git Bash on Windows). Where PowerShell needs something different, a PowerShell version follows. The others work in either.

### 1. The domain on Cloudflare

Add `wentwell.app` to Cloudflare as a zone, and point the registrar at Cloudflare's name servers. Terraform adds records to the zone but doesn't manage the zone itself, so it can't delete it.

The domain is set in `locals.zone` in `infra/envs/dev/main.tf` and `infra/envs/live/main.tf`. If it's a different domain, change it there, and in the addresses below.

### 2. The AWS account

In the organisation's management account, add an account called `wentwell` (AWS Organizations, then **Add an AWS account**), with an email address that isn't used by any other AWS account.

In IAM Identity Center, give yourself administrator access to it. Under **AWS accounts**, select `wentwell`, then **Assign users or groups**, and pick yourself and the `AdministratorAccess` permission set. Until then, the account won't be offered when you set up the profile below.

Set up a command-line profile for it, called `wentwell` here:

```bash
aws configure sso --profile wentwell
```

It asks:

1. **SSO session name.** If `~/.aws/config` (on Windows, `%USERPROFILE%\.aws\config`) already has an `[sso-session <name>]` for this organisation's Identity Center, give that name. The CLI reuses its start URL and region. Otherwise, give a new name, then the start URL from Identity Center's settings, its region, and `sso:account:access` for the scopes.
2. A browser opens for you to sign in and approve.
3. **Account:** `wentwell`. **Role:** `AdministratorAccess`.
4. **Default client Region:** `eu-west-2`. **Output format:** `json`.

Then check it's the new account:

```bash
aws sts get-caller-identity --profile wentwell
```

When the sign-in runs out, `aws sso login --profile wentwell` starts a new one.

### 3. Bootstrap

```bash
cd infra/bootstrap
echo 'budget_emails = ["you@example.com"]' > terraform.tfvars
AWS_PROFILE=wentwell terraform init
AWS_PROFILE=wentwell terraform apply
```

In PowerShell, make `terraform.tfvars` with `Set-Content`, not `echo … >`. Windows PowerShell's `>` writes UTF-16, which Terraform can't read. You can also make the file in your editor.

```powershell
cd infra/bootstrap
Set-Content -Encoding ascii terraform.tfvars 'budget_emails = ["you@example.com"]'
$env:AWS_PROFILE = 'wentwell'
terraform init
terraform apply
```

The plan should only create things: the bucket and its settings, the OIDC provider, three roles and the budget.

The state stays in `infra/bootstrap/terraform.tfstate`, which isn't committed. Keep a copy somewhere safe.

Set three of the four outputs as repository variables now, still in `infra/bootstrap`. Leave `TF_STATE_BUCKET` until step 8:

```bash
for name in AWS_PLAN_ROLE_ARN AWS_DEV_ROLE_ARN AWS_LIVE_ROLE_ARN; do
  gh variable set "$name" --body "$(terraform output -raw "$name")"
done
```

```powershell
foreach ($name in 'AWS_PLAN_ROLE_ARN', 'AWS_DEV_ROLE_ARN', 'AWS_LIVE_ROLE_ARN') {
  gh variable set $name --body (terraform output -raw $name)
}
```

### 4. GitHub environments

`dev` may only be deployed from `main`, and `live` only from tags that start with `v`. Each AWS role trusts only its own environment, so a deploy to dev can never reach live.

```bash
repo=davermorgan/WentWell
for environment in dev live; do
  gh api -X PUT "repos/$repo/environments/$environment" --input - <<<'{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}'
done
gh api -X POST "repos/$repo/environments/dev/deployment-branch-policies" -f name=main -f type=branch
gh api -X POST "repos/$repo/environments/live/deployment-branch-policies" -f name='v*' -f type=tag
```

```powershell
$repo = 'davermorgan/WentWell'
foreach ($environment in 'dev', 'live') {
  '{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' |
    gh api -X PUT "repos/$repo/environments/$environment" --input -
}
gh api -X POST "repos/$repo/environments/dev/deployment-branch-policies" -f name=main -f type=branch
gh api -X POST "repos/$repo/environments/live/deployment-branch-policies" -f name='v*' -f type=tag
```

### 5. Cloudflare tokens

Under **My Profile**, then **API Tokens**, make two custom tokens, both for the `wentwell.app` zone only:

| Token | Permissions | Where it goes |
| --- | --- | --- |
| Plan | Zone: Read, DNS: Read | repository secret `CLOUDFLARE_PLAN_TOKEN` |
| Deploy | Zone: Read, DNS: Edit | `CLOUDFLARE_API_TOKEN` in both the `dev` and `live` environments |

```bash
gh secret set CLOUDFLARE_PLAN_TOKEN
gh secret set CLOUDFLARE_API_TOKEN --env dev
gh secret set CLOUDFLARE_API_TOKEN --env live
```

Pull requests can't reach the environments' secrets, so only main and releases can change DNS.

### 6. Two GitHub Apps

Make one GitHub App for dev and one for live, as the README's **Set up GitHub** says, with these callback URLs:

- **dev**, called something like "WentWell Dev": `https://dev.wentwell.app/auth/github/callback`
- **live**, called "WentWell": `https://wentwell.app/auth/github/callback`

The slug is the end of the app's address, `github.com/apps/<slug>`. Set each app's client ID and slug as repository variables. They aren't secret:

```bash
gh variable set DEV_GITHUB_APP_CLIENT_ID --body "<dev client ID>"
gh variable set DEV_GITHUB_APP_SLUG --body "<dev slug>"
gh variable set LIVE_GITHUB_APP_CLIENT_ID --body "<live client ID>"
gh variable set LIVE_GITHUB_APP_SLUG --body "<live slug>"
```

### 7. Secrets in Parameter Store

Each environment reads its secrets from Parameter Store when it starts, under `/wentwell-dev` and `/wentwell-live`. Terraform doesn't hold them, so they're never in its state.

```bash
for environment in dev live; do
  read -rsp "$environment GitHub App client secret: " secret; echo
  aws ssm put-parameter --profile wentwell --region eu-west-2 --type SecureString \
    --name "/wentwell-$environment/GITHUB_CLIENT_SECRET" --value "$secret"
  aws ssm put-parameter --profile wentwell --region eu-west-2 --type SecureString \
    --name "/wentwell-$environment/TOKEN_KEY" --value "$(openssl rand -base64 32)"
done
```

```powershell
foreach ($environment in 'dev', 'live') {
  $secret = Read-Host "$environment GitHub App client secret" -AsSecureString
  aws ssm put-parameter --profile wentwell --region eu-west-2 --type SecureString `
    --name "/wentwell-$environment/GITHUB_CLIENT_SECRET" --value ([Net.NetworkCredential]::new('', $secret).Password)
  $key = New-Object byte[] 32
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($key)
  aws ssm put-parameter --profile wentwell --region eu-west-2 --type SecureString `
    --name "/wentwell-$environment/TOKEN_KEY" --value ([Convert]::ToBase64String($key))
}
```

`TOKEN_KEY` encrypts people's GitHub tokens in the database. If it changes, everyone has to sign in again.

### 8. Turn on deploys

```bash
gh variable set TF_STATE_BUCKET --body "$(terraform -chdir=infra/bootstrap output -raw TF_STATE_BUCKET)"
gh workflow run "Deploy dev"
```

From now on, every merge to `main` deploys dev. Then go through a whole retro on dev (see [next-steps.md](next-steps.md)).

### 9. Live

Publish a release with a tag such as `v1.0.0`:

```bash
gh release create v1.0.0 --generate-notes
```

## What it costs

Nothing runs while nobody is using WentWell. Lambda, API Gateway and Aurora DSQL charge for what's used, and a few retros a week stay well inside their free allowances. There are no servers, NAT gateways or load balancers. The budget emails if a month costs more than $1 or is forecast to.

Both APIs are throttled (`throttling` in `infra/modules/environment`), which caps what a flood of requests could cost.

## When something goes wrong

- **A deploy stops at "Check the one-off setup".** Its message names the step above that's missing.
- **The migration failed.** The old version is still answering. Its log is in CloudWatch, under `/aws/lambda/wentwell-<environment>-migrate`. Fix it in a new migration, never by editing one that has shipped.
- **Logs** of each function are under `/aws/lambda/wentwell-<environment>-<function>`, and requests to the app are under `/aws/apigateway/wentwell-<environment>-http`. They're kept for 30 days.
