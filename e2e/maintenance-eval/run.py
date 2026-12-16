"""Run counted Fleet conversations against recorded plans or a configured app."""

import argparse
import json
import math
import os
import re
from pathlib import Path
import shlex
import subprocess
import time
from urllib.parse import urlsplit

import mlflow

from scorers import score

HERE = Path(__file__).parent
EMPTY = {"templateId": "fleet-maintenance", "shopId": "shop-north", "page": 1, "filters": {}}
STEP_FIELDS = {
    "jobTitle": ("text", "mode"),
    "filter": ("field", "operator", "value", "upper"),
    "clearFilter": ("field",),
    "resetViewFilters": (),
    "assignee": ("text", "scope", "team"),
    "assigneeGroup": ("text", "scope", "mode", "team"),
    "deadlineState": ("mode",),
    "headlineStatus": ("mode",),
    "replaceAssignee": ("text",),
    "selectAssignee": ("number", "scope"),
    "unassigned": ("scope",),
    "rescopeAssignee": ("scope",),
    "sort": ("field", "mode"),
    "clearSort": (),
    "page": ("mode", "number"),
    "open": ("mode", "text", "number"),
    "priorities": ("scope",),
    "blockers": ("scope",),
    "partsBlockers": (),
    "applyPartsAnswer": (),
    "clarify": ("text",),
    "shopBoundary": (),
    "sortUnavailable": (),
    "assignmentScopeQuestion": (),
}


def stub_turn(process, viewer, request, turn):
    steps = []
    for entry in turn["plan"]:
        step = dict(entry)
        if step["operation"] == "assignee":
            step["team"] = step.get("team", step.pop("value", None))
            if step.get("mode") in ("startsWith", "contains"):
                step["operation"] = "assigneeGroup"
        if step["operation"] == "filter":
            field, operator, value = step["field"], step["operator"], step.get("value")
            if field == "owner" and operator == "missing":
                step = {"operation": "unassigned", "scope": "job"}
            elif field == "deadlineState" and operator == "equals":
                step = {"operation": "deadlineState", "mode": value}
            elif field == "status" and operator == "equals":
                step = {"operation": "headlineStatus", "mode": "markedOverdue" if value == "overdue" else value}
        if step.get("scope") == "job":
            step["scope"] = "ownerOnly"
        steps.append(step)
    operations = [step["operation"] for step in steps]
    if operations and all(op in ("priorities", "blockers", "partsBlockers") for op in operations):
        default_target = "information"
    elif operations and all(op in ("clarify", "shopBoundary", "sortUnavailable", "assignmentScopeQuestion") for op in operations):
        default_target = "clarification"
    else:
        default_target = "dashboardView"
    model_plan = {"target": turn.get("target", default_target)}
    if model_plan["target"] != "workRecords":
        model_plan["steps"] = [
            {"operation": step["operation"], **{key: step.get(key) for key in STEP_FIELDS[step["operation"]]}}
            for step in steps
        ]
    process.stdin.write(json.dumps({"viewerId": viewer, "request": request, "modelPlan": {"shopRelation": turn.get("shopRelation", "active"), "plan": model_plan}}) + "\n")
    process.stdin.flush()
    line = process.stdout.readline()
    if not line:
        raise RuntimeError("The C# replay runner ended before returning a result.")
    result = json.loads(line)
    proposal = result["proposal"]
    proposal["evaluationPlan"] = {"target": model_plan["target"], "operations": operations}
    return proposal, result["snapshot"], None, None, None


class RequestError(Exception):
    def __init__(self, code, status=0):
        super().__init__(code)
        self.code = code
        self.status = status


