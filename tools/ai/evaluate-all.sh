#!/usr/bin/env bash
# Probes every listed model and evaluates it on every task, with the operator's own provider keys. REAL, BILLED REQUESTS.
#
#   tools/ai/evaluate-all.sh <models.json> <prompt version> [--register]
#
# Needs what apps/ai-admin/cli.ts needs: MR_OPERATOR_ID, MR_OPERATOR_SESSION_ID, MR_OPERATOR_SESSION_SECRET_FILE, PGHOST,
# PGDATABASE, the mr_platform password file, and MR_AI_<PROVIDER>_KEY_FILE for each provider to be tried. A provider without
# a key file is left out. With --register the models and the prompt files are added first (an existing one is left as it is:
# changed prompt text needs a new version number). Run in a git checkout, because an evaluation records the commit.
# It approves, activates and routes nothing: read the reports, then use set-state, set-provider and set-route.
set -euo pipefail

models="${1:?usage: evaluate-all.sh <models.json> <prompt version> [--register]}"
version="${2:?give the prompt version}"
register="${3:-}"
[[ "$version" =~ ^[1-9][0-9]*$ ]] || { echo "the prompt version is a number" >&2; exit 2; }
root="$(cd "$(dirname "$0")/../.." && pwd)"
config="$root/modules/ai-runtime/config"
models="$(cd "$(dirname "$models")" && pwd)/$(basename "$models")"
cd "$root"
admin() { node apps/ai-admin/cli.ts "$@"; }

list="$(node -e 'for (const m of JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))) console.log(`${m.provider} ${m.modelId}`)' "$models" | tr -d '\r')"
tasks=()
for prompt in "$config"/*.prompt.txt; do tasks+=("$(basename "$prompt" .prompt.txt)"); done

if [ "$register" = "--register" ]; then
  admin add-model "$models" || echo "models not added (already registered?)" >&2
  for task in "${tasks[@]}"; do
    admin add-prompt "$task" "$version" "$config/$task.prompt.txt" || echo "prompt $task $version not added (already there?)" >&2
  done
fi

summary=()
failed=0
while read -r provider model_id <&3; do
  id="$provider:$model_id"
  key_var="MR_AI_$(printf '%s' "$provider" | tr '[:lower:]' '[:upper:]')_KEY_FILE"
  if [ -z "${!key_var:-}" ] || [ ! -r "${!key_var}" ]; then
    summary+=("$id: left out ($key_var is not set to a readable file)")
    continue
  fi
  if ! admin probe "$id"; then
    summary+=("$id: probe FAILED, not evaluated")
    failed=1
    continue
  fi
  for task in "${tasks[@]}"; do
    status=0
    admin evaluate "$id" "$task" "$version" "$config/$task.dataset.json" || status=$?
    case "$status" in
      0) summary+=("$id $task: passed") ;;
      2) summary+=("$id $task: did not pass"); failed=1 ;;
      *) summary+=("$id $task: ERROR"); failed=1 ;;
    esac
  done
done 3<<< "$list"

printf '%s\n' "${summary[@]}"
exit "$failed"
