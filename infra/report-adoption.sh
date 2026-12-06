#!/usr/bin/env bash
set -euo pipefail
: "${COSMOS_ENDPOINT:?Set COSMOS_ENDPOINT}"
: "${COSMOS_DATABASE:?Set COSMOS_DATABASE}"
: "${PILOT_ID:?Set PILOT_ID}"
if [[ $# != 2 ]]; then
  echo 'Usage: infra/report-adoption.sh <from-inclusive> <to-exclusive> (RFC 3339)' >&2
  exit 2
fi

root="$(cd "$(dirname "$0")/.." && pwd)"
if [[ -z "${PILOT_DATA_BIN:-}" ]]; then
  cargo build --quiet --locked --manifest-path "$root/backend/Cargo.toml" --bin pilot-data
  PILOT_DATA_BIN="$root/backend/target/debug/pilot-data"
fi
token="$(az account get-access-token --resource 'https://cosmos.azure.com/' --query accessToken -o tsv)"
PILOT_COSMOS_TOKEN="$token" exec "$PILOT_DATA_BIN" report "$@"
