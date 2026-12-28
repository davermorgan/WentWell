# Set by the deploy workflow from GitHub repository variables (docs/deploying.md).

variable "github_client_id" {
  description = "dev's GitHub App's client ID. From the DEV_GITHUB_APP_CLIENT_ID repository variable."
  type        = string
}

variable "github_app_slug" {
  description = "dev's GitHub App's slug. From the DEV_GITHUB_APP_SLUG repository variable."
  type        = string
}
