#!/usr/bin/env bash
set -euo pipefail
: "${PILOT_AUTH_CLIENT_ID:?Set PILOT_AUTH_CLIENT_ID}"
url="${1%/}"
if [[ ! "$url" =~ ^https://[a-z0-9][a-z0-9.-]*\.azurecontainerapps\.io$ ]]; then
  echo 'Use the HTTPS root URL of the pilot Container App.' >&2
  exit 2
fi

if [[ -n "${PILOT_EXPECTED_REVISION:-}" ]]; then
  headers="$(mktemp)"
  trap 'rm -f "$headers"' EXIT
  ready=false
  for attempt in {1..12}; do
    if status="$(curl --silent --show-error --fail --max-time 20 --dump-header "$headers" "$url/healthz")" &&
      jq -e '. == {"status":"ready"}' <<< "$status" >/dev/null &&
      [[ "$(awk 'tolower($1) == "pilot-revision:" {gsub(/\r/, "", $2); print $2}' "$headers")" == "$PILOT_EXPECTED_REVISION" ]]; then
      ready=true
      break
    fi
    if (( attempt < 12 )); then sleep 5; fi
  done
  if [[ "$ready" != true ]]; then
    printf 'The public hostname did not report ready on revision %s.\n' "$PILOT_EXPECTED_REVISION" >&2
    exit 1
  fi
  rm -f "$headers"
  trap - EXIT
else
  status="$(curl --silent --show-error --fail --retry 8 --retry-delay 5 --retry-all-errors --max-time 20 "$url/healthz")"
  jq -e '. == {"status":"ready"}' <<< "$status" >/dev/null
fi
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

payload='{"templateId":"bike-share","filters":{},"sort":"fixture","page":1}'
negotiated="$(request QUERY /api/dashboard --http2 \
  --write-out '%{http_version} %{http_code}' --header 'Content-Type: application/json' --data "$payload")"
if [[ "$negotiated" != '2 200' ]] || ! jq -e '.metrics.matchingTrips == 996' "$response" >/dev/null 2>&1; then
  printf 'QUERY expected HTTP 2 with 996 trips; negotiated protocol and status: %s\n' "$negotiated" >&2
  exit 1
fi
printf 'QUERY negotiated HTTP 2 and returned all 996 trips.\n'

for filter in '{}:996' '{"destinationStation":"union"}:161' '{"station":"market","destinationStation":"union"}:32' '{"station":"market","dayOfWeek":"monday"}:21'; do
  filters="${filter%:*}"
  count="${filter##*:}"
  payload="$(jq -nc --argjson filters "$filters" '{templateId:"bike-share",filters:$filters,sort:"fixture",page:1}')"
  status="$(request QUERY /api/dashboard --http2 --header 'Content-Type: application/json' --data "$payload")"
  if [[ "$status" != 200 ]] || ! jq -e --argjson count "$count" '.metrics.matchingTrips == $count' "$response" >/dev/null 2>&1; then
    printf 'QUERY for %s expected %s matching trips (HTTP %s).\n' "$filters" "$count" "$status" >&2
    exit 1
  fi
  printf 'QUERY for %s returned %s matching trips.\n' "$filters" "$count"
done

payload='{"templateId":"bike-share","filters":{},"sort":"fixture","page":125}'
read -r full_protocol full_status full_seconds <<< "$(request QUERY /api/dashboard --http2 \
  --write-out '%{http_version} %{http_code} %{time_total}' --header 'Content-Type: application/json' --data "$payload")"
if [[ "$full_protocol $full_status" != '2 200' ]] || ! jq -e '.metrics.matchingTrips == 996 and [.table.rows[].id] == [993,994,995,996]' "$response" >/dev/null 2>&1; then
  printf 'Full QUERY expected 996 total trips and page 125 (HTTP %s).\n' "$full_status" >&2
  exit 1
fi
read -r table_protocol table_status table_seconds <<< "$(request QUERY /api/dashboard --http2 \
  --write-out '%{http_version} %{http_code} %{time_total}' --header 'Content-Type: application/json' --header 'Dashboard-Projection: table' --data "$payload")"
if [[ "$table_protocol $table_status" != '2 200' ]] || ! jq -e '[.[].id] == [993,994,995,996]' "$response" >/dev/null 2>&1; then
  printf 'Table-only QUERY expected trips 993–996 on page 125 (HTTP %s).\n' "$table_status" >&2
  exit 1
fi
printf 'Page 125 returned four rows. Full response %s s, table-only response %s s.\n' "$full_seconds" "$table_seconds"

for check in 'GET /' 'GET /api/trips/1' 'GET /api/analytics/report' 'POST /api/analytics/interactions' 'POST /api/assistant/interpret' 'POST /api/dashboard'; do
  read -r method path <<< "$check"
  [[ "$(request "$method" "$path")" == 403 ]]
  jq -e '.code == "forbidden"' "$response" >/dev/null
done
if [[ "${PILOT_VERIFY_FLEET:-false}" == true ]]; then
  status="$(request QUERY /api/dashboard --http2 --header 'Content-Type: application/json' \
    --data '{"templateId":"fleet-maintenance","shopId":"shop-north","page":1,"filters":{"assignee":{"scope":"any","personIds":["person-morgan"]}}}')"
  [[ "$status" == 200 ]]
  jq -e '.total == 100 and (.rows | length) == 10 and .rows[0].id == "job-100"' "$response" >/dev/null
  status="$(request QUERY /api/dashboard --http2 --header 'Content-Type: application/json' \
    --data '{"templateId":"fleet-maintenance","shopId":"shop-south","page":1,"filters":{}}')"
  [[ "$status" == 404 ]]
  printf '%s\n' 'Fleet QUERY verified the authorized partition, filtered queue, and denied shop.'
fi
if [[ -n "${PILOT_SMOKE_EVIDENCE:-}" ]]; then
  mkdir -p "$(dirname "$PILOT_SMOKE_EVIDENCE")"
  jq -n --arg url "$url" --arg revision "${PILOT_EXPECTED_REVISION:-}" --argjson full "$full_seconds" --argjson table "$table_seconds" \
    '{url:$url,protocols:["2"],page125:{tripRows:4,fullResponseSeconds:$full,tableResponseSeconds:$table}} + (if $revision == "" then {} else {revision:$revision} end)' > "$PILOT_SMOKE_EVIDENCE"
fi
printf '%s\n' 'Read-only dashboard smoke checks passed.'
