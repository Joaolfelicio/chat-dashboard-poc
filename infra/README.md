# Azure pilot release

Run `infra/check-templates.sh` with Bicep v0.49.2 and
`python3 infra/test-release.py` for credential-free validation. The release image
uses one non-root C# container with the React assets. The authored infrastructure
is exercised against Azure in T054. This runbook provisions resources when executed.

## One-time bootstrap

Confirm the subscription, billing currency, free Cosmos account slot, Foundry
access and 25 RPM quota, and the US$10 cost gate before provisioning. Verify
month-to-date Actual cost for the combined eval and pilot. See the
[pilot cost review](../specs/001-chat-dashboard/evidence/pilot-cost.md).

1. Select the approved subscription. Register `Microsoft.App`,
   `Microsoft.DocumentDB`, `Microsoft.ContainerRegistry`, `Microsoft.ManagedIdentity`,
   `Microsoft.Insights` and `Microsoft.OperationalInsights`. Recheck Central US quota
   after registration and request an increase if the subscription lacks an environment slot.
   Create one dedicated pilot resource group.
2. Create GitHub environments named `pilot-deploy`, `pilot-smoke`, and
   `pilot-benchmark`. Restrict each deployment branch to the exact branch `main`. Record the owner’s immutable
   numeric GitHub account ID. Match the repository component of the GitHub OIDC
   subject exactly, including case and the immutable IDs. This repository uses
   `OWNER@OWNER-ID/REPO@REPO-ID`; the subject adds `repo:` before that value and
   `:environment:pilot-deploy`, `:environment:pilot-smoke`, or
   `:environment:pilot-benchmark` after it.
   Get the IDs from the repository REST response fields `.owner.id` and `.id`.
3. As the bootstrap administrator, deploy the five managed identities and the three
   GitHub federation credentials into the dedicated group.

   ```bash
   az deployment group create --resource-group "$PILOT_RESOURCE_GROUP" \
     --template-file infra/identities.bicep --parameters \
     "prefix=$PILOT_PREFIX" "location=$PILOT_LOCATION" \
     "repositorySubject=$PILOT_REPOSITORY_SUBJECT" \
     --query properties.outputs
   ```

4. Grant the deploy object ID **Contributor** on the dedicated pilot resource group.
   Grant **Role Based Access Control Administrator** on that same group with an
   Azure RBAC condition allowing only two assignments. Match both role definition ID
   and principal object ID for each pair. Deny role assignment deletion by this
   identity. The CLI accepts this policy in `--condition` with
   `--condition-version 2.0`.

   ```bash
   condition="(
     (!(ActionMatches{'Microsoft.Authorization/roleAssignments/write'}))
     OR (
       (@Request[Microsoft.Authorization/roleAssignments:RoleDefinitionId] GuidEquals 7f951dda-4ed3-4680-a7ca-43fe172d538d
        AND @Request[Microsoft.Authorization/roleAssignments:PrincipalId] GuidEquals $PULL_OBJECT_ID)
       OR
       (@Request[Microsoft.Authorization/roleAssignments:RoleDefinitionId] GuidEquals 8311e382-0749-4cb8-b61a-304f252e45ec
        AND @Request[Microsoft.Authorization/roleAssignments:PrincipalId] GuidEquals $DEPLOY_OBJECT_ID)
     )
   ) AND (!(ActionMatches{'Microsoft.Authorization/roleAssignments/delete'}))"
   az role assignment create --assignee-object-id "$DEPLOY_OBJECT_ID" \
     --assignee-principal-type ServicePrincipal --scope "$PILOT_RESOURCE_GROUP_ID" \
     --role 'Role Based Access Control Administrator' \
     --condition "$condition" --condition-version 2.0
   ```

   For the subscription-scope quota preflight, give the deploy identity a custom
   read-only role containing `Microsoft.App/locations/usages/read` at the
   pilot subscription. Verify the operation name against the registered
   `Microsoft.App` provider. The main template creates the container-specific
   Cosmos grants for the deploy and runtime identities and the owner.

5. Reuse the reviewed Decision 1.1 deployment on its key-disabled Foundry
   account. Define a custom role containing only the DataAction
   `Microsoft.CognitiveServices/accounts/AIServices/providers/action`, with
   no management actions. Assign it to the runtime object ID at that account
   using `infra/foundry-access.bicep` in the Foundry resource group. Pass
   the account name, runtime principal ID, and full role definition resource ID
   as `accountName`, `runtimePrincipal`, and `decisionRoleId`. For separate
   subscriptions, the accounts must share the Microsoft Entra tenant and the
   role definition must be valid in the Foundry account’s subscription.
