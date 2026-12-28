# Live, on wentwell.app: deployed when a GitHub release is published.
# Applied by .github/workflows/deploy.yml; see docs/deploying.md.

terraform {
  required_version = "~> 1.17"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.70"
    }
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.29"
    }
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.8"
    }
  }

  # The bucket comes from infra/bootstrap, and is given at init:
  #   terraform init -backend-config="bucket=<TF_STATE_BUCKET>"
  backend "s3" {
    key          = "live/terraform.tfstate"
    region       = "eu-west-2"
    encrypt      = true
    use_lockfile = true
  }
}

locals {
  zone = "wentwell.app"
}

provider "aws" {
  region = "eu-west-2"

  default_tags {
    tags = {
      Project     = "wentwell"
      Environment = "live"
      ManagedBy   = "terraform"
    }
  }
}

# Signs in with CLOUDFLARE_API_TOKEN from the environment.
provider "cloudflare" {}

module "environment" {
  source = "../../modules/environment"

  name = "wentwell-live"
  zone = local.zone
  host = local.zone

  github_client_id      = var.github_client_id
  github_app_slug       = var.github_app_slug
  organisation_creators = "davermorgan"
}
