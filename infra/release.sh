#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

group="${PILOT_RESOURCE_GROUP:?Set PILOT_RESOURCE_GROUP}"
app="${PILOT_PREFIX:?Set PILOT_PREFIX}"
[[ "$app" =~ ^[a-z][a-z0-9]{1,10}$ ]]
location="${PILOT_LOCATION:-centralus}"
owner_stage_label=luna-stage

app_state() {
  az containerapp show --name "$app" --resource-group "$group" --only-show-errors -o json
}

primary() {
  jq -er '
    . as $app | [.properties.configuration.ingress.traffic[] | select((.weight // 0) > 0)] |
    if length == 1 and .[0].weight == 100 then
      .[0].revisionName // (if .[0].latestRevision then ($app.properties.latestReadyRevisionName // $app.properties.latestRevisionName) else null end)
    else error("Expected one explicitly verified primary revision") end
  ' <<< "$1"
}

route_to() {
  az containerapp ingress traffic set --name "$app" --resource-group "$group" \
    --revision-weight "$1=100" --only-show-errors -o none
  [[ "$(primary "$(app_state)")" == "$1" ]] || return 1
}

retry() {
  for ((attempt=1; attempt<=5; attempt++)); do
    if "$@"; then return 0; fi
    if ((attempt < 5)); then sleep "$((attempt * 5))"; fi
  done
  return 1
}

foundation_value() {
  jq -er --arg name "$1" '.[$name].value' <<< "$foundation"
}

apply_revision() {
  local mode="$1" suffix="$2" previous="$3" benchmark_host="${4:-}"
  az deployment group create --name "dashboard-$suffix" --resource-group "$group" \
    --template-file infra/app.bicep --only-show-errors -o none --parameters \
    "name=$app" "location=$location" "mode=$mode" "revisionSuffix=$suffix" \
    "primaryRevision=$previous" "lunaStageRevision=$luna_stage_revision" "environmentId=$(foundation_value environmentId)" \
    "registryServer=$registry_server" "image=$image" \
    "runtimeIdentityId=$(foundation_value runtimeIdentityId)" \
    "runtimeClientId=$(foundation_value runtimeClientId)" \
    "pullIdentityId=$(foundation_value pullIdentityId)" \
    "tenantId=$PILOT_TENANT_ID" "ownerObjectId=$PILOT_OWNER_OBJECT_ID" \
    "smokeObjectId=$PILOT_SMOKE_OBJECT_ID" "benchmarkObjectId=$(foundation_value benchmarkObjectId)" \
    "benchmarkHost=$benchmark_host" "authClientId=$PILOT_AUTH_CLIENT_ID" \
    "cosmosEndpoint=$COSMOS_ENDPOINT" "cosmosDatabase=$COSMOS_DATABASE" "pilotId=$app" \
    "structuredRequestCap=$structured_request_cap" "foundryEndpoint=$foundry_endpoint" "foundryDeployment=$foundry_deployment" "assistantProvider=$assistant_provider"
}

stage() {
  local output="$1" operation="${2:-stage}" runtime="${PILOT_STAGE_RUNTIME:-dotnet}" dockerfile
  local structured_request_cap=40
  if [[ "$operation" == deploy ]]; then
    [[ "$runtime" == dotnet && "${PILOT_STAGE_PROVIDER:-decision}" == structured ]] || return 2
    structured_request_cap=200
  fi
  case "$runtime" in
    rust) dockerfile=Dockerfile ;;
    dotnet) dockerfile=Dockerfile.dotnet ;;
    *) printf '%s\n' 'Stage runtime must be rust or dotnet.' >&2; return 2 ;;
  esac
  : "${PILOT_SUBSCRIPTION_ID:?}" "${PILOT_TENANT_ID:?}" "${PILOT_OWNER_OBJECT_ID:?}"
  : "${PILOT_SMOKE_OBJECT_ID:?}" "${PILOT_AUTH_CLIENT_ID:?}" "${PILOT_FOUNDRY_ENDPOINT:?}"
  : "${PILOT_FOUNDRY_DEPLOYMENT:?}" "${PILOT_MONTHLY_USD:?}" "${PILOT_REPOSITORY_SUBJECT:?}"
  local assistant_provider="${PILOT_STAGE_PROVIDER:-decision}"
  local foundry_endpoint="$PILOT_FOUNDRY_ENDPOINT" foundry_deployment="$PILOT_FOUNDRY_DEPLOYMENT"
  case "$assistant_provider" in
    decision) ;;
    structured)
      [[ "$runtime" == dotnet ]]
      foundry_endpoint="${PILOT_LUNA_ENDPOINT:?}"
      foundry_deployment="${PILOT_LUNA_DEPLOYMENT:?}"
      ;;
    *) printf '%s\n' 'Stage provider must be decision or structured.' >&2; return 2 ;;
  esac
  : "${GITHUB_RUN_ID:?}" "${GITHUB_RUN_ATTEMPT:?}" "${GITHUB_SHA:?}"
  jq -en --arg amount "$PILOT_MONTHLY_USD" '($amount|tonumber) as $usd | $usd > 0 and $usd <= 10' >/dev/null
  local quota existing
  quota="$(az rest --method get \
    --url "https://management.azure.com/subscriptions/$PILOT_SUBSCRIPTION_ID/providers/Microsoft.App/locations/$location/usages?api-version=2026-01-01" \
    --query "value[?name.value=='ManagedEnvironmentCount'] | [0]" -o json)"
  existing="$(az containerapp env list --resource-group "$group" -o json |
    jq -er --arg env "$app-env" 'map(select(.name==$env)) | length')"
  jq -e --argjson existing "$existing" '.limit > 0 and ($existing == 1 or .currentValue < .limit)' <<< "$quota" >/dev/null

  local foundation registry_server registry image metadata seed_report fleet_seed_report
  foundation="$(az deployment group create --name "pilot-foundation-$GITHUB_RUN_ID" \
    --resource-group "$group" --template-file infra/main.bicep --parameters \
    "prefix=$app" "location=$location" "repositorySubject=$PILOT_REPOSITORY_SUBJECT" \
    "ownerPrincipal=$PILOT_OWNER_OBJECT_ID" --only-show-errors --query properties.outputs -o json)"
  registry_server="$(foundation_value registryServer)"
  registry="$(foundation_value registryName)"
  export COSMOS_ENDPOINT COSMOS_DATABASE
  COSMOS_ENDPOINT="$(foundation_value cosmosEndpoint)"
  COSMOS_DATABASE="$(foundation_value cosmosDatabase)"
  retry az acr login --name "$registry" --only-show-errors -o none

  local suffix="r$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
  local tag="$registry_server/chat-dashboard:$runtime-$GITHUB_SHA-$GITHUB_RUN_ATTEMPT"
  metadata="$(mktemp)"
  docker buildx build --file "$dockerfile" --platform linux/amd64 --push --tag "$tag" --metadata-file "$metadata" .
  local digest
  digest="$(jq -er '."containerimage.digest" | select(test("^sha256:[0-9a-f]{64}$"))' "$metadata")"
  rm -f "$metadata"
  image="$registry_server/chat-dashboard@$digest"

  cargo build --locked --manifest-path backend/Cargo.toml --bin pilot-data
  seed_report="$(retry infra/seed-trips.sh)"
  jq -e '.datasetId == "bike-share-v1" and .verified == 996' <<< "$seed_report" >/dev/null

  fleet_seed_report="$(retry node infra/seed-maintenance.mjs)"
  jq -e '.datasetId == "fleet-maintenance-v1" and .verified == 112 and .byShop["shop-north"] == 111 and .byShop["shop-south"] == 1' <<< "$fleet_seed_report" >/dev/null

  local apps state previous fqdn revision label candidate luna_stage_revision=""
  apps="$(az containerapp list --resource-group "$group" --only-show-errors -o json)"
  if [[ "$(jq --arg app "$app" '[.[] | select(.name == $app)] | length' <<< "$apps")" == 0 ]]; then
    retry apply_revision hold "hold-$suffix" "$app--hold-$suffix"
  fi
  state="$(app_state)"
  previous="$(primary "$state")"
  fqdn="$(jq -er '.properties.configuration.ingress.fqdn' <<< "$state")"
  luna_stage_revision="$(jq -er --arg label "$owner_stage_label" '
    [.properties.configuration.ingress.traffic[] | select(.label == $label)] |
    if length == 0 then ""
    elif length == 1 and .[0].weight == 0 then .[0].revisionName
    else error("Expected one zero-weight Luna staging revision") end
  ' <<< "$state")"
  [[ -z "$luna_stage_revision" || "$luna_stage_revision" == "$app--"* ]]
  revision="$app--$suffix"
  [[ "$previous" != "$revision" ]] || return 1
  label="$suffix"
  candidate="https://$app---$label.${fqdn#*.}"
  apply_revision pilot "$suffix" "$previous" "${candidate#https://}"
  [[ "$(primary "$(app_state)")" == "$previous" ]] || return 1

  if [[ "$operation" == stage ]]; then
    az containerapp revision label add --resource-group "$group" --name "$app" \
      --revision "$revision" --label "$label" --only-show-errors -o none
  else
    label=""
    candidate="https://$fqdn"
  fi
  mkdir -p "$(dirname "$output")"
  jq -n --arg app "$app" --arg group "$group" --arg candidateUrl "$candidate" --arg publicUrl "https://$fqdn" \
    --arg revision "$revision" --arg previous "$previous" --arg label "$label" --arg image "$image" --arg runtime "$runtime" \
    --arg operation "$operation" --arg assistantProvider "$assistant_provider" --arg commit "$GITHUB_SHA" --arg runId "$GITHUB_RUN_ID" --arg attempt "$GITHUB_RUN_ATTEMPT" \
    --arg benchmarkClientId "$(foundation_value benchmarkClientId)" \
    --argjson seed "$seed_report" --argjson fleetSeed "$fleet_seed_report" \
    '{app:$app,group:$group,candidateUrl:$candidateUrl,publicUrl:$publicUrl,revision:$revision,
      previous:$previous,label:$label,image:$image,runtime:$runtime,operation:$operation,assistantProvider:$assistantProvider,commit:$commit,runId:$runId,attempt:$attempt,
      benchmarkClientId:$benchmarkClientId,seed:$seed,fleetSeed:$fleetSeed}' > "$output"
  printf 'Target for automated verification: %s\n' "$candidate"
}

