# One-off setup in the wentwell AWS account, applied by hand with admin
# credentials (docs/deploying.md). Everything else is applied by GitHub Actions.
#
# Makes the bucket for Terraform's state, the roles GitHub Actions signs in
# with (OIDC, so no AWS keys are stored anywhere), and a budget alert.

terraform {
  required_version = "~> 1.17"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.70"
    }
  }

  # State stays here (terraform.tfstate, gitignored), because this makes the
  # bucket the other states live in. If it's lost, import the resources again.
}

provider "aws" {
  region = "eu-west-2"

  default_tags {
    tags = {
      Project   = "wentwell"
      Stack     = "bootstrap"
      ManagedBy = "terraform"
    }
  }
}

data "aws_caller_identity" "current" {}

# --- Terraform state ----------------------------------------------------------

resource "aws_s3_bucket" "state" {
  bucket = "wentwell-tfstate-${data.aws_caller_identity.current.account_id}"

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_versioning" "state" {
  bucket = aws_s3_bucket.state.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "state" {
  bucket = aws_s3_bucket.state.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_public_access_block" "state" {
  bucket = aws_s3_bucket.state.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "state" {
  bucket = aws_s3_bucket.state.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "state" {
  bucket = aws_s3_bucket.state.id

  rule {
    id     = "expire-old-state-versions"
    status = "Enabled"

    filter {}

    noncurrent_version_expiration {
      noncurrent_days = 90
    }
  }
}

# --- GitHub Actions sign-in (OIDC) --------------------------------------------

resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

# Who may take each role: pull requests may only look (terraform plan), and
# each environment's deploys run in the GitHub environment of that name, which
# decides which branches and tags may use it (docs/deploying.md).
locals {
  roles = {
    plan = {
      subject     = "pull_request"
      description = "GitHub Actions on pull requests: terraform plan, read only"
      policy      = "arn:aws:iam::aws:policy/ReadOnlyAccess"
    }
    dev = {
      subject     = "environment:dev"
      description = "GitHub Actions in the dev environment (main only): apply and deploy dev"
      policy      = "arn:aws:iam::aws:policy/AdministratorAccess"
    }
    live = {
      subject     = "environment:live"
      description = "GitHub Actions in the live environment (v* tags only): apply and deploy live"
      policy      = "arn:aws:iam::aws:policy/AdministratorAccess"
    }
  }
}

data "aws_iam_policy_document" "github_trust" {
  for_each = local.roles

  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]

    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.github.arn]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["${var.github_subject_prefix}:${each.value.subject}"]
    }
  }
}

resource "aws_iam_role" "github" {
  for_each = local.roles

  name               = "wentwell-github-${each.key}"
  description        = each.value.description
  assume_role_policy = data.aws_iam_policy_document.github_trust[each.key].json
}

resource "aws_iam_role_policy_attachment" "github" {
  for_each = local.roles

  role       = aws_iam_role.github[each.key].name
  policy_arn = each.value.policy
}

# --- Cost alert -----------------------------------------------------------------

# Both environments together should cost under about $1 a month.
resource "aws_budgets_budget" "monthly" {
  name         = "wentwell-monthly"
  budget_type  = "COST"
  limit_amount = tostring(var.monthly_budget_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = var.budget_emails
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    notification_type          = "FORECASTED"
    subscriber_email_addresses = var.budget_emails
  }
}
