# Azure pilot release

Run `infra/check-templates.sh` with Bicep v0.49.2 and
`python3 infra/test-release.py` for credential-free validation. The release image
uses one non-root Rust container with the React assets. The authored infrastructure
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
2. Create GitHub environments named `pilot-deploy` and `pilot-smoke`. Restrict their
   deployment branch to the exact branch `main`. Record the owner’s immutable
   numeric GitHub account ID. Match the repository component of the GitHub OIDC
   subject exactly, including case and the immutable IDs. This repository uses
   `OWNER@OWNER-ID/REPO@REPO-ID`; the subject adds `repo:` before that value and
   `:environment:pilot-deploy` or `:environment:pilot-smoke` after it.
   Get the IDs from the repository REST response fields `.owner.id` and `.id`.
3. As the bootstrap administrator, deploy the four managed identities and the two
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
   the application ID URI. Create the application-only app role below and
   assign it to the **smoke managed identity object ID**. Assign no Azure resource
   roles to the smoke identity.

   ```json
   [
     {
       "allowedMemberTypes": ["Application"],
       "description": "Run the read-only dashboard release smoke test",
       "displayName": "Dashboard smoke read",
       "id": "03576a86-e76d-4818-8be9-2ae2c0d3e90f",
       "isEnabled": true,
       "value": "Dashboard.Smoke.Read"
     }
   ]
   ```

   Pass the array as `--app-roles @roles.json` to `az ad app create`. Use
   `--sign-in-audience AzureADMyOrg --enable-id-token-issuance true
   --requested-access-token-version 2`. Set `--identifier-uris` after creation.
   Assign the role by posting to Microsoft Graph
   `/v1.0/servicePrincipals/<app-service-principal-object-id>/appRoleAssignedTo`
   with `principalId` equal to the smoke object ID, `resourceId` equal to the app
   service principal object ID, and `appRoleId` equal to the ID above.
   The Rust app separately checks the owner tenant and object ID and the smoke
   tenant, object ID, and role. Keep platform authentication enabled and expose
   the backend only through managed ingress.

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
| `PILOT_STAGE_ON_MERGE` | `true` enables automatic staging after the first live rollback is verified |
| `DECISION_ENDPOINT`, `DECISION_DEPLOYMENT` | Existing selected Decision 1.1 endpoint and deployment |

## Stage, measure, and promote

1. From `main`, dispatch **Deploy Azure pilot** with operation `stage` and the
   reviewed preflight confirmed. The run checks quota, deploys the foundation,
   publishes the release image, verifies all 996 seed documents, and stages the
   image by registry manifest digest. The default URL keeps the previous revision.
   The first run points it at a readiness-only hold revision.
2. Wait for the candidate smoke check. It must negotiate HTTP/2 and receive the 996-trip
   result with literal QUERY. Download the `pilot-stage-<attempt>`
   artifact from that successful run. Use the candidate URL and revision
   from its `release.json`. Add both the default and the candidate hostname
   redirect URIs ending in `/.auth/login/aad/callback` to the Entra app's **Web**
   redirect URI list. Preserve the default URI on later runs.
3. Record the authenticated owner benchmark. Keep the browser state in a private
   temporary directory and delete it after the browser run. The timing JSON is
   the only browser artifact needed by the release workflow.

   ```bash
   state_dir="$(mktemp -d)"
   chmod 700 "$state_dir"
   candidate="$(jq -r .candidateUrl release.json)"
   npm --prefix e2e exec -- playwright codegen --save-storage "$state_dir/owner.json" \
     "$candidate/.auth/login/aad?post_login_redirect_uri=%2F"
   # Sign in as the owner, verify the dashboard loads, then close the codegen browser.
   EVAL_BROWSER_MODE=pilot EVAL_BROWSER_PROVIDER=decision \
     EVAL_BROWSER_URL="$candidate" EVAL_BROWSER_STORAGE_STATE="$state_dir/owner.json" \
     EVAL_PILOT_STAGE_RUN_ID="$(jq -r .runId release.json)" \
     EVAL_PILOT_REVISION="$(jq -r .revision release.json)" \
     EVAL_BROWSER_NETWORK='Describe the owner test network' \
     EVAL_BROWSER_REPORT="$PWD/owner-timing.json" \
     npm --prefix e2e exec -- playwright test --config e2e/model-eval.config.ts
   rm -f "$state_dir/owner.json"
   rmdir "$state_dir"
   ```

4. Verify the report and dispatch `promote` from `main` with the stage run ID
   and timing JSON. The workflow validates the committed samples and recalculates
   warm Send-to-commit p95. Promotion requires at most 4 seconds plus a matching
   candidate revision, image digest and previous traffic state. The smoke
   identity repeats the HTTP/2 check against that same candidate before routing
   changes.

   ```bash
   python3 infra/verify-owner-timing.py release.json owner-timing.json
   gh workflow run deploy-pilot.yml --ref main \
     -f operation=promote -f preflight=true \
     -f "stage_run_id=$(jq -r .runId release.json)" \
     -f "owner_timing=$(jq -c . owner-timing.json)"
   ```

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

## Automatic staging

With `PILOT_STAGE_ON_MERGE=true`, a merge to protected `main` stages a new
immutable revision and runs the same HTTP/2 and route-limit checks. The last
promoted revision still serves the default hostname. Use the resulting stage
artifact, owner browser timing, and manual promotion when ready to change
traffic.

## Adoption report

Sign in with the owner account holding the Cosmos adoption query grant. Set
`COSMOS_ENDPOINT`, `COSMOS_DATABASE=dashboard`, and `PILOT_ID` to the pilot
prefix. The report window is inclusive at the start and exclusive at the end.

```bash
infra/report-adoption.sh 2026-06-01T00:00:00Z 2026-07-01T00:00:00Z
```

The output includes counts by UTC day, source and action type, suggestion
attribution, chat interaction share and active-session chat share.
