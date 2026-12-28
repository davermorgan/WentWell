# One WentWell environment (docs/architecture.md): three Lambda functions from
# one bundle, an HTTP API for the app, a WebSocket API for live updates, an
# Aurora DSQL cluster, and their addresses on Cloudflare. Nothing here runs, or
# costs anything to speak of, while nobody is using it.
#
# Terraform makes the functions with placeholder code and then leaves the code
# alone: the deploy workflow uploads it, to `migrate` first, runs that, and only
# then to `http` and `live` (.github/workflows/deploy.yml).

terraform {
  required_providers {
    aws = {
      source = "hashicorp/aws"
    }
    cloudflare = {
      source = "cloudflare/cloudflare"
    }
    archive = {
      source = "hashicorp/archive"
    }
  }
}

data "aws_region" "current" {}
data "aws_caller_identity" "current" {}

locals {
  region       = data.aws_region.current.region
  account_id   = data.aws_caller_identity.current.account_id
  live_host    = "live.${var.host}"
  secrets_path = "/${var.name}"
  live_stage   = "live"

  functions = {
    # Answers API Gateway, which gives up after 30 seconds.
    http = { memory = 1024, timeout = 29 }
    # Notes who connects to which team, and who leaves.
    live = { memory = 512, timeout = 10 }
    # Changes the schema, once per deploy. Making an index can take a while.
    migrate = { memory = 512, timeout = 900 }
  }
}

# --- Database -------------------------------------------------------------------

resource "aws_dsql_cluster" "this" {
  deletion_protection_enabled = true

  tags = {
    Name = var.name
  }
}

locals {
  dsql_host = "${aws_dsql_cluster.this.identifier}.dsql.${local.region}.on.aws"
}

# --- Functions ------------------------------------------------------------------

# Until the first deploy uploads the real code.
data "archive_file" "placeholder" {
  type        = "zip"
  output_path = "${path.root}/.terraform/placeholder.zip"

  source {
    filename = "server/index.mjs"
    content  = <<-EOT
      export const http = async () => ({ statusCode: 503, headers: { 'content-type': 'text/plain' }, body: 'WentWell is on its way.' })
      export const live = async () => ({ statusCode: 503 })
      export const migrate = async () => { throw new Error('No code has been deployed yet') }
    EOT
  }
}

data "aws_iam_policy_document" "lambda_trust" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "lambda" {
  name               = "${var.name}-lambda"
  assume_role_policy = data.aws_iam_policy_document.lambda_trust.json
}

data "aws_iam_policy_document" "lambda" {
  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = [for name, _ in local.functions : "${aws_cloudwatch_log_group.function[name].arn}:*"]
  }

  # server/db.ts signs in as admin.
  statement {
    sid       = "Database"
    actions   = ["dsql:DbConnectAdmin"]
    resources = [aws_dsql_cluster.this.arn]
  }

  # server/lambda.ts reads every parameter under SECRETS_PATH.
  statement {
    sid       = "Secrets"
    actions   = ["ssm:GetParametersByPath"]
    resources = ["arn:aws:ssm:${local.region}:${local.account_id}:parameter${local.secrets_path}"]
  }

  # server/live-gateway.ts tells browsers that something changed.
  statement {
    sid       = "LiveUpdates"
    actions   = ["execute-api:ManageConnections"]
    resources = ["${aws_apigatewayv2_api.live.execution_arn}/${local.live_stage}/POST/@connections/*"]
  }
}

resource "aws_iam_role_policy" "lambda" {
  name   = "wentwell"
  role   = aws_iam_role.lambda.id
  policy = data.aws_iam_policy_document.lambda.json
}

resource "aws_cloudwatch_log_group" "function" {
  for_each = local.functions

  name              = "/aws/lambda/${var.name}-${each.key}"
  retention_in_days = var.log_retention_days
}

resource "aws_lambda_function" "this" {
  for_each = local.functions

  function_name = "${var.name}-${each.key}"
  role          = aws_iam_role.lambda.arn
  runtime       = "nodejs22.x"
  architectures = ["arm64"]
  handler       = "server/index.${each.key}"
  memory_size   = each.value.memory
  timeout       = each.value.timeout

  filename         = data.archive_file.placeholder.output_path
  source_code_hash = data.archive_file.placeholder.output_base64sha256

  # See server/config.ts. The secret ones are in Parameter Store, set by hand.
  environment {
    variables = {
      APP_URL               = "https://${var.host}"
      DSQL_HOST             = local.dsql_host
      LIVE_URL              = "wss://${local.live_host}"
      LIVE_CALLBACK_URL     = "${replace(aws_apigatewayv2_api.live.api_endpoint, "wss://", "https://")}/${local.live_stage}"
      SECRETS_PATH          = local.secrets_path
      GITHUB_CLIENT_ID      = var.github_client_id
      GITHUB_APP_SLUG       = var.github_app_slug
      ORGANISATION_CREATORS = var.organisation_creators
    }
  }

  depends_on = [aws_cloudwatch_log_group.function, aws_iam_role_policy.lambda]

  # The deploy workflow uploads the code.
  lifecycle {
    ignore_changes = [filename, source_code_hash]
  }
}

# --- The app: an HTTP API -------------------------------------------------------

