targetScope = 'resourceGroup'

param name string
param location string
param environmentId string
param registryServer string
param runtimeIdentityId string
param runtimeClientId string
param pullIdentityId string
param tenantId string
param ownerObjectId string
param smokeObjectId string
param benchmarkObjectId string
param benchmarkHost string
param authClientId string
param cosmosEndpoint string
param cosmosDatabase string
param pilotId string
param foundryEndpoint string
param foundryDeployment string
@allowed(['decision', 'structured'])
param assistantProvider string = 'decision'
@allowed([40, 200])
param structuredRequestCap int = 40
@description('The registry repository with an immutable sha256 manifest digest.')
param image string
param revisionSuffix string
@allowed(['hold', 'pilot'])
param mode string
@description('The exact revision that keeps receiving the default hostname traffic.')
param primaryRevision string
@description('The last verified Luna revision at the stable owner staging URL.')
param lunaStageRevision string = ''

resource app 'Microsoft.App/containerApps@2025-07-01' = {
  name: name
  location: location
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${runtimeIdentityId}': {}
      '${pullIdentityId}': {}
    }
  }
  properties: {
    environmentId: environmentId
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Multiple'
      maxInactiveRevisions: 5
      identitySettings: [
        { identity: runtimeIdentityId, lifecycle: 'Main' }
        { identity: pullIdentityId, lifecycle: 'None' }
      ]
      ingress: {
        external: true
        targetPort: 8080
        transport: 'auto'
        allowInsecure: false
        traffic: mode == 'hold' ? [
          { latestRevision: true, weight: 100 }
        ] : concat([
          { revisionName: primaryRevision, weight: 100 }
        ], empty(lunaStageRevision) ? [] : [
          { revisionName: lunaStageRevision, weight: 0, label: 'luna-stage' }
        ])
      }
      registries: [{ server: registryServer, identity: pullIdentityId }]
    }
    template: {
      revisionSuffix: revisionSuffix
      scale: { minReplicas: 0, maxReplicas: 1 }
      containers: [{
        name: 'dashboard'
        image: image
        resources: { cpu: json('0.25'), memory: '0.5Gi' }
        env: [
          { name: 'APP_MODE', value: mode }
          { name: 'AZURE_CLIENT_ID', value: runtimeClientId }
          { name: 'PILOT_TENANT_ID', value: tenantId }
          { name: 'PILOT_OWNER_OBJECT_ID', value: ownerObjectId }
          { name: 'PILOT_SMOKE_OBJECT_ID', value: smokeObjectId }
          { name: 'PILOT_BENCHMARK_OBJECT_ID', value: benchmarkObjectId }
          { name: 'PILOT_BENCHMARK_HOST', value: benchmarkHost }
          { name: 'PILOT_ID', value: pilotId }
          { name: 'COSMOS_ENDPOINT', value: cosmosEndpoint }
          { name: 'COSMOS_DATABASE', value: cosmosDatabase }
          { name: 'FOUNDRY_ENDPOINT', value: foundryEndpoint }
          { name: 'FOUNDRY_DEPLOYMENT', value: foundryDeployment }
          { name: 'PILOT_ASSISTANT_PROVIDER', value: assistantProvider }
          { name: 'FOUNDRY_MAX_REQUESTS', value: assistantProvider == 'structured' ? string(structuredRequestCap) : '' }
        ]
        probes: [
          {
            type: 'Readiness'
            httpGet: { path: '/healthz', port: 8080, scheme: 'HTTP' }
            initialDelaySeconds: 2
            periodSeconds: 5
            timeoutSeconds: 3
            failureThreshold: 12
          }
          {
            type: 'Liveness'
            tcpSocket: { port: 8080 }
            periodSeconds: 15
          }
        ]
      }]
    }
  }
}

resource auth 'Microsoft.App/containerApps/authConfigs@2025-07-01' = {
  parent: app
  name: 'current'
  properties: {
    platform: { enabled: true }
    globalValidation: {
      unauthenticatedClientAction: 'RedirectToLoginPage'
      redirectToProvider: 'azureactivedirectory'
      excludedPaths: ['/healthz']
    }
    httpSettings: {
      requireHttps: true
    }
    identityProviders: {
      azureActiveDirectory: {
        enabled: true
        registration: {
          clientId: authClientId
          openIdIssuer: '${environment().authentication.loginEndpoint}${tenantId}/v2.0'
        }
        validation: {
          allowedAudiences: ['api://${authClientId}']
        }
      }
    }
    login: { tokenStore: { enabled: false } }
  }
}

output hostname string = app.properties.configuration.ingress.fqdn
output revision string = '${app.name}--${revisionSuffix}'
