#!/usr/bin/env bash
# Stops early, with a clear message, if the one-off setup for an environment
# hasn't been done (docs/deploying.md). Usage: infra/check-setup.sh dev|live
set -euo pipefail

environment="$1"
upper="$(echo "$environment" | tr '[:lower:]' '[:upper:]')"
guide="docs/deploying.md"
missing=0

fail() {
  echo "::error::$1 See $guide."
  missing=1
}

if [ -z "${CLOUDFLARE_API_TOKEN:-}" ]; then
  fail "No Cloudflare token: set CLOUDFLARE_PLAN_TOKEN (repository secret) and CLOUDFLARE_API_TOKEN (secret in the dev and live environments)."
fi

if [ -z "${TF_VAR_github_client_id:-}" ] || [ -z "${TF_VAR_github_app_slug:-}" ]; then
  fail "No GitHub App for $environment: set the ${upper}_GITHUB_APP_CLIENT_ID and ${upper}_GITHUB_APP_SLUG repository variables."
fi

# The secret settings are put in Parameter Store by hand, and server/lambda.ts
# reads them when it starts. This only looks at their names.
found="$(aws ssm describe-parameters \
  --parameter-filters "Key=Path,Values=/wentwell-$environment" \
  --query 'Parameters[].Name' --output text)"
for name in GITHUB_CLIENT_SECRET TOKEN_KEY; do
  if ! grep -qw "/wentwell-$environment/$name" <<<"$found"; then
    fail "/wentwell-$environment/$name isn't in Parameter Store."
  fi
done

exit $missing
