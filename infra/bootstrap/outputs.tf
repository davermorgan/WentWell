# Set these as GitHub repository variables (docs/deploying.md).

output "TF_STATE_BUCKET" {
  value = aws_s3_bucket.state.bucket
}

output "AWS_PLAN_ROLE_ARN" {
  value = aws_iam_role.github["plan"].arn
}

output "AWS_DEV_ROLE_ARN" {
  value = aws_iam_role.github["dev"].arn
}

output "AWS_LIVE_ROLE_ARN" {
  value = aws_iam_role.github["live"].arn
}
