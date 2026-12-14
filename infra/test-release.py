"""Exercise release routing with a temporary CLI shim and no Azure credentials."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent
APP = "pilot"
CANDIDATE = f"{APP}--r2-1"
PREVIOUS = f"{APP}--hold-r2-1"
HOST = f"https://{APP}---r2-1.example.centralus.azurecontainerapps.io"
IMAGE = f"registry.azurecr.io/chat-dashboard@sha256:{'a' * 64}"

AZ = """#!/usr/bin/env python3
import json, os, pathlib, sys
state = pathlib.Path(os.environ['MOCK_AZ_STATE'])
trace = pathlib.Path(os.environ['MOCK_AZ_TRACE'])
current = state.read_text()
owner_stage = pathlib.Path(os.environ['MOCK_OWNER_STAGE'])
name = os.environ['MOCK_AZ_CANDIDATE']
args = sys.argv[1:]
if args[:2] == ['rest', '--method']:
    print(json.dumps({'currentValue': 0, 'limit': int(os.environ.get('MOCK_AZ_QUOTA', '1'))}))
elif args[:3] == ['containerapp', 'env', 'list']:
    print('[]')
elif args[:2] == ['containerapp', 'list']:
    print(json.dumps([{'name': 'pilot'}] if owner_stage.read_text() else []))
elif args[:2] == ['acr', 'login']:
    pass
elif args[:2] == ['account', 'get-access-token']:
    print('mock-token')
elif args[:3] == ['deployment', 'group', 'create']:
    template = args[args.index('--template-file') + 1]
    if template == 'infra/main.bicep':
        outputs = {key: {'value': value} for key, value in {
            'registryName': 'registry', 'registryServer': 'registry.azurecr.io',
            'environmentId': 'env', 'cosmosEndpoint': 'https://example.documents.azure.com/',
            'cosmosDatabase': 'dashboard', 'runtimeIdentityId': 'runtime',
            'runtimeClientId': 'runtime-client', 'pullIdentityId': 'pull',
            'benchmarkObjectId': 'benchmark', 'benchmarkClientId': 'benchmark-client',
        }.items()}
        print(json.dumps(outputs))
        event = 'foundation'
    elif template == 'infra/app.bicep':
        assert 'image=' + os.environ['MOCK_AZ_IMAGE'] in args
        assert 'benchmarkObjectId=benchmark' in args
        provider = os.environ.get('PILOT_STAGE_PROVIDER', 'decision')
        assert 'assistantProvider=' + provider in args
        assert 'lunaStageRevision=' + owner_stage.read_text() in args
        if provider == 'structured':
            assert 'foundryDeployment=luna' in args
            assert 'foundryEndpoint=https://example.openai.azure.com/' in args
        if 'mode=hold' in args:
            state.write_text(os.environ['MOCK_AZ_HOLD'])
            event = 'hold'
        else:
            assert 'primaryRevision=' + current in args
            assert 'mode=pilot' in args
            event = 'candidate'
    else:
        raise SystemExit('Unexpected ARM template')
    with trace.open('a') as changes:
        print(event, file=changes)
elif args[:4] == ['containerapp', 'revision', 'label', 'add']:
    assert '--revision' in args and name in args
    label = args[args.index('--label') + 1]
    if label == 'luna-stage':
        assert '--yes' in args
        owner_stage.write_text(name)
    with trace.open('a') as changes:
        print('owner-label' if label == 'luna-stage' else 'candidate-label', file=changes)
elif args[:2] == ['containerapp', 'show']:
    traffic = [{'revisionName': current, 'weight': 100}]
    target = owner_stage.read_text()
    if target != name:
        traffic.append({'revisionName': name, 'label': 'r2-1', 'weight': 0})
    if target:
        traffic.append({'revisionName': target, 'label': 'luna-stage', 'weight': 0})
    print(json.dumps({'properties': {'configuration': {'ingress': {
        'fqdn': 'pilot.example.centralus.azurecontainerapps.io', 'traffic': traffic
    }}}}))