6. Create one single-tenant Entra app registration and its service principal for
   Container Apps authentication. Enable ID token issuance for browser sign-in,
   set requested access token version to 2, and use `api://<app-client-id>` as
   the application ID URI. Create the application-only roles below. Assign each one to its corresponding
   managed identity object ID. Smoke and benchmark identities have no Azure
   resource roles.

   ```json
   [
     {
       "allowedMemberTypes": ["Application"],
       "description": "Run the read-only dashboard release smoke test",
       "displayName": "Dashboard smoke read",
       "id": "03576a86-e76d-4818-8be9-2ae2c0d3e90f",
       "isEnabled": true,
       "value": "Dashboard.Smoke.Read"
     },
     {
       "allowedMemberTypes": ["Application"],
       "description": "Measure the staged dashboard browser workflows",
       "displayName": "Dashboard benchmark run",
       "id": "98e0fb59-ecfd-47e5-9706-4a2cf6dd0413",
       "isEnabled": true,
       "value": "Dashboard.Benchmark.Run"
     }
   ]
   ```

   Pass the array as `--app-roles @roles.json` to `az ad app create`. Use
   `--sign-in-audience AzureADMyOrg --enable-id-token-issuance true
   --requested-access-token-version 2`. Set `--identifier-uris` after creation.
   Assign the role by posting to Microsoft Graph
   `/v1.0/servicePrincipals/<app-service-principal-object-id>/appRoleAssignedTo`
   with `principalId` equal to the corresponding managed identity object ID,
   `resourceId` equal to the app service principal object ID, and `appRoleId`
   equal to the matching role ID above. Preserve existing roles and redirect
   URIs if updating an existing registration. The API checks each identity
   by tenant and object ID and requires the application role for CI identities.
   Keep platform authentication enabled and expose the backend through managed
   ingress. The bootstrap administrator makes this one-time Entra directory
   grant. The pipeline manages the benchmark identity and federation through
   Bicep and reads both IDs from the deployment outputs.

