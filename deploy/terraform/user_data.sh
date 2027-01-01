#!/usr/bin/env bash
# First boot: the tools the deployment needs. Code and secrets are put on the host by a person (see README.md).
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y --no-install-recommends docker.io docker-compose-v2 git age openssl
snap install aws-cli --classic
systemctl enable --now docker
