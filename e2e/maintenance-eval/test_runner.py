import subprocess
import unittest
from unittest.mock import patch

from run import LiveEvaluator, RequestError, live_request


class RunnerTests(unittest.TestCase):
    @patch("run.time.sleep")
    @patch("run.live_request")
    def test_retries_transient_failures_and_counts_every_attempt(self, request, sleep):
        query = {"filters": {}}
        request.side_effect = [
            RequestError("provider_rate_limited", 503),
            ({"query": query}, {"input": 10, "output": 5}),
            ({"total": 11}, None),
        ]
        evaluator = LiveEvaluator("http://127.0.0.1", 2)
        proposal, snapshot, _, _, usage = evaluator.turn({"dashboard": query})
        self.assertEqual({"query": query}, proposal)
        self.assertEqual(11, snapshot["total"])
        self.assertEqual(10, usage["input"])
        self.assertEqual(2, evaluator.calls)
        self.assertEqual(1, evaluator.retries)
        sleep.assert_called()
        with self.assertRaisesRegex(RequestError, "eval_call_limit"):
            evaluator.turn({"dashboard": query})
        self.assertEqual(3, request.call_count)

    @patch("run.subprocess.run")
    def test_http_errors_report_codes_without_including_response_body(self, execute):
        execute.return_value = subprocess.CompletedProcess(
            ["curl"], 0, '{"code":"provider_rate_limited","message":"private marker"}\n503|1.1||', ""
        )
        with self.assertRaisesRegex(RequestError, "^provider_rate_limited$") as error:
            live_request("http://127.0.0.1", "POST", "/api/assistant/interpret", {})
        self.assertEqual(503, error.exception.status)

    @patch("run.live_request")
    def test_does_not_retry_invalid_provider_output(self, request):
        request.side_effect = RequestError("invalid_provider_output", 502)
        evaluator = LiveEvaluator("http://127.0.0.1", 3)
        with self.assertRaisesRegex(RequestError, "invalid_provider_output"):
            evaluator.turn({"dashboard": {}})
        request.assert_called_once()
        self.assertEqual(0, evaluator.retries)
