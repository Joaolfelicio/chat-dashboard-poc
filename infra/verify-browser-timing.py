"""Check the CI browser benchmark against the immutable candidate."""
import json
import math
import sys
from pathlib import Path

CASES = ("filter", "sort-page", "chart", "trip")
MEASUREMENTS = ("sendToCommitMs", "modelMs", "dataFetchMs", "renderingMs")


def verify(release, report):
    def require(condition, message):
        if not condition:
            raise ValueError(message)

    def duration(value):
        return type(value) in (int, float) and math.isfinite(value) and value >= 0

    require(report["provider"] == "decision", "Use the hosted Decision provider")
    require(report["targetUrl"] == release["candidateUrl"], "Timing URL differs from the staged revision")
    require(report["pilotRelease"] == {
        "stageRunId": release["runId"],
        "stageRunAttempt": release["attempt"],
        "revision": release["revision"],
    }, "Timing evidence belongs to a different release")
    require(report["timingGate"] is True and report["network"] and report["browser"],
            "Complete the CI browser benchmark with network context")
    require(report["requestGapMs"] >= 5000, "Use the paced hosted benchmark")

    for entries, expected in [
        ([report["cold"]], CASES[:1]),
        (report["warmups"], CASES[:2]),
        (report["warm"], CASES * 5),
    ]:
        require([sample["caseId"] for sample in entries] == list(expected),
                "Provide one cold, two warm-up, and twenty ordered warm samples")
        for sample in entries:
            require("failure" not in sample and all(duration(sample["timings"][key]) for key in MEASUREMENTS),
                    "Each sample must commit and record all timing measurements")

    warm = sorted(sample["timings"]["sendToCommitMs"] for sample in report["warm"])
    p95 = warm[math.ceil(len(warm) * 0.95) - 1]
    require(0 < p95 <= 4000, "Warm browser Send-to-commit p95 must be at most 4 seconds")
    require(report["summary"]["sendToCommitMs"]["p95"] == p95, "Reported p95 does not match measured samples")
    return p95


if __name__ == "__main__":
    try:
        release, report = (json.loads(Path(path).read_text()) for path in sys.argv[1:])
        p95 = verify(release, report)
    except (ValueError, KeyError, TypeError, OSError) as exc:
        sys.exit(f"Browser timing evidence rejected: {exc}")
    print(f"CI browser benchmark verified: warm p95 {p95:.1f} ms")
