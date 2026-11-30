variable "scanner_account_id" {
  description = "AWS account ID of the scanner/orchestrator that will assume this role."
  type        = string

  validation {
    condition     = can(regex("^[0-9]{12}$", var.scanner_account_id))
    error_message = "scanner_account_id must be a 12-digit AWS account ID."
  }
}

variable "external_id" {
  description = "Shared secret (ExternalId) required when assuming the role. Treat this value as a secret."
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.external_id) >= 16
    error_message = "external_id must be at least 16 characters to provide adequate entropy."
  }
}

variable "role_name" {
  description = "Name of the IAM role created in the target account."
  type        = string
  default     = "CloudCostOptimizerRead"
}

variable "tags" {
  description = "Tags applied to all resources."
  type        = map(string)
  default     = {}
}
