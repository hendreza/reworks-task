terraform {
  required_version = ">= 1.5"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

provider "aws" {
  region = var.region
}

resource "aws_lightsail_key_pair" "operator" {
  name       = "${var.name}-operator"
  public_key = var.ssh_public_key
}

resource "aws_lightsail_instance" "app" {
  name              = coalesce(var.instance_name, var.name)
  availability_zone = "${var.region}a"
  blueprint_id      = "ubuntu_24_04"
  bundle_id         = var.bundle_id
  ip_address_type   = "ipv4"
  key_pair_name     = aws_lightsail_key_pair.operator.name

  # Lightsail keeps the latest seven. They are deleted together with the instance.
  add_on {
    type          = "AutoSnapshot"
    snapshot_time = var.snapshot_time_utc
    status        = "Enabled"
  }

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_lightsail_static_ip" "app" {
  name = "${var.name}-ip"

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_lightsail_static_ip_attachment" "app" {
  static_ip_name = aws_lightsail_static_ip.app.name
  instance_name  = aws_lightsail_instance.app.name
}

# Ports not listed here are closed, including the API's 8000.
resource "aws_lightsail_instance_public_ports" "app" {
  instance_name = aws_lightsail_instance.app.name

  dynamic "port_info" {
    for_each = [80, 443]
    content {
      protocol  = "tcp"
      from_port = port_info.value
      to_port   = port_info.value
      cidrs     = ["0.0.0.0/0"]
    }
  }

  port_info {
    protocol  = "tcp"
    from_port = 22
    to_port   = 22
    cidrs     = [var.operator_cidr]
  }
}

# Alerts only. This never stops the server or caps spending.
resource "aws_budgets_budget" "monthly" {
  name         = "${var.name}-monthly"
  budget_type  = "COST"
  limit_amount = "10"
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  # Only this app's service, so other projects in the account cannot use up the alerts.
  cost_filter {
    name   = "Service"
    values = ["Amazon Lightsail"]
  }

  # Count usage before free credits; with credits included the alerts would stay silent.
  cost_types {
    include_credit = false
    include_refund = false
  }

  dynamic "notification" {
    for_each = [["ACTUAL", 8], ["ACTUAL", 10], ["FORECASTED", 10]]
    content {
      notification_type          = notification.value[0]
      threshold                  = notification.value[1]
      threshold_type             = "ABSOLUTE_VALUE"
      comparison_operator        = "GREATER_THAN"
      subscriber_email_addresses = [var.alert_email]
    }
  }
}

output "public_ip" {
  value = aws_lightsail_static_ip.app.ip_address
}

# Optional end date. The timer runs inside AWS, so it does not depend on anyone's computer.
resource "aws_iam_role" "expiry" {
  count = var.delete_at == null ? 0 : 1
  name  = "${var.name}-expiry"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { Service = "scheduler.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy" "expiry" {
  count = var.delete_at == null ? 0 : 1
  name  = "delete-this-deployment"
  role  = aws_iam_role.expiry[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = "lightsail:DeleteInstance", Resource = aws_lightsail_instance.app.arn },
      { Effect = "Allow", Action = "lightsail:ReleaseStaticIp", Resource = aws_lightsail_static_ip.app.arn },
    ]
  })
}

resource "aws_scheduler_schedule" "expiry" {
  # Repeated an hour later in case the first attempt fails. Deleting something already gone does nothing.
  # Each input is encoded here because Terraform would otherwise turn true into "true".
  for_each = var.delete_at == null ? {} : {
    delete-server       = { after = "0m", action = "deleteInstance", input = jsonencode({ InstanceName = aws_lightsail_instance.app.name, ForceDeleteAddOns = true }) }
    release-ip          = { after = "15m", action = "releaseStaticIp", input = jsonencode({ StaticIpName = aws_lightsail_static_ip.app.name }) }
    delete-server-again = { after = "60m", action = "deleteInstance", input = jsonencode({ InstanceName = aws_lightsail_instance.app.name, ForceDeleteAddOns = true }) }
    release-ip-again    = { after = "75m", action = "releaseStaticIp", input = jsonencode({ StaticIpName = aws_lightsail_static_ip.app.name }) }
  }

  name                         = "${var.name}-${each.key}"
  schedule_expression          = "at(${trimsuffix(timeadd(var.delete_at, each.value.after), "Z")})"
  schedule_expression_timezone = "UTC"
  flexible_time_window { mode = "OFF" }

  target {
    arn      = "arn:aws:scheduler:::aws-sdk:lightsail:${each.value.action}"
    role_arn = aws_iam_role.expiry[0].arn
    input    = each.value.input
  }

  depends_on = [aws_iam_role_policy.expiry]
}