elif args[:3] == ['containerapp', 'revision', 'show']:
    print(json.dumps({'properties': {'active': True, 'provisioningState': 'Provisioned',
        'template': {'containers': [{
            'name': 'dashboard', 'image': os.environ['MOCK_AZ_IMAGE'],
            'env': [{'name': 'PILOT_ASSISTANT_PROVIDER', 'value': os.environ.get('PILOT_STAGE_PROVIDER', 'decision')}],
        }]}}}))
elif args[:4] == ['containerapp', 'ingress', 'traffic', 'set']:
    updated = args[args.index('--revision-weight') + 1].split('=')[0]
    state.write_text(updated)
    with trace.open('a') as changes:
        print(updated, file=changes)
else:
    raise SystemExit('Unexpected Azure call: ' + ' '.join(args))
"""

CURL = """#!/usr/bin/env python3
import json, os, pathlib, sys
args = sys.argv[1:]
if args[-1].endswith('/healthz'):
    if '--dump-header' in args:
        headers = pathlib.Path(args[args.index('--dump-header') + 1])
        headers.write_text('HTTP/2 200\\r\\nPilot-Revision: ' + os.environ.get('MOCK_HEALTH_REVISION', '') + '\\r\\n')
    print('{"status":"ready"}')
    raise SystemExit(0)
output = pathlib.Path(args[args.index('--output')+1])
method = args[args.index('--request')+1]
fmt = args[len(args)-1-args[::-1].index('--write-out')+1]
if method == 'QUERY':
    if '--http2' in args and os.environ.get('MOCK_HTTP1_FALLBACK') == 'true':
        output.write_text('{"metrics":{"matchingTrips":996}}')
        print('1.1 200', end='')
    elif 'Dashboard-Projection: table' in args:
        query = json.loads(args[args.index('--data')+1])
        assert query['page'] == 125 and query['filters'] == {} and query['sort'] == 'fixture'
        rows = [{'id': i} for i in range(993, 997)]
        if os.environ.get('MOCK_INCOMPLETE_PAGE') == 'true':
            rows.pop()
        output.write_text(json.dumps(rows))
        print('2 200 0.025', end='')
    else:
        query = json.loads(args[args.index('--data')+1])
        filters = query['filters']
        count = {
            (): 996,
            (('destinationStation', 'union'),): 161,
            (('destinationStation', 'union'), ('station', 'market')): 32,
            (('dayOfWeek', 'monday'), ('station', 'market')): 21,
        }[tuple(sorted(filters.items()))]
        result = {'metrics':{'matchingTrips':count}}
        if query['page'] == 125:
            assert filters == {} and query['sort'] == 'fixture'
            result['table'] = {'rows': [{'id': i} for i in range(993, 997)]}
        output.write_text(json.dumps(result))
        status = {'%{http_version} %{http_code}': ('1.1 200' if '--http1.1' in args else '2 200'),
                  '%{http_version} %{http_code} %{time_total}': '2 200 0.4'}
        print(status.get(fmt, '200'), end='')
else:
    output.write_text('{"code":"forbidden"}')
    print('403', end='')
"""

GH = """#!/usr/bin/env python3
import json, os, pathlib, sys
args = sys.argv[1:]
commit = 'a' * 40
if args[0] == 'api':
    event = os.environ['MOCK_STAGE_EVENT']
    owner = int(os.environ.get('MOCK_STAGE_ACTOR', '1'))
    print(json.dumps({
        'event': event, 'path': '.github/workflows/deploy-pilot.yml',
        'head_branch': os.environ.get('MOCK_STAGE_BRANCH', 'main'),
        'conclusion': 'success', 'actor': {'id': owner}, 'triggering_actor': {'id': owner},
        'head_sha': commit, 'run_attempt': 1,
    }))
elif args[:2] == ['run', 'download']:
    name = args[args.index('--name') + 1]
    path = pathlib.Path(args[args.index('--dir') + 1])
    path.mkdir(parents=True, exist_ok=True)
    if name == 'pilot-stage-1':
        release = json.loads(pathlib.Path(os.environ['MOCK_STAGE_MANIFEST']).read_text())
        (path / 'release.json').write_text(json.dumps(release | {'runId': '2', 'attempt': '1', 'commit': commit}))
    elif name == 'pilot-benchmark-1' and os.environ.get('MOCK_BENCHMARK_MISSING') != 'true':
        (path / 'browser-timing.json').write_text(pathlib.Path(os.environ['MOCK_BROWSER_TIMING']).read_text())
    else:
        raise SystemExit('Stage benchmark is missing')