read_release() {
  local release="$1"
  jq -e --arg app "$app" --arg group "$group" '
    .app == $app and .group == $group and .seed.verified == 996 and
    .revision != .previous and (.revision | startswith($app + "--")) and
    (.previous | startswith($app + "--")) and (.image | test("@sha256:[0-9a-f]{64}$"))
  ' "$release" >/dev/null
  revision="$(jq -er .revision "$release")"
  previous="$(jq -er .previous "$release")"
}

deploy_direct() {
  local release="$1" revision previous state status
  read_release "$release" || return 1
  jq -e '.operation == "deploy" and .assistantProvider == "structured" and .runtime == "dotnet" and .label == ""' "$release" >/dev/null || return 1
  state="$(app_state)"
  [[ "$(primary "$state")" == "$previous" ]] || return 1
  status="$(az containerapp revision show --name "$app" --resource-group "$group" \
    --revision "$revision" --only-show-errors -o json)"
  jq -e --arg image "$(jq -er .image "$release")" '
    .properties.active and .properties.provisioningState == "Provisioned" and
    (.properties.template.containers | any(.name == "dashboard" and .image == $image and
      (.env // [] | any(.name == "PILOT_ASSISTANT_PROVIDER" and .value == "structured"))))
  ' <<< "$status" >/dev/null || return 1
  if [[ -n "${GITHUB_OUTPUT:-}" ]]; then printf 'traffic_attempted=true\n' >> "$GITHUB_OUTPUT"; fi
  route_to "$revision"
}

promote() {
  local release="$1" timing="$2" revision previous state actual_image status
  read_release "$release" || return 1
  python3 infra/verify-browser-timing.py "$release" "$timing" || return 1
  state="$(app_state)"
  [[ "$(primary "$state")" == "$previous" ]] || return 1
  status="$(az containerapp revision show --name "$app" --resource-group "$group" \
    --revision "$revision" --only-show-errors -o json)"
  actual_image="$(jq -er '.properties.template.containers[] | select(.name == "dashboard") | .image' <<< "$status")"
  [[ "$actual_image" == "$(jq -er .image "$release")" ]] || return 1
  jq -e '[.properties.template.containers[] | select(.name == "dashboard") |
    .env[]? | select(.name == "PILOT_ASSISTANT_PROVIDER")] | all(.value == "decision")' <<< "$status" >/dev/null || return 1
  jq -e '.properties.active and .properties.provisioningState == "Provisioned"' <<< "$status" >/dev/null
  jq -e --arg revision "$revision" --arg label "$(jq -er .label "$release")" \
    '.properties.configuration.ingress.traffic | any(.revisionName == $revision and .label == $label)' <<< "$state" >/dev/null
  if [[ -n "${GITHUB_OUTPUT:-}" ]]; then printf 'traffic_attempted=true\n' >> "$GITHUB_OUTPUT"; fi
  route_to "$revision"
}

publish_luna_stage() {
  local release="$1" timing="$2" revision previous state status label fqdn
  read_release "$release" || return 1
  jq -e '.assistantProvider == "structured" and .runtime == "dotnet" and .label == ("r" + .runId + "-" + .attempt)' "$release" >/dev/null || return 1
  python3 infra/verify-browser-timing.py "$release" "$timing" --stage >&2 || return 1
  state="$(app_state)"
  [[ "$(primary "$state")" == "$previous" ]] || return 1
  label="$(jq -er .label "$release")"
  jq -e --arg revision "$revision" --arg label "$label" '
    .properties.configuration.ingress.traffic | any(.revisionName == $revision and .label == $label and .weight == 0)
  ' <<< "$state" >/dev/null || return 1
  status="$(az containerapp revision show --name "$app" --resource-group "$group" \
    --revision "$revision" --only-show-errors -o json)"
  jq -e --arg image "$(jq -er .image "$release")" '
    .properties.active and .properties.provisioningState == "Provisioned" and
    (.properties.template.containers | any(.name == "dashboard" and .image == $image and
      (.env // [] | any(.name == "PILOT_ASSISTANT_PROVIDER" and .value == "structured"))))
  ' <<< "$status" >/dev/null || return 1

  az containerapp revision label add --resource-group "$group" --name "$app" \
    --revision "$revision" --label "$owner_stage_label" --yes --only-show-errors -o none
  state="$(app_state)"
  [[ "$(primary "$state")" == "$previous" ]] || return 1
  jq -e --arg revision "$revision" --arg label "$owner_stage_label" '
    [.properties.configuration.ingress.traffic[] | select(.label == $label)] |
    length == 1 and .[0].revisionName == $revision and .[0].weight == 0
  ' <<< "$state" >/dev/null || return 1
  fqdn="$(jq -er '.properties.configuration.ingress.fqdn' <<< "$state")"
  printf 'https://%s---%s.%s\n' "$app" "$owner_stage_label" "${fqdn#*.}"
}

rollback() {
  local release="$1" revision previous current
  read_release "$release" || return 1
  current="$(primary "$(app_state)")"
  if [[ "$current" == "$previous" ]]; then return 0; fi
  [[ "$current" == "$revision" ]] || return 1
  route_to "$previous"
}

case "${1:-}" in
  stage) if (( $# != 2 )); then exit 2; fi; stage "$2" ;;
  prepare-direct) if (( $# != 2 )); then exit 2; fi; stage "$2" deploy ;;
  deploy-direct) if (( $# != 2 )); then exit 2; fi; deploy_direct "$2" ;;
  promote) if (( $# != 3 )); then exit 2; fi; promote "$2" "$3" ;;
  publish-luna-stage) if (( $# != 3 )); then exit 2; fi; publish_luna_stage "$2" "$3" ;;
  rollback) if (( $# != 2 )); then exit 2; fi; rollback "$2" ;;
  *) printf '%s\n' 'Use stage, prepare-direct, deploy-direct, publish-luna-stage, promote, or rollback.' >&2; exit 2 ;;
esac
