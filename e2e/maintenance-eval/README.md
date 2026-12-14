# Fleet maintenance evaluation

The evaluation package runs outside the app. Use `uv sync --locked` with Python 3.12 or 3.13.

Use one JSON object per synthetic conversation in the case file. Each object has an ID, a split
(`tuning` or `holdout`), a fixture viewer and initial view, and ordered turns. Each turn records
a synthetic prompt, the expected typed result, the expected applied filters and ordering, and
whether the case is critical. Use independent fixture expectations for scores.

The runner will use the app's HTTP endpoint and local MLflow tracking. Always use synthetic
inputs. Do not import live chat logs or route production telemetry to MLflow.
