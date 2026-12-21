variable "name" {
  type    = string
  default = "reworks-eod-digest"
}

variable "instance_name" {
  description = "Only set after a replacement server has taken over. See deploy/README.md."
  type        = string
  default     = null
}

variable "region" {
  type    = string
  default = "us-east-1"
}

variable "bundle_id" {
  description = "Linux, 1 GB RAM, 2 vCPUs, 40 GB SSD, public IPv4. Confirm the current price with: aws lightsail get-bundles"
  type        = string
  default     = "micro_3_0"
}

variable "snapshot_time_utc" {
  description = "HH:00 in UTC. Keep it after the 00:30 UTC database backup."
  type        = string
  default     = "01:00"
}

variable "delete_at" {
  description = "UTC time to delete the server, its snapshots and all saved data, then release the IP. Empty means it stays."
  type        = string
  default     = null

  validation {
    condition     = var.delete_at == null || can(regex("^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\dZ$", var.delete_at)) && can(timeadd(var.delete_at, "0s"))
    error_message = "Use the form 2026-12-31T18:00:00Z."
  }
}

variable "operator_cidr" {
  description = "The only address range allowed to use SSH, for example 203.0.113.7/32"
  type        = string

  validation {
    condition     = can(cidrhost(var.operator_cidr, 0)) && var.operator_cidr != "0.0.0.0/0"
    error_message = "Use a specific CIDR range, not the whole internet."
  }
}

variable "ssh_public_key" {
  type = string
}

variable "alert_email" {
  type = string
}
