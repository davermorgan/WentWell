# Next steps

Where the work is up to. Delete this file once it's all done.

The app runs on Lambda, API Gateway and Aurora DSQL, and the Terraform and deploy workflows are in `infra/` and `.github/workflows/`. Nothing is deployed yet.

## 1. One-off setup

Follow [deploying.md](deploying.md): the domain on Cloudflare, the `wentwell` AWS account, bootstrap, the GitHub environments, Cloudflare tokens, the two GitHub Apps, and the secrets in Parameter Store. The owner still has to confirm that `wentwell.app` is the domain. If it isn't, change `locals.zone` in both environments first.

## 2. First run on dev

It's the first time the app meets real Aurora DSQL and API Gateway, so go through a whole retro there before the first release: sign-in, live updates between two people, and creating a GitHub issue.