def live_request(base, method, route, payload):
    token = os.environ.get("FLEET_EVAL_BEARER")
    headers = ['Content-Type: application/json', 'Accept: application/json']
    if token:
        headers.append(f"Authorization: Bearer {token}")
    config = [f'url = {json.dumps(base + route)}', f'request = {json.dumps(method)}']
    config += [f'header = {json.dumps(header)}' for header in headers]
    config.append(f'data-binary = {json.dumps(json.dumps(payload, separators=(",", ":")))}')
    info = "\n%{http_code}|%{http_version}|%header{assistant-input-tokens}|%header{assistant-output-tokens}"
    curl = ["curl", "--config", "-", "--silent", "--show-error", "--max-time", "30", "--write-out", info]
    if urlsplit(base).scheme == "https":
        curl.append("--http2")
    reply = subprocess.run(curl, input="\n".join(config) + "\n", text=True, capture_output=True, check=False)
    if reply.returncode:
        raise RequestError("transport_failure")
    try:
        body, metadata = reply.stdout.rsplit("\n", 1)
        status, protocol, input_tokens, output_tokens = metadata.split("|")
        status = int(status)
        payload = json.loads(body)
        usage = {"input": int(input_tokens), "output": int(output_tokens)} if input_tokens and output_tokens else None
    except (ValueError, TypeError) as error:
        raise RequestError("invalid_http_response") from error
    if status < 200 or status >= 300:
        code = payload.get("code") if isinstance(payload, dict) else None
        if not isinstance(code, str) or not re.fullmatch(r"[a-z_]{1,64}", code):
            code = f"http_{status}"
        raise RequestError(code, status)
    if method == "QUERY" and urlsplit(base).scheme == "https" and protocol != "2":
        raise RequestError("query_requires_http2")
    return payload, usage


class LiveEvaluator:
    RETRYABLE = {
        "transport_failure", "provider_rate_limited", "provider_timeout",
        "provider_unreachable", "provider_failure",
    }

    def __init__(self, base, max_calls, pace_seconds=12):
        self.base = base
        self.max_calls = max_calls
        self.pace_seconds = pace_seconds
        self.calls = 0
        self.retries = 0
        self.last_call = None
        self.retry_errors = {}

    def turn(self, request):
        inference_ms = 0
        for attempt in range(3):
            if self.calls == self.max_calls:
                raise RequestError("eval_call_limit")
            if self.last_call is not None:
                wait = self.pace_seconds - (time.perf_counter() - self.last_call)
                if wait > 0:
                    time.sleep(wait)
            self.last_call = time.perf_counter()
            self.calls += 1
            if attempt:
                self.retries += 1
            try:
                proposal, usage = live_request(self.base, "POST", "/api/assistant/interpret", request)
                inference_ms += (time.perf_counter() - self.last_call) * 1000
                break
            except RequestError as error:
                inference_ms += (time.perf_counter() - self.last_call) * 1000
                if error.code not in self.RETRYABLE or attempt == 2:
                    raise
                self.retry_errors[error.code] = self.retry_errors.get(error.code, 0) + 1
                time.sleep(5 * (attempt + 1))
        started = time.perf_counter()
        snapshot, _ = live_request(self.base, "QUERY", "/api/dashboard", proposal.get("query") or request["dashboard"])
        query_ms = (time.perf_counter() - started) * 1000
        return proposal, snapshot, inference_ms, query_ms, usage


def percentile(values, fraction):
    return sorted(values)[math.ceil(len(values) * fraction) - 1]


CASE_FILES = {
    "fleet-page-focus": "fleet-page-focus.jsonl",
    "independent": "independent-cases.jsonl",
    "blind-fleet-blocker": "blind-fleet-blocker.jsonl",
    "fresh-dec15": "fresh-dec15-cases.jsonl",
    "assignee-deadline-check": "assignee-deadline-check.jsonl",
    "fresh-assignee-deadline": "fresh-assignee-deadline.jsonl",
}


def cases_for(split):
    splits = {"holdout", "fresh"} if split == "verification" else {split}
    path = HERE / CASE_FILES.get(split, "cases.jsonl")
    return [row for line in path.read_text().splitlines() if line.strip()
            and (row := json.loads(line)) and (split == "all" or row["split"] in splits)]

