#!/usr/bin/env bash
set -euo pipefail
: "${COSMOS_ENDPOINT:?Set COSMOS_ENDPOINT}"
: "${COSMOS_DATABASE:?Set COSMOS_DATABASE}"

root="$(cd "$(dirname "$0")/.." && pwd)"
if [[ -z "${PILOT_DATA_BIN:-}" ]]; then
  cargo build --quiet --locked --manifest-path "$root/backend/Cargo.toml" --bin pilot-data
  PILOT_DATA_BIN="$root/backend/target/debug/pilot-data"
fi
token="$(az account get-access-token --resource 'https://cosmos.azure.com/' --query accessToken -o tsv)"
PILOT_COSMOS_TOKEN="$token" exec "$PILOT_DATA_BIN" seed
