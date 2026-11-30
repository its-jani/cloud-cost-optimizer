output "role_arn" {
  description = "ARN of the CloudCostOptimizerRead IAM role. Supply this to the scanner configuration."
  value       = aws_iam_role.this.arn
}

output "role_name" {
  description = "Name of the IAM role."
  value       = aws_iam_role.this.name
}