[GitHub OIDC subjects](https://docs.github.com/en/actions/reference/security/oidc#example-subject-claims) ·
[Azure RBAC delegation conditions](https://learn.microsoft.com/azure/role-based-access-control/delegate-role-assignments-examples) ·
[Container Apps Entra authentication](https://learn.microsoft.com/azure/container-apps/authentication-entra)

## GitHub variables

Set these repository variables. Identity client IDs sign in to Entra and object
IDs identify principals in access rules.

| Variable | Value |
| --- | --- |
| `PILOT_SUBSCRIPTION_ID`, `PILOT_TENANT_ID` | Approved subscription and Entra tenant |
| `PILOT_RESOURCE_GROUP`, `PILOT_PREFIX`, `PILOT_LOCATION` | Dedicated group, short lowercase pilot prefix, and region, usually `centralus` |
| `PILOT_DEPLOY_CLIENT_ID`, `PILOT_SMOKE_CLIENT_ID`, `PILOT_SMOKE_OBJECT_ID` | Managed identity outputs from bootstrap |
| `PILOT_AUTH_CLIENT_ID`, `PILOT_OWNER_OBJECT_ID`, `PILOT_OWNER_GITHUB_ID` | Entra web app client ID, owner Entra object ID, and owner numeric GitHub user ID |
| `PILOT_MONTHLY_USD`, `PILOT_REPOSITORY_SUBJECT` | Reviewed monthly cost and exact repository component of the OIDC subject |
| `PILOT_STAGE_ON_MERGE` | `true` enables deployment on merge to protected `main` |
| `DECISION_ENDPOINT`, `DECISION_DEPLOYMENT` | Existing selected Decision 1.1 endpoint and deployment |

## Stage, measure, and promote

1. From `main`, dispatch **Deploy Azure pilot** with operation `stage` and the
   reviewed preflight confirmed. The run checks quota, deploys the foundation,
   publishes the release image, verifies all 996 seed documents, and stages the
   image by registry manifest digest. The default URL keeps the previous revision.
   The first run points it at a readiness-only hold revision.
2. Wait for the read-only smoke check and the hosted Chromium benchmark in
   the same run. The smoke job verifies literal HTTP/2 QUERY and known results.
   The benchmark job uses a short-lived federated Azure token for the labelled
   candidate hostname. It exercises filters, sorting and pagination, chart
   mode, and trip details. It verifies that adoption reads and writes are
   forbidden and publishes only `browser-timing.json`. The job runs entirely
   on GitHub-hosted infrastructure.
3. Dispatch `promote` from `main` with the successful stage run ID. Promotion
   retrieves the manifest and timing artifact from the same successful run
   and attempt, recalculates warm Send-to-commit p95, and requires at most
   4 seconds. The smoke identity repeats the HTTP/2 check against the same
   candidate before routing changes. The release also checks the digest,
   label, and previous traffic state.

   ```bash
   gh workflow run deploy-pilot.yml --ref main \
     -f operation=promote -f preflight=true -f "stage_run_id=$STAGE_RUN_ID"
   ```

For owner sign-in to a one-off Decision candidate, add that
candidate hostname's `/.auth/login/aad/callback` URI to the Entra app's Web
redirect list and preserve the default hostname callback. CI uses bearer
authentication and requires no candidate callback or owner browser state.
Use the stable Luna staging URL for interactive structured-assistant testing.

The post-promotion smoke check repeats the authenticated probes at the default
URL. On failure the deploy identity restores the previous recorded revision.
For the owner-only live rollback exercise, pass `-f exercise_rollback=true` with
the promotion inputs. The workflow records a deliberate failure after the
public smoke check passes and verifies that previous traffic is restored.
The rollback checks that the current primary still belongs to this run. If the
entire workflow is cancelled before the rollback job starts, an authorized
operator can download the promotion artifact and run
`infra/release.sh rollback release.json` with the same pilot resource group and
prefix. This restores the hold revision on a failed first release and leaves
Cosmos data in place. Record the live promotion and rollback evidence in T054.

## Deploy the owner-only PoC

With `PILOT_STAGE_ON_MERGE=true`, a merge to protected `main` builds the
C# image, verifies the fixture, and routes the existing PoC hostname to
the new Luna revision. The pipeline checks HTTP/2 and the smoke identity's
read-only access on that hostname. If the post-deploy smoke check fails,
the rollback job restores the previous revision. The Entra app uses the
default hostname's existing callback. No per-deployment callback is needed.

To redeploy the current protected revision explicitly, use the owner
dispatch with the existing cost preflight.

```sh
gh workflow run deploy-pilot.yml --ref main -f operation=deploy -f preflight=true
```

The explicit `stage` operation remains available for comparison benchmarks. It
uses the prior staging behavior and can publish a verified Luna revision to
the stable owner staging URL.

## Select a release runtime

The **Deploy Azure pilot** workflow defaults to the C# image. An owner can
select `rust` for an explicit fallback candidate. The stage manifest records
the runtime, candidate URL, image digest, and previous primary revision.

```bash
gh workflow run deploy-pilot.yml --ref main -f operation=stage -f stage_runtime=dotnet -f preflight=true
```

The required CI build checks the image in local and hold modes. The staged
revision runs with the existing Azure identities and data and model grants.
The release workflow checks literal HTTP/2 `QUERY`, numbered Cosmos pages,
and the smoke account limits. It then benchmarks the dashboard in Chromium
against the candidate hostname. The normal promotion procedure consumes
that run's evidence once the candidate is ready for traffic.

## Adoption report

Sign in with the owner account holding the Cosmos adoption query grant. Set
`COSMOS_ENDPOINT`, `COSMOS_DATABASE=dashboard`, and `PILOT_ID` to the pilot
prefix. The report window is inclusive at the start and exclusive at the end.

```bash
infra/report-adoption.sh 2026-06-01T00:00:00Z 2026-07-01T00:00:00Z
```

The output includes counts by UTC day, source and action type, suggestion
attribution, chat interaction share and active-session chat share.

### Stage the structured assistant

Use the existing Foundry Responses deployment and the Container App
runtime managed identity. The runtime needs the inference grant on the
PoC Foundry account. The deployment workflow uses its existing Azure
permissions to provision the immutable candidate and run Chromium on a
GitHub runner. The Luna candidate uses a model request cap per replica
and the same app access checks as the Decision stage.

```sh
gh workflow run deploy-pilot.yml --ref main -f operation=stage -f stage_runtime=dotnet -f stage_provider=structured -f preflight=true
```

The benchmark verifies the structured-model response header, the four
shared browser scenarios, and an additional ranking, ranked trip open,
comparison and scoped lookup. Structured timing evidence is accepted
only for staging. A structured revision cannot be promoted by the
existing Decision release workflow. The default hostname retains the
prior primary revision.

Register `https://<app>---luna-stage.<environment-domain>/.auth/login/aad/callback`
once as a Web redirect URI on the existing single-tenant Entra app. Keep
the default hostname callback. After smoke and Chromium pass, the pipeline
moves the zero-weight `luna-stage` label to the verified Luna revision and
prints the stable owner URL in the run summary. Decision staging retains
that label. Each benchmark uses its own revision's label before the
owner URL moves. The deploy identity needs no Entra app-registration
permissions for subsequent revisions.

[Container Apps revision labels](https://learn.microsoft.com/en-us/azure/container-apps/revisions#labels) · [Foundry keyless authentication](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/configure-entra-id)
