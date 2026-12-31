"""Writes deploy/secrets/realm.json for the identity provider from the realm template, with no users. Standard library only.

Usage: python3 deploy/idp/render_realm.py <console public URL>
Reads the client secret from deploy/secrets/oidc_client (create it first: openssl rand -hex 32). Keycloak imports the realm
only when it does not exist yet; later changes are made in its administration console.
"""
import json
import os
import sys
from pathlib import Path

DEPLOY = Path(__file__).resolve().parents[1]
TEMPLATE = DEPLOY.parent / "tools" / "identity" / "keycloak" / "realm.template.json"


def main(argv):
    if len(argv) != 2 or not argv[1].startswith("https://"):
        sys.exit(__doc__)
    secret = (DEPLOY / "secrets" / "oidc_client").read_text(encoding="utf-8").strip()
    if len(secret) < 32:
        sys.exit("deploy/secrets/oidc_client must hold at least 32 characters")
    realm = (TEMPLATE.read_text(encoding="utf-8")
             .replace('"__CLIENT_SECRET__"', json.dumps(secret))
             .replace('"__REDIRECT_URI__"', json.dumps(argv[1].rstrip("/") + "/auth/callback"))
             .replace("__USERS__", "[]"))
    json.loads(realm)  # fail here rather than in the container
    out = DEPLOY / "secrets" / "realm.json"
    out.write_text(realm, encoding="utf-8")
    os.chmod(out, 0o644)  # the container's user reads it; keep deploy/secrets itself closed to others
    print(f"wrote {out}")


if __name__ == "__main__":
    main(sys.argv)
