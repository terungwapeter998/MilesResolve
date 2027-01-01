output "public_address" {
  value = aws_eip.public.public_ip
}
output "private_addresses" {
  value = { for k, h in aws_instance.host : k => h.private_ip }
}
output "instance_ids" {
  value = { for k, h in aws_instance.host : k => h.id }
}
output "backup_bucket" {
  value = aws_s3_bucket.backups.bucket
}
