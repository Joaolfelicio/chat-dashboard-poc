# Feature specification — C# Azure release candidate

Build an immutable C# release image with the existing React bundle and stage
it on the pilot Container App. Keep the current revision on the default hostname
while the candidate runs through the hosted release checks.

- Use pinned .NET 10 build and runtime images and run the API as non-root.
  Required CI builds the image and checks its assets, dashboard, and hold mode.
- GitHub Actions selects the C# runtime for an owner-dispatched stage and
  records that runtime alongside the immutable digest. Protected-main pushes
  keep the prior automatic stage behavior until the pilot cutover.
- Use the existing Azure deployment identity and the Container App's existing
  runtime identity. Apply the same HTTP/2 data and access smoke tests and hosted
  browser benchmark to the labeled candidate. Preserve the reports and the candidate's runtime selection in the workflow artifacts.
- A successful stage leaves the current main hostname mapped to the previous
  revision. Traffic promotion is a distinct operation using the existing
  release gates and rollback procedure.

Use the [Azure runbook](../../infra/README.md#select-a-release-runtime) workflow and
the runtime setting below to stage the candidate.
