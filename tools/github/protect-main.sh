#!/usr/bin/env bash
# Protects the main branch: changes only through a pull request whose required checks passed on an up-to-date branch; no force
# push, no deletion; administrators included. Run by the repository owner, with `gh auth login` done. It changes GitHub settings.
#
#   tools/github/protect-main.sh <owner/repo> [--apply]
#
# Without --apply it only prints what would be sent. Set REQUIRED_APPROVALS=1 once a second trusted person exists; with a
# single administrator nobody could approve their own change, so the default is 0 and code-owner review stays off.
# GitHub offers branch protection on private repositories only on paid plans.
set -euo pipefail

repo="${1:?usage: protect-main.sh <owner/repo> [--apply]}"
apply="${2:-}"
[[ "$repo" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || { echo "give the repository as owner/name" >&2; exit 2; }
approvals="${REQUIRED_APPROVALS:-0}"
[[ "$approvals" =~ ^[0-6]$ ]] || { echo "REQUIRED_APPROVALS must be 0 to 6" >&2; exit 2; }
code_owners=false
[ "$approvals" -gt 0 ] && code_owners=true

# The job ids in .github/workflows/security.yml. A new job there must be added here.
body=$(cat <<JSON
{
  "required_status_checks": { "strict": true, "contexts": ["secrets", "tenant-isolation", "identity-provider", "verify"] },
  "enforce_admins": true,
  "required_pull_request_reviews": {
    "required_approving_review_count": $approvals,
    "require_code_owner_reviews": $code_owners,
    "dismiss_stale_reviews": true
  },
  "restrictions": null,
  "allow_force_pushes": false,
  "allow_deletions": false,
  "required_conversation_resolution": true,
  "required_linear_history": false
}
JSON
)

if [ "$apply" != "--apply" ]; then
  echo "Would send to repos/$repo/branches/main/protection (add --apply to do it):"
  printf '%s\n' "$body"
  exit 0
fi
printf '%s' "$body" | gh api --method PUT -H "Accept: application/vnd.github+json" "repos/$repo/branches/main/protection" --input -
echo
echo "Applied. Current settings:"
gh api "repos/$repo/branches/main/protection" \
  --jq '{checks: .required_status_checks.contexts, admins: .enforce_admins.enabled, force_pushes: .allow_force_pushes.enabled}'
