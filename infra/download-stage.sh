#!/usr/bin/env bash
set -euo pipefail
: "${GITHUB_REPOSITORY:?}" "${PILOT_OWNER_GITHUB_ID:?}"
run="${1:?Stage run ID required}"
output="${2:?Output directory required}"
[[ "$run" =~ ^[0-9]+$ ]]
details="$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$run")"
jq -e --arg owner "$PILOT_OWNER_GITHUB_ID" '
  .event == "workflow_dispatch" and .path == ".github/workflows/deploy-pilot.yml" and
  .head_branch == "main" and .conclusion == "success" and
  (.actor.id|tostring) == $owner and (.triggering_actor.id|tostring) == $owner
' <<< "$details" >/dev/null
attempt="$(jq -er .run_attempt <<< "$details")"
gh run download "$run" --repo "$GITHUB_REPOSITORY" --name "pilot-stage-$attempt" --dir "$output"
jq -e --arg run "$run" --arg attempt "$attempt" --arg sha "$(jq -er .head_sha <<< "$details")" \
  '.runId == $run and .attempt == $attempt and .commit == $sha' "$output/release.json" >/dev/null
gh run download "$run" --repo "$GITHUB_REPOSITORY" --name "pilot-smoke-$attempt" --dir "$output"
jq -e --arg candidate "$(jq -er .candidateUrl "$output/release.json")" \
  '.url == $candidate and .protocols == ["1.1","2"]' "$output/protocols.json" >/dev/null