def run(args):
    cases = cases_for(args.split)
    if args.review_synthetic and (
        args.split not in CASE_FILES or not args.live or urlsplit(args.live).hostname not in {"127.0.0.1", "localhost"}
    ):
        raise SystemExit("Synthetic review export is limited to the independent or fresh suite on a local fixture API.")
    budgeted = sum(len(case["turns"]) * (args.repeats if case.get("critical") else 1) for case in cases)
    if args.live:
        host = urlsplit(args.live)
        if host.scheme != "https" and not (host.scheme == "http" and host.hostname in {"localhost", "127.0.0.1"}):
            raise SystemExit("Use HTTPS for a remote Fleet eval endpoint.")
        if host.path not in ("", "/") or host.username or host.password or host.query or host.fragment:
            raise SystemExit("Supply the app origin only.")
        if not args.max_calls or budgeted > args.max_calls:
            raise SystemExit(f"The selection needs {budgeted} model calls. Supply an explicit sufficient --max-calls.")
        if any(case.get("viewerId", "person-alex") != "person-alex" for case in cases):
            raise SystemExit("The live pilot replays only the owner scenario.")
    process = subprocess.Popen(shlex.split(args.stub), stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) if args.stub else None
    try:
        return evaluate(args, cases, process)
    finally:
        if process:
            process.stdin.close()
            process.wait(timeout=10)


