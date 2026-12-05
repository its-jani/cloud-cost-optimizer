variable "project_name" {
  description = "Name prefix for platform resources."
  type        = string
  default     = "cloud-cost-optimizer"
}

variable "aws_region" {
  description = "AWS region to deploy into."
  type        = string
  default     = "us-east-1"
}

variable "az_count" {
  description = "Number of AZs / subnet pairs (minimum 2)."
  type        = number
  default     = 2
}

variable "vpc_cidr" {
  description = "CIDR block for the VPC."
  type        = string
  default     = "10.20.0.0/16"
}

variable "db_name" {
  description = "PostgreSQL database name."
  type        = string
  default     = "cloud_cost_optimizer"
}

variable "db_username" {
  description = "PostgreSQL master username."
  type        = string
  default     = "cco_admin"
}

variable "db_instance_class" {
  description = "RDS instance class."
  type        = string
  default     = "db.t4g.micro"
}

variable "db_allocated_storage" {
  description = "RDS allocated storage (GB)."
  type        = number
  default     = 20
}

variable "db_skip_final_snapshot" {
  description = "Skip final snapshot on destroy (set false for production)."
  type        = bool
  default     = true
}

variable "backend_image_tag" {
  description = "Tag for the backend image in ECR."
  type        = string
  default     = "latest"
}

variable "frontend_image_tag" {
  description = "Tag for the frontend image in ECR."
  type        = string
  default     = "latest"
}

variable "backend_cpu" {
  type    = number
  default = 256
}

variable "backend_memory" {
  type    = number
  default = 512
}

variable "frontend_cpu" {
  type    = number
  default = 256
}

variable "frontend_memory" {
  type    = number
  default = 512
}

variable "backend_desired_count" {
  type    = number
  default = 1
}

variable "frontend_desired_count" {
  type    = number
  default = 1
}

variable "tags" {
  description = "Tags applied to all resources."
  type        = map(string)
  default     = {}
}