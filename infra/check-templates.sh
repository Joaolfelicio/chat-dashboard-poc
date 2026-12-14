#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
compiled="$(mktemp -d)"
trap 'rm -rf "$compiled"' EXIT
for template in *.bicep; do
  "${BICEP_BIN:-bicep}" build "$template" --outdir "$compiled"
done

python3 - "$compiled" <<'PY'
import json
import pathlib
import sys

directory = pathlib.Path(sys.argv[1])

def resource(template, resource_type, index=0):
    resources = json.loads((directory / f"{template}.json").read_text())["resources"]
    return [entry for entry in resources if entry["type"].endswith(resource_type)][index]

app = resource("app", "containerApps")["properties"]
config = app["configuration"]
assert config["activeRevisionsMode"] == "Multiple"
assert config["ingress"]["transport"] == "auto"
assert not config["ingress"]["allowInsecure"]
traffic = config["ingress"]["traffic"]
assert "equals(parameters('mode'), 'hold')" in traffic
assert "createObject('revisionName', parameters('primaryRevision'), 'weight', 100)" in traffic

assert [entry["lifecycle"] for entry in config["identitySettings"]] == ["Main", "None"]
assert app["template"]["scale"] == {"minReplicas": 0, "maxReplicas": 1}

auth = resource("app", "authConfigs")["properties"]
assert auth["platform"]["enabled"]
assert auth["globalValidation"]["excludedPaths"] == ["/healthz"]
assert not auth["login"]["tokenStore"]["enabled"]

store = resource("cosmos", "databaseAccounts")["properties"]
assert store["disableLocalAuth"] and store["enableFreeTier"]
assert resource("cosmos", "sqlDatabases")["properties"]["options"]["throughput"] == 400
cosmos = json.loads((directory / "cosmos.json").read_text())
containers = {
    entry["properties"]["resource"]["id"]: entry["properties"]["resource"]
    for entry in cosmos["resources"] if entry["type"].endswith("/containers")
}
trips, adoption, maintenance = (containers[name] for name in ("trips", "adoption", "maintenance"))
assert trips["partitionKey"]["paths"] == ["/datasetId"]
assert adoption["partitionKey"]["paths"] == ["/pilotId"]
assert maintenance["partitionKey"]["paths"] == ["/shopId"]
assert "defaultTtl" not in adoption
assert [[(path["path"], path["order"]) for path in index] for index in trips["indexingPolicy"]["compositeIndexes"]] == [
    [("/durationMinutes", "ascending"), ("/tripId", "ascending")],
    [("/durationMinutes", "descending"), ("/tripId", "ascending")],
]
assert all(container["indexingPolicy"]["includedPaths"] == [{"path": "/*"}] for container in [trips, adoption, maintenance])

registry = resource("main", "registries")["properties"]
assert not registry["adminUserEnabled"] and not registry["anonymousPullEnabled"]
print("Azure pilot templates compile and retain the release, identity, and storage invariants.")
PY