def evaluate(args, cases, process):
    results = []
    reviewer_samples = []
    live = LiveEvaluator(args.live.rstrip("/"), args.max_calls, args.pace_seconds) if args.live else None
    for case in cases:
        for run_number in range(1, (args.repeats if case.get("critical") else 1) + 1):
            view = {**EMPTY, **case.get("initial", {})}
            history = []
            references = None
            assignee_question = None
            parts_answer = None
            blocked = False
            for number, turn in enumerate(case["turns"], 1):
                if "uiView" in turn:
                    view = {**view, **turn["uiView"]}
                    history = []
                    references = None
                    assignee_question = None
                request = {
                    "templateId": "fleet-maintenance", "message": turn["prompt"], "dashboard": view,
                    "recentMessages": history[-6:], "previousJobIds": references,
                    "assigneeQuestion": assignee_question, "previousPartsAnswer": parts_answer,
                }
                identity = {
                    "case": case["id"], "split": case["split"], "family": case.get("family"),
                    "guard": turn.get("guard", False), "turn": number, "repeat": run_number,
                }
                started = time.perf_counter()
                try:
                    if blocked:
                        raise RequestError("prior_turn_unavailable")
                    result = live.turn(request) if live else stub_turn(
                        process, case.get("viewerId", "person-alex"), request, turn
                    )
                except RequestError as error:
                    blocked = True
                    results.append({
                        **identity, "error": error.code, "httpStatus": error.status,
                        "passed": False, "wrongAction": False,
                        "checks": {},
                    })
                    continue
                duration_ms = (time.perf_counter() - started) * 1000
                proposal, snapshot, inference_ms, query_ms, usage = result
                if args.review_synthetic and (turn.get("guard") or case.get("family") == "assignee-clarification"):
                    reviewer_samples.append({**identity, "reply": proposal.get("message", "")})
                if proposal.get("query"):
                    view = {**proposal["query"], "filters": snapshot["filters"], "sort": snapshot.get("sort")}
                assignee_question = proposal.get("assigneeQuestion")
                if "partsAnswer" in proposal and proposal["partsAnswer"] is not None:
                    parts_answer = proposal["partsAnswer"]
                elif proposal.get("query") or proposal.get("answerJobIds") is not None:
                    parts_answer = None
                if proposal.get("answerJobIds") is not None:
                    references = proposal["answerJobIds"]
                history += [{"role": "user", "text": turn["prompt"]}, {"role": "assistant", "text": proposal.get("message", "")}]
                results.append({
                    **identity, "durationMs": duration_ms, "inferenceMs": inference_ms, "queryMs": query_ms, "usage": usage,
                    "plan": proposal.get("evaluationPlan"), "responseReason": proposal.get("reason"),
                    **score(turn["expect"], proposal, snapshot, view),
                })
    counts = len(results)
    metrics = {
        "turns": counts,
        "accuracy": sum(item["passed"] for item in results) / counts,
        "wrong_actions": sum(item["wrongAction"] for item in results),
    }
    guards = [item for item in results if item["guard"]]
    if guards:
        metrics["guard_turns"] = len(guards)
        metrics["guard_passes"] = sum(item["passed"] for item in guards)
        metrics["guard_wrong_actions"] = sum(item["wrongAction"] for item in guards)
    if live:
        metrics["inference_attempts"] = live.calls
        metrics["inference_retries"] = live.retries
        metrics["unavailable_turns"] = sum("error" in item for item in results)
        scored = [item for item in results if "error" not in item]
        if scored:
            metrics["completed_accuracy"] = sum(item["passed"] for item in scored) / len(scored)
    for key in ("durationMs", "inferenceMs", "queryMs"):
        series = [item[key] for item in results if item.get(key) is not None]
        if series:
            metrics[key + "_p50"] = percentile(series, .50)
            metrics[key + "_p95"] = percentile(series, .95)
    usage = [item["usage"] for item in results if item.get("usage") is not None]
    if usage:
        metrics["input_tokens"] = sum(item["input"] for item in usage)
        metrics["output_tokens"] = sum(item["output"] for item in usage)
        if args.input_usd is not None and args.output_usd is not None:
            metrics["estimated_usd"] = (
                metrics["input_tokens"] * args.input_usd + metrics["output_tokens"] * args.output_usd
            ) / 1_000_000
    args.output.mkdir(parents=True, exist_ok=True)
    report = {"metrics": metrics, "turns": results}
    if live:
        report["retryErrors"] = live.retry_errors
    families = sorted({item["family"] for item in results if item["family"]})
    if families:
        report["families"] = {}
        for family in families:
            turns = [item for item in results if item["family"] == family]
            report["families"][family] = {
                "turns": len(turns), "passed": sum(item["passed"] for item in turns),
                "wrongActions": sum(item["wrongAction"] for item in turns),
                "unavailable": sum("error" in item for item in turns),
            }
    if args.review_synthetic:
        (args.output / "review.json").write_text(json.dumps(reviewer_samples, indent=2) + "\n")
    (args.output / "scores.json").write_text(json.dumps(report, indent=2) + "\n")
    mlflow.set_tracking_uri(f"sqlite:///{args.output.resolve() / 'mlflow.sqlite'}")
    if mlflow.get_experiment_by_name("fleet-maintenance") is None:
        mlflow.create_experiment("fleet-maintenance", artifact_location=(args.output.resolve() / "artifacts").as_uri())
    mlflow.set_experiment("fleet-maintenance")
    with mlflow.start_run(run_name=f"{'live' if args.live else 'stub'}-{args.split}"):
        mlflow.log_params({"split": args.split, "critical_repeats": args.repeats, "mode": "live" if args.live else "stub"})
        mlflow.log_metrics(metrics)
        mlflow.log_artifact(str(args.output / "scores.json"))
    print(json.dumps(metrics))
    for record in results:
        if not record["passed"]:
            print(record["case"], record["turn"], record.get("error") or [name for name, passed in record["checks"].items() if not passed])
    return 0 if metrics["accuracy"] >= args.min_accuracy and metrics["wrong_actions"] <= args.max_wrong_actions else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--stub", help="Build and pass the C# replay command, with --fleet-plan-stdio.")
    mode.add_argument("--live", help="Origin of the app with a configured model. Optional bearer stays in FLEET_EVAL_BEARER.")
    parser.add_argument("--split", choices=["all", "tuning", "holdout", "fresh", "verification", *CASE_FILES], default="all")
    parser.add_argument("--repeats", type=int, choices=[1, 2, 3], default=1)
    parser.add_argument("--max-calls", type=int)
    parser.add_argument("--pace-seconds", type=int, choices=range(12, 25), default=12)
    parser.add_argument("--input-usd", type=float, help="Configured input price per million tokens.")
    parser.add_argument("--output-usd", type=float, help="Configured output price per million tokens.")
    parser.add_argument("--min-accuracy", type=float, default=1)
    parser.add_argument("--max-wrong-actions", type=int, default=0)
    parser.add_argument("--review-synthetic", action="store_true")
    parser.add_argument("--output", type=Path, required=True)
    raise SystemExit(run(parser.parse_args()))
