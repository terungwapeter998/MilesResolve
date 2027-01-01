#!/usr/bin/env bash
# Makes the private authority and the database's certificate: deploy/certs.sh. The authority's key is needed only to make
# a new certificate; move it off this host. Refuses to overwrite. The certificate lasts 397 days; the worker reports the
# time left.
set -euo pipefail
umask 077
dir="$(cd "$(dirname "$0")" && pwd)/secrets/pg"
[ ! -e "$dir/server.key" ] || { echo "$dir already has a certificate: move it away first" >&2; exit 2; }
mkdir -p "$dir"
cd "$dir"
openssl req -x509 -newkey rsa:3072 -nodes -days 1825 -subj "/CN=MilesResolve database authority" -keyout ca.key -out ca.pem
openssl req -newkey rsa:3072 -nodes -subj "/CN=database" -keyout server.key -out server.csr
openssl x509 -req -in server.csr -CA ca.pem -CAkey ca.key -CAcreateserial -days 397 -out server.crt \
  -extfile <(printf "subjectAltName=DNS:database\nextendedKeyUsage=serverAuth")
rm -f server.csr ca.srl
# certificates are public; the containers read them as their own users
chmod 644 ca.pem server.crt
echo "made $dir: ca.pem server.crt server.key (move ca.key elsewhere)"
