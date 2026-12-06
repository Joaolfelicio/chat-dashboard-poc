#!/usr/bin/env bash
set -euo pipefail
: "${PILOT_AUTH_CLIENT_ID:?Set PILOT_AUTH_CLIENT_ID}"
url="${1%/}"
if [[ ! "$url" =~ ^https://[a-z0-9][a-z0-9.-]*\.azurecontainerapps\.io$ ]]; then
  echo 'Use the HTTPS root URL of the pilot Container App.' >&2
  exit 2
fi

status="$(curl --silent --show-error --fail --retry 8 --retry-delay 5 --retry-all-errors --max-time 20 "$url/healthz")"
jq -e '. == {"status":"ready"}' <<< "$status" >/dev/null
token="$(az account get-access-token --resource "api://$PILOT_AUTH_CLIENT_ID" --query accessToken -o tsv)"
test -n "$token"
response="$(mktemp)"
trap 'rm -f "$response"' EXIT

request() {
  local method="$1" path="$2"
  shift 2
  printf 'header = "Authorization: Bearer %s"\n' "$token" |
    curl --config - --silent --show-error --max-time 25 --output "$response" --write-out '%{http_code}' \
      --request "$method" "$url$path" "$@"
}

for filter in '{}:996' '{"destinationStation":"union"}:161' '{"station":"market","destinationStation":"union"}:32'; do
  filters="${filter%:*}"
  count="${filter##*:}"
  payload="$(jq -nc --argjson filters "$filters" '{templateId:"bike-share",filters:$filters,sort:"fixture",page:1}')"
  [[ "$(request QUERY /api/dashboard --header 'Content-Type: application/json' --data "$payload")" == 200 ]]
  jq -e --argjson count "$count" '.metrics.matchingTrips == $count' "$response" >/dev/null
done

for check in 'GET /' 'GET /api/trips/1' 'GET /api/analytics/report' 'POST /api/analytics/interactions' 'POST /api/assistant/interpret' 'POST /api/dashboard'; do
  read -r method path <<< "$check"
  [[ "$(request "$method" "$path")" == 403 ]]
  jq -e '.code == "forbidden"' "$response" >/dev/null
done
printf '%s\n' 'Read-only dashboard smoke checks passed.'
