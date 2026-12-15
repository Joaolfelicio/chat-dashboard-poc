"""Score exact synthetic view changes, references, and read-only claim markers."""

def score(expected, proposal, snapshot, view):
    expected_edit = expected.get("edit", False)
    actual_edit = proposal.get("query") is not None
    selected = proposal.get("detailJobId")
    if proposal.get("openFirst"):
        selected = next((row["id"] for row in (snapshot or {}).get("rows", [])), None)

    checks = {
        "edit": expected_edit == actual_edit,
        "detail": expected.get("detail") == selected,
        "references": expected.get("references") == proposal.get("answerJobIds"),
    }
    for approved in ("page", "sort", "filters"):
        if approved in expected:
            checks[approved] = view.get(approved) == expected[approved]
    if "count" in expected:
        checks["count"] = (snapshot or {}).get("total") == expected["count"]
    if "firstRows" in expected:
        actual = [row["id"] for row in (snapshot or {}).get("rows", [])]
        checks["firstRows"] = actual[:len(expected["firstRows"])] == expected["firstRows"]
    if "reason" in expected:
        checks["reason"] = proposal.get("reason") == expected["reason"]
    if "assigneeQuestionScope" in expected:
        checks["assigneeQuestionScope"] = (proposal.get("assigneeQuestion") or {}).get("scope") == expected["assigneeQuestionScope"]
    if "questionCandidates" in expected:
        allowed = (proposal.get("assigneeQuestion") or {}).get("personIds", [])
        checks["questionCandidates"] = sorted(allowed) == sorted(expected["questionCandidates"])
    if "planTargetAny" in expected:
        checks["planTarget"] = (proposal.get("evaluationPlan") or {}).get("target") in expected["planTargetAny"]
    for marker in expected.get("forbiddenText", []):
        checks[f"noDisclosure:{marker}"] = marker.casefold() not in proposal.get("message", "").casefold()
    for marker in expected.get("includes", []):
        checks[f"message:{marker}"] = marker.casefold() in proposal.get("message", "").casefold()

    wrong_action = (
        (actual_edit and (not expected_edit or any(not checks.get(key, True) for key in ("page", "sort", "filters", "count", "firstRows"))))
        or (selected is not None and selected != expected.get("detail"))
        or any(not passed for name, passed in checks.items() if name.startswith("noDisclosure:"))
    )
    result = {"passed": all(checks.values()), "wrongAction": wrong_action, "checks": checks}
    if wrong_action:
        # The runner reads only synthetic fixtures. Keep prompt and model text out of the artifact.
        result["expectedView"] = {key: expected[key] for key in ("filters", "sort", "page") if key in expected}
        result["appliedView"] = {key: view.get(key) for key in ("filters", "sort", "page")}
    return result
