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
    for marker in expected.get("includes", []):
        checks[f"message:{marker}"] = marker.casefold() in proposal.get("message", "").casefold()

    wrong_action = (
        (actual_edit and (not expected_edit or any(not checks.get(key, True) for key in ("page", "sort", "filters", "count", "firstRows"))))
        or (selected is not None and selected != expected.get("detail"))
    )
    return {"passed": all(checks.values()), "wrongAction": wrong_action, "checks": checks}
