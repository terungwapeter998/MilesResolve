"""Sets the login roles' passwords and installs the tenant-token signing key, after migrate.py. Standard library and psql only.

Usage: PG* variables as for migrate.py, then python tools/db/provision.py <directory>
The directory holds one file per role to enable (mr_app, mr_ingress, ...) with its password, and optionally token.key (64 hex
characters) with token.kid. Passwords are sent to the server already hashed (SCRAM-SHA-256), so they never reach its logs.
"""
import base64
import hashlib
import hmac
import os
import re
import secrets
import sys
from pathlib import Path

from migrate import must

ROLES = ("mr_app", "mr_platform", "mr_identity", "mr_ingress", "mr_relay", "mr_maintenance", "mr_content")

# Keep the statements that carry key material out of the server log, including when one of them fails.
QUIET = ("SET client_min_messages = warning; SET log_statement = 'none'; SET log_min_error_statement = 'panic'; "
         "SET log_min_duration_statement = -1; SET log_min_duration_sample = -1; SET log_transaction_sample_rate = 0; ")


def scram(password, salt=None, iterations=4096):
    salt = salt or secrets.token_bytes(16)
    salted = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, iterations)
    stored = hashlib.sha256(hmac.digest(salted, b"Client Key", "sha256")).digest()
    server = hmac.digest(salted, b"Server Key", "sha256")
    b64 = lambda raw: base64.b64encode(raw).decode()
    return f"SCRAM-SHA-256${iterations}:{b64(salt)}${b64(stored)}:{b64(server)}"


def read_key(directory):
    key = (directory / "token.key").read_text(encoding="utf-8").strip()
    kid = (directory / "token.kid").read_text(encoding="utf-8").strip()
    if not re.fullmatch(r"[0-9a-f]{64}", key) or not re.fullmatch(r"[A-Za-z0-9_-]{1,32}", kid):
        sys.exit("token.key must be 64 hex characters and token.kid a short identifier")
    return kid, key


def main(argv):
    if len(argv) != 2 or not Path(argv[1]).is_dir():
        sys.exit(__doc__)
    directory = Path(argv[1])
    for role in ROLES:
        file = directory / role
        if not file.exists():
            continue
        password = file.read_text(encoding="utf-8").strip()
        if len(password) < 16 or not password.isascii():
            sys.exit(f"{role}: the password must be at least 16 ASCII characters")
        must(f"ALTER ROLE {role} PASSWORD '{scram(password)}'")
        print(f"password set: {role}")
    if (directory / "token.key").exists():
        kid, key = read_key(directory)
        # an existing kid is left as it is: keys are rotated with rotate_key.py, never by overwriting
        must(f"{QUIET}INSERT INTO app_private.tenant_keys (kid, secret, state) VALUES ('{kid}', decode('{key}', 'hex'), 'active') "
             "ON CONFLICT (kid) DO NOTHING")
        print(f"signing key present: {kid}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
