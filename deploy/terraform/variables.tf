variable "region" {
  type        = string
  description = "AWS region. It is the residency boundary: everything here stays in it."
}
variable "environment" {
  type    = string
  default = "staging"
}
variable "active" {
  type        = string
  default     = "a"
  description = "Which host serves traffic."
  validation {
    condition     = contains(["a", "b"], var.active)
    error_message = "active is a or b."
  }
}
variable "vpc_cidr" {
  type    = string
  default = "10.20.0.0/16"
}
variable "instance_type" {
  type    = string
  default = "m7i.large" # a starting point, not a measured size
}
variable "disk_gb" {
  type    = number
  default = 100
}
variable "backup_days" {
  type    = number
  default = 35
}
variable "https_sources" {
  type    = list(string)
  default = ["0.0.0.0/0"]
}
