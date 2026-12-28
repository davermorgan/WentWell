variable "name" {
  description = "Starts the name of everything in the environment, such as wentwell-dev."
  type        = string
}

variable "zone" {
  description = "The domain's zone on Cloudflare, such as wentwell.app."
  type        = string
}

variable "host" {
  description = "Where the app is, such as dev.wentwell.app. Live updates are on live.<host>."
  type        = string
}

variable "github_client_id" {
  description = "The environment's GitHub App's client ID (docs/deploying.md)."
  type        = string

  validation {
    condition     = length(var.github_client_id) > 0
    error_message = "Set the GitHub App's client ID: see docs/deploying.md."
  }
}

variable "github_app_slug" {
  description = "The environment's GitHub App's slug, from its address on GitHub."
  type        = string

  validation {
    condition     = length(var.github_app_slug) > 0
    error_message = "Set the GitHub App's slug: see docs/deploying.md."
  }
}

variable "organisation_creators" {
  description = "GitHub logins that may create organisations, comma separated, or * for anyone."
  type        = string
}

variable "throttling" {
  description = "Requests per second each API takes, as a burst and then steadily: a cap on cost."
  type        = object({ burst = number, rate = number })
  default     = { burst = 100, rate = 50 }
}

variable "log_retention_days" {
  description = "How long logs are kept."
  type        = number
  default     = 30
}
