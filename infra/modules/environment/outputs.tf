output "app_url" {
  value = "https://${var.host}"
}

# For the deploy workflow, which uploads the code to them.
output "functions" {
  value = { for name, function in aws_lambda_function.this : name => function.function_name }
}
