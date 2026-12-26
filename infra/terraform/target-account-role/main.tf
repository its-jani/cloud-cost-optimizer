terraform {
  required_version = ">= 1.5.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = ">= 5.0.0, < 6.75.1"
    }
  }
}

# ---------------------------------------------------------------------------
# Trust policy – permits sts:AssumeRole from the scanner account only when
# the caller supplies the agreed ExternalId.  The ExternalId condition
# prevents the confused-deputy attack when the role ARN is shared.
# ---------------------------------------------------------------------------
data "aws_iam_policy_document" "trust" {
  statement {
    sid     = "AllowScannerAccountAssumeRole"
    effect  = "Allow"
    actions = ["sts:AssumeRole"]

    principals {
      type        = "AWS"
      identifiers = ["arn:aws:iam::${var.scanner_account_id}:root"]
    }

    condition {
      test     = "StringEquals"
      variable = "sts:ExternalId"
      values   = [var.external_id]
    }
  }
}

# ---------------------------------------------------------------------------
# Permission policy – least-privilege read-only actions needed by the
# cloud-cost optimiser scanner.
# ---------------------------------------------------------------------------
data "aws_iam_policy_document" "read_only" {
  statement {
    sid    = "EC2ReadOnly"
    effect = "Allow"
    actions = [
      "ec2:DescribeRegions",
      "ec2:DescribeInstances",
      "ec2:DescribeVolumes",
      "ec2:DescribeAddresses",
    ]
    resources = ["*"]
  }

  statement {
    sid    = "CloudWatchReadOnly"
    effect = "Allow"
    actions = [
      "cloudwatch:GetMetricStatistics",
    ]
    resources = ["*"]
  }

  statement {
    sid    = "S3ReadOnly"
    effect = "Allow"
    actions = [
      "s3:ListAllMyBuckets",
      "s3:GetBucketLocation",
      "s3:GetBucketLifecycleConfiguration",
    ]
    resources = ["*"]
  }

  statement {
    sid    = "IAMReadOnly"
    effect = "Allow"
    actions = [
      "iam:ListUsers",
      "iam:ListAccessKeys",
      "iam:GetAccessKeyLastUsed",
    ]
    resources = ["*"]
  }

  statement {
    sid    = "CostExplorerReadOnly"
    effect = "Allow"
    actions = [
      "ce:GetCostAndUsage",
    ]
    resources = ["*"]
  }
}

# ---------------------------------------------------------------------------
# IAM role
# ---------------------------------------------------------------------------
resource "aws_iam_role" "this" {
  name               = var.role_name
  assume_role_policy = data.aws_iam_policy_document.trust.json

  tags = var.tags
}

# ---------------------------------------------------------------------------
# Inline policy – attached directly to the role so there is no independent
# managed-policy resource that could be accidentally attached elsewhere.
# ---------------------------------------------------------------------------
resource "aws_iam_role_policy" "read_only" {
  name   = "${var.role_name}Policy"
  role   = aws_iam_role.this.id
  policy = data.aws_iam_policy_document.read_only.json
}
