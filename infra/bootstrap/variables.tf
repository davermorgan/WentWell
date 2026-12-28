variable "github_subject_prefix" {
  description = <<-EOT
    The start of the `sub` claim in GitHub's OIDC tokens for this repository. It
    names the owner and repository by their numeric IDs, so renaming the repo, or
    someone reusing its name, can't change who is trusted. Check it with:
      gh api repos/davermorgan/WentWell/actions/oidc/customization/sub --jq .sub_claim_prefix
  EOT
  type        = string
  default     = "repo:davermorgan@92306234/WentWell@1513954270"
}

variable "monthly_budget_usd" {
  description = "Spending in a month that sends the budget emails."
  type        = number
  default     = 1
}

variable "budget_emails" {
  description = "Who gets the budget emails. Set in terraform.tfvars, which isn't committed."
  type        = list(string)
}
