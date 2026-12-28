# Next steps

Where the work is up to. Delete this file once it's all done.

Pull request #1 moves the app to Lambda, API Gateway and Aurora DSQL. Nothing is deployed yet.

## 1. Repo settings

- Make `main` the default branch. Do this before turning on deleting branches after merging.
- Allow squash merges only, and delete branches after merging.
- Add a ruleset on `main` that blocks force-pushes and deletion, requires a pull request with 0 approvals, and requires the `test` check from GitHub Actions.

## 2. Terraform and deploys, in a second pull request

- A new AWS account called `wentwell`, in eu-west-2 (London), in the owner's existing AWS organisation.
- Dev on `dev.wentwell.app`, deployed on every merge to `main`. Live on `wentwell.app`, deployed when a GitHub release is published. The owner still has to confirm that `wentwell.app` is the domain.
- DNS on Cloudflare, managed in Terraform.
- GitHub Actions signs in to AWS with OIDC, with no stored keys.
- Under about $1 a month for both environments, with nothing always on.
- Each deploy runs the `migrate` function before the new version goes live. See [architecture.md](architecture.md).
- A step-by-step guide for the AWS account, the Cloudflare token and the two GitHub Apps (dev and live).

The owner's DoesCook repo has Terraform and workflows for the same kind of setup, which are a useful pattern to copy.

## 3. First run on dev

It's the first time the app meets real Aurora DSQL and API Gateway, so go through a whole retro there before the first release: sign-in, live updates between two people, and creating a GitHub issue.