else:
    raise SystemExit('Unexpected GitHub call')
"""


class ReleaseTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        path = Path(self.temp.name)
        self.state, self.trace = path / "state", path / "trace"
        self.state.write_text(PREVIOUS)
        self.trace.touch()
        self.owner_stage = path / "owner-stage"
        self.owner_stage.touch()
        fake = path / "az"
        fake.write_text(AZ)
        fake.chmod(0o755)
        self.manifest = path / "release.json"
        self.manifest.write_text(json.dumps({
            "app": APP, "group": "rg", "revision": CANDIDATE, "previous": PREVIOUS,
            "label": "r2-1", "runId": "2", "attempt": "1", "candidateUrl": HOST, "image": IMAGE,
            "seed": {"verified": 996},
        }))
        self.timing = path / "timing.json"
        self.environment = os.environ | {
            "PATH": f"{path}{os.pathsep}{os.environ['PATH']}",
            "PILOT_PREFIX": APP, "PILOT_RESOURCE_GROUP": "rg",
            "MOCK_AZ_STATE": str(self.state), "MOCK_AZ_TRACE": str(self.trace),
            "MOCK_OWNER_STAGE": str(self.owner_stage),
            "MOCK_DOCKER_SELECTION": str(path / "docker-selection.json"),
            "MOCK_AZ_IMAGE": IMAGE, "MOCK_AZ_CANDIDATE": CANDIDATE, "MOCK_AZ_HOLD": PREVIOUS,
            "PILOT_SUBSCRIPTION_ID": "subscription", "PILOT_TENANT_ID": "tenant",
            "PILOT_OWNER_OBJECT_ID": "owner", "PILOT_SMOKE_OBJECT_ID": "smoke",
            "PILOT_AUTH_CLIENT_ID": "auth", "PILOT_FOUNDRY_ENDPOINT": "https://example.services.ai.azure.com/",
            "PILOT_FOUNDRY_DEPLOYMENT": "decision", "PILOT_MONTHLY_USD": "5.18",
            "PILOT_REPOSITORY_SUBJECT": "owner@1/repo@2",
            "GITHUB_RUN_ID": "2", "GITHUB_RUN_ATTEMPT": "1", "GITHUB_SHA": "a" * 40,
            "PILOT_DATA_BIN": str(path / "pilot-data"),
            "GITHUB_OUTPUT": str(path / "outputs"),
        }

        files = {
            "node": """#!/usr/bin/env python3
import json, sys
assert sys.argv[1:] == ['infra/seed-maintenance.mjs']
print(json.dumps({'datasetId': 'fleet-maintenance-v1', 'verified': 112, 'byShop': {'shop-north': 111, 'shop-south': 1}}))
""",
            "cargo": "#!/usr/bin/env bash\nexit 0\n",
            "docker": """#!/usr/bin/env python3
import json, os, pathlib, sys
args = sys.argv[1:]
path = pathlib.Path(args[args.index('--metadata-file') + 1])
path.write_text(json.dumps({'containerimage.digest': os.environ['MOCK_AZ_IMAGE'].split('@')[1]}))
selection = {name: args[args.index('--' + name) + 1] for name in ('file', 'tag')}
pathlib.Path(os.environ['MOCK_DOCKER_SELECTION']).write_text(json.dumps(selection))
""",
            "pilot-data": """#!/usr/bin/env bash