resource "aws_apigatewayv2_api" "http" {
  name          = "${var.name}-http"
  protocol_type = "HTTP"

  # Only on its own address, where the session cookie is.
  disable_execute_api_endpoint = true
}

resource "aws_apigatewayv2_integration" "http" {
  api_id                 = aws_apigatewayv2_api.http.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.this["http"].invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_route" "http" {
  api_id    = aws_apigatewayv2_api.http.id
  route_key = "$default"
  target    = "integrations/${aws_apigatewayv2_integration.http.id}"
}

resource "aws_cloudwatch_log_group" "http_access" {
  name              = "/aws/apigateway/${var.name}-http"
  retention_in_days = var.log_retention_days
}

resource "aws_apigatewayv2_stage" "http" {
  api_id      = aws_apigatewayv2_api.http.id
  name        = "$default"
  auto_deploy = true

  # A cap on what a flood of requests could cost.
  default_route_settings {
    throttling_burst_limit = var.throttling.burst
    throttling_rate_limit  = var.throttling.rate
  }

  access_log_settings {
    destination_arn = aws_cloudwatch_log_group.http_access.arn
    format = jsonencode({
      requestId = "$context.requestId"
      time      = "$context.requestTime"
      method    = "$context.httpMethod"
      path      = "$context.path"
      status    = "$context.status"
      latencyMs = "$context.responseLatency"
      error     = "$context.integrationErrorMessage"
    })
  }
}

resource "aws_lambda_permission" "http" {
  statement_id  = "api-gateway"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.this["http"].function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.http.execution_arn}/*"
}

# --- Live updates: a WebSocket API ----------------------------------------------

resource "aws_apigatewayv2_api" "live" {
  name                       = "${var.name}-live"
  protocol_type              = "WEBSOCKET"
  route_selection_expression = "$request.body.action"
}

resource "aws_apigatewayv2_integration" "live" {
  api_id           = aws_apigatewayv2_api.live.id
  integration_type = "AWS_PROXY"
  integration_uri  = aws_lambda_function.this["live"].invoke_arn
}

# Browsers only listen, so anything they send goes to $default.
resource "aws_apigatewayv2_route" "live" {
  for_each = toset(["$connect", "$disconnect", "$default"])

  api_id    = aws_apigatewayv2_api.live.id
  route_key = each.key
  target    = "integrations/${aws_apigatewayv2_integration.live.id}"
}

resource "aws_apigatewayv2_stage" "live" {
  api_id      = aws_apigatewayv2_api.live.id
  name        = local.live_stage
  auto_deploy = true

  default_route_settings {
    throttling_burst_limit = var.throttling.burst
    throttling_rate_limit  = var.throttling.rate
  }
}

resource "aws_lambda_permission" "live" {
  statement_id  = "api-gateway"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.this["live"].function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.live.execution_arn}/*"
}

# --- Addresses --------------------------------------------------------------------

# The zone is made by hand (docs/deploying.md) and isn't managed here, so a
# mistake can't delete it.
data "cloudflare_zone" "this" {
  filter = {
    name = var.zone
  }
}

resource "aws_acm_certificate" "this" {
  domain_name               = var.host
  subject_alternative_names = [local.live_host]
  validation_method         = "DNS"

  lifecycle {
    create_before_destroy = true
  }
}

# Keep these for as long as the certificate exists: ACM checks them again
# whenever it renews it.
resource "cloudflare_dns_record" "validation" {
  for_each = {
    for option in aws_acm_certificate.this.domain_validation_options : option.domain_name => option
  }

  zone_id = data.cloudflare_zone.this.zone_id
  name    = trimsuffix(each.value.resource_record_name, ".")
  type    = each.value.resource_record_type
  content = trimsuffix(each.value.resource_record_value, ".")
  ttl     = 1 # automatic
  proxied = false
  comment = "ACM validation for ${each.key}. Managed by Terraform."
}

resource "aws_acm_certificate_validation" "this" {
  certificate_arn         = aws_acm_certificate.this.arn
  validation_record_fqdns = [for record in cloudflare_dns_record.validation : record.name]
}

locals {
  addresses = {
    (var.host)        = { api = aws_apigatewayv2_api.http.id, stage = aws_apigatewayv2_stage.http.id }
    (local.live_host) = { api = aws_apigatewayv2_api.live.id, stage = aws_apigatewayv2_stage.live.id }
  }
}

resource "aws_apigatewayv2_domain_name" "this" {
  for_each = local.addresses

  domain_name = each.key

  domain_name_configuration {
    certificate_arn = aws_acm_certificate_validation.this.certificate_arn
    endpoint_type   = "REGIONAL"
    security_policy = "TLS_1_2"
  }
}

resource "aws_apigatewayv2_api_mapping" "this" {
  for_each = local.addresses

  api_id      = each.value.api
  domain_name = aws_apigatewayv2_domain_name.this[each.key].id
  stage       = each.value.stage
}

# Straight to API Gateway, not through Cloudflare's proxy: API Gateway has the
# certificate.
resource "cloudflare_dns_record" "address" {
  for_each = local.addresses

  zone_id = data.cloudflare_zone.this.zone_id
  name    = each.key
  type    = "CNAME"
  content = aws_apigatewayv2_domain_name.this[each.key].domain_name_configuration[0].target_domain_name
  ttl     = 1 # automatic
  proxied = false
  comment = "WentWell ${var.name}. Managed by Terraform."
}