set -eu
[[ "$1" == seed && "$PILOT_COSMOS_TOKEN" == mock-token ]]
printf 'seed\n' >> "$MOCK_AZ_TRACE"
printf '{"datasetId":"bike-share-v1","verified":996,"created":996}\n'
""",
        }
        for name, source in files.items():
            tool = path / name
            tool.write_text(source)
            tool.chmod(0o755)

    def report(self, *, url=HOST, timing=1800, attempt="1"):
        measurements = {
            "sendToCommitMs": timing, "modelMs": 120, "dataFetchMs": 30, "renderingMs": 2,
        }
        cases = [{"caseId": case, "timings": measurements}
                 for case in ("filter", "sort-page", "chart", "trip")]
        self.timing.write_text(json.dumps({
            "targetUrl": url, "provider": "decision",
            "pilotRelease": {"stageRunId": "2", "stageRunAttempt": attempt, "revision": CANDIDATE},
            "timingGate": True, "network": "test", "browser": "test", "requestGapMs": 5000,
            "cold": cases[0], "warmups": cases[:2], "warm": cases * 5,
            "summary": {"sendToCommitMs": {"p95": timing}},
        }))

    def run_release(self, *args):
        return subprocess.run(
            [str(ROOT / "infra/release.sh"), *map(str, args)],
            cwd=ROOT, env=self.environment, text=True, capture_output=True, check=False,
        )

    def test_smoke_requires_negotiated_http2_even_if_http1_returns_data(self):
        directory = Path(self.temp.name)
        curl = directory / "curl"
        curl.write_text(CURL)
        curl.chmod(0o755)
        evidence = directory / "protocols.json"
        environment = self.environment | {
            "PILOT_AUTH_CLIENT_ID": "app", "PILOT_SMOKE_EVIDENCE": str(evidence),
        }
        def smoke(**extra):
            return subprocess.run(
                [str(ROOT / "infra/smoke.sh"), HOST], env=environment | extra,
                cwd=ROOT, text=True, capture_output=True, check=False,
            )
        failure = smoke(MOCK_HTTP1_FALLBACK="true")
        self.assertNotEqual(failure.returncode, 0)
        self.assertIn("1.1 200", failure.stderr)
        self.assertFalse(evidence.exists())
        failure = smoke(MOCK_INCOMPLETE_PAGE="true")
        self.assertNotEqual(failure.returncode, 0)
        self.assertIn("Table-only QUERY expected trips 993–996", failure.stderr)
        self.assertFalse(evidence.exists())
        result = smoke()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(evidence.read_text()), {
            "url": HOST, "protocols": ["2"],
            "page125": {"tripRows": 4, "fullResponseSeconds": 0.4, "tableResponseSeconds": 0.025},
        })

        fake_sleep = directory / "sleep"
        fake_sleep.write_text("#!/bin/sh\nexit 0\n")
        fake_sleep.chmod(0o755)
        evidence.unlink()
        stale = smoke(PILOT_EXPECTED_REVISION=CANDIDATE, MOCK_HEALTH_REVISION=PREVIOUS)
        self.assertNotEqual(stale.returncode, 0)
        self.assertIn("did not report ready on revision", stale.stderr)
        self.assertFalse(evidence.exists())
        ready = smoke(PILOT_EXPECTED_REVISION=CANDIDATE, MOCK_HEALTH_REVISION=CANDIDATE)
        self.assertEqual(ready.returncode, 0, ready.stderr)
        self.assertEqual(json.loads(evidence.read_text())["revision"], CANDIDATE)

    def test_promotion_accepts_only_trusted_stage_workflow_artifacts(self):
        directory = Path(self.temp.name)
        gh = directory / "gh"
        gh.write_text(GH)
        gh.chmod(0o755)
        environment = self.environment | {
            "GITHUB_REPOSITORY": "owner/repo", "PILOT_OWNER_GITHUB_ID": "1",
            "MOCK_STAGE_MANIFEST": str(self.manifest), "MOCK_BROWSER_TIMING": str(self.timing),
        }
        self.report()

        def download(**extra):
            return subprocess.run(
                [str(ROOT / "infra/download-stage.sh"), "2", str(directory / "download")],
                cwd=ROOT, env=environment | extra, text=True, capture_output=True, check=False,
            )

        self.assertEqual(download(MOCK_STAGE_EVENT="push", MOCK_STAGE_ACTOR="2").returncode, 0)
        self.assertEqual(download(MOCK_STAGE_EVENT="workflow_dispatch").returncode, 0)
        self.assertNotEqual(download(MOCK_STAGE_EVENT="workflow_dispatch", MOCK_STAGE_ACTOR="2").returncode, 0)
        self.assertNotEqual(download(MOCK_STAGE_EVENT="push", MOCK_STAGE_BRANCH="topic").returncode, 0)
        self.assertNotEqual(download(MOCK_STAGE_EVENT="push", MOCK_BENCHMARK_MISSING="true").returncode, 0)
        self.report(attempt="2")
        self.assertNotEqual(download(MOCK_STAGE_EVENT="push").returncode, 0)

    def test_stage_verifies_seed_before_candidate_and_leaves_hold_primary(self):
        result = self.run_release("stage", self.manifest)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.trace.read_text().splitlines(), ["foundation", "seed", "hold", "candidate", "candidate-label"])
        self.assertEqual(self.state.read_text(), PREVIOUS)
        release = json.loads(self.manifest.read_text())
        self.assertEqual(release["candidateUrl"], HOST)
        self.assertEqual(release["image"], IMAGE)
        self.assertEqual(release["benchmarkClientId"], "benchmark-client")
        self.assertEqual(release["previous"], PREVIOUS)
        self.assertEqual(release["seed"]["verified"], 996)
        self.assertEqual(release["runtime"], "dotnet")
        selection = json.loads(Path(self.environment["MOCK_DOCKER_SELECTION"]).read_text())
        self.assertEqual(selection["file"], "Dockerfile.dotnet")
        self.assertIn("/chat-dashboard:dotnet-", selection["tag"])

    def test_structured_stage_keeps_primary_and_cannot_be_promoted(self):
        self.environment.update({
            "PILOT_STAGE_PROVIDER": "structured",
            "PILOT_LUNA_ENDPOINT": "https://example.openai.azure.com/",
            "PILOT_LUNA_DEPLOYMENT": "luna",
        })
        result = self.run_release("stage", self.manifest)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(self.manifest.read_text())["assistantProvider"], "structured")
        self.assertEqual(self.state.read_text(), PREVIOUS)
        self.report(timing=4200)
        report = json.loads(self.timing.read_text()) | {
            "provider": "structured", "requestGapMs": 20000, "timingGate": False,
            "structuredChecks": ["rank", "ranked-trip", "comparison", "scoped-lookup"],
        }
        self.timing.write_text(json.dumps(report))
        verifier = [sys.executable, str(ROOT / "infra/verify-browser-timing.py"),
                    str(self.manifest), str(self.timing)]
        self.assertEqual(subprocess.run([*verifier, "--stage"], capture_output=True).returncode, 0)
        self.assertNotEqual(self.run_release("promote", self.manifest, self.timing).returncode, 0)
        self.assertEqual(self.state.read_text(), PREVIOUS)

    def test_owner_url_moves_only_after_valid_luna_evidence(self):
        old_stage = f"{APP}--previous-luna"
        self.owner_stage.write_text(old_stage)
        self.environment.update({
            "PILOT_STAGE_PROVIDER": "structured",
            "PILOT_LUNA_ENDPOINT": "https://example.openai.azure.com/",
            "PILOT_LUNA_DEPLOYMENT": "luna",
        })
        result = self.run_release("stage", self.manifest)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.owner_stage.read_text(), old_stage)
        self.report()
        report = json.loads(self.timing.read_text()) | {
            "provider": "structured", "requestGapMs": 20000, "structuredChecks": [],
        }
        self.timing.write_text(json.dumps(report))
        self.assertNotEqual(self.run_release("publish-luna-stage", self.manifest, self.timing).returncode, 0)
        self.assertEqual(self.owner_stage.read_text(), old_stage)

        report["structuredChecks"] = ["rank", "ranked-trip", "comparison", "scoped-lookup"]
        self.timing.write_text(json.dumps(report))
        attempt = self.run_release("publish-luna-stage", self.manifest, self.timing)
        self.assertEqual(attempt.returncode, 0, attempt.stderr)
        self.assertEqual(attempt.stdout.strip(), "https://pilot---luna-stage.example.centralus.azurecontainerapps.io")
        self.assertEqual(self.owner_stage.read_text(), CANDIDATE)
        self.assertEqual(self.state.read_text(), PREVIOUS)

    def test_direct_deploy_uses_public_hostname_and_rolls_back(self):
        self.environment.update({
            "PILOT_STAGE_PROVIDER": "structured",
            "PILOT_LUNA_ENDPOINT": "https://example.openai.azure.com/",
            "PILOT_LUNA_DEPLOYMENT": "luna",
        })
        result = self.run_release("prepare-direct", self.manifest)
        self.assertEqual(result.returncode, 0, result.stderr)
        release = json.loads(self.manifest.read_text())
        self.assertEqual(release["operation"], "deploy")
        self.assertEqual(release["candidateUrl"], release["publicUrl"])
        self.assertEqual(release["label"], "")
        self.assertEqual(self.trace.read_text().splitlines(), ["foundation", "seed", "hold", "candidate"])
        self.assertEqual(self.state.read_text(), PREVIOUS)
        result = self.run_release("deploy-direct", self.manifest)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.state.read_text(), CANDIDATE)
        self.assertIn("traffic_attempted=true", Path(self.environment["GITHUB_OUTPUT"]).read_text())
        self.assertEqual(self.run_release("rollback", self.manifest).returncode, 0)
        self.assertEqual(self.state.read_text(), PREVIOUS)

    def test_direct_deploy_rejects_stage_artifact(self):
        self.assertNotEqual(self.run_release("deploy-direct", self.manifest).returncode, 0)
        self.assertEqual(self.state.read_text(), PREVIOUS)

    def test_structured_provider_requires_dotnet(self):
        self.environment.update({"PILOT_STAGE_PROVIDER": "structured", "PILOT_STAGE_RUNTIME": "rust"})
        self.assertNotEqual(self.run_release("stage", self.manifest).returncode, 0)
        self.assertEqual(self.trace.read_text(), "")

    def test_can_stage_rust_reference_without_moving_primary(self):
        self.environment["PILOT_STAGE_RUNTIME"] = "rust"
        result = self.run_release("stage", self.manifest)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.state.read_text(), PREVIOUS)
        self.assertEqual(json.loads(self.manifest.read_text())["runtime"], "rust")
        selection = json.loads(Path(self.environment["MOCK_DOCKER_SELECTION"]).read_text())
        self.assertEqual(selection["file"], "Dockerfile")
        self.assertIn("/chat-dashboard:rust-", selection["tag"])

    def test_unrecognized_runtime_never_provisions(self):
        self.environment["PILOT_STAGE_RUNTIME"] = "unknown"
        self.assertNotEqual(self.run_release("stage", self.manifest).returncode, 0)
        self.assertEqual(self.trace.read_text(), "")

    def test_stage_with_zero_quota_never_provisions(self):
        self.environment["MOCK_AZ_QUOTA"] = "0"
        self.assertNotEqual(self.run_release("stage", self.manifest).returncode, 0)
        self.assertEqual(self.trace.read_text(), "")

    def test_promotion_then_rollback_preserves_original_route(self):
        self.report()
        result = self.run_release("promote", self.manifest, self.timing)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.state.read_text(), CANDIDATE)
        result = self.run_release("rollback", self.manifest)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.state.read_text(), PREVIOUS)
        self.assertEqual(self.trace.read_text().splitlines(), [CANDIDATE, PREVIOUS])

    def test_rejects_foreign_slow_or_superseded_evidence_before_moving_traffic(self):
        for inputs in ({"url": "https://incorrect.azurecontainerapps.io"}, {"timing": 4001}):
            self.report(**inputs)
            self.assertNotEqual(self.run_release("promote", self.manifest, self.timing).returncode, 0)
        self.report()
        self.state.write_text(f"{APP}--someone-else")
        self.assertNotEqual(self.run_release("promote", self.manifest, self.timing).returncode, 0)
        self.assertNotEqual(self.run_release("rollback", self.manifest).returncode, 0)
        self.assertEqual(self.trace.read_text(), "")


if __name__ == "__main__":
    unittest.main()
