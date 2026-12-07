targetScope = 'resourceGroup'

@description('Two to eleven lowercase letters or digits, starting with a letter.')
@minLength(2)
@maxLength(11)
param prefix string
param location string = 'centralus'
param repositorySubject string
param ownerPrincipal string

module identities 'identities.bicep' = {
  name: 'pilot-identities'
  params: {
    prefix: prefix
    location: location
    repositorySubject: repositorySubject
  }
}

var slug = '${prefix}${uniqueString(resourceGroup().id)}'
resource registry 'Microsoft.ContainerRegistry/registries@2025-04-01' = {
  name: slug
  location: location
  sku: { name: 'Basic' }
  properties: {
    adminUserEnabled: false
    anonymousPullEnabled: false
    policies: {
      azureADAuthenticationAsArmPolicy: { status: 'enabled' }
    }
  }
}

resource pullGrant 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: registry
  name: guid(registry.id, '${prefix}-pull', 'AcrPull')
  properties: {
    principalId: identities.outputs.pull.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '7f951dda-4ed3-4680-a7ca-43fe172d538d')
  }
}

resource pushGrant 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: registry
  name: guid(registry.id, '${prefix}-deploy', 'AcrPush')
  properties: {
    principalId: identities.outputs.deploy.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '8311e382-0749-4cb8-b61a-304f252e45ec')
  }
}

module cosmos 'cosmos.bicep' = {
  name: 'pilot-cosmos'
  params: {
    accountName: slug
    location: location
    runtimePrincipal: identities.outputs.runtime.principalId
    deployPrincipal: identities.outputs.deploy.principalId
    ownerPrincipal: ownerPrincipal
  }
}

resource environment 'Microsoft.App/managedEnvironments@2025-07-01' = {
  name: '${prefix}-env'
  location: location
  properties: {
    workloadProfiles: [{ name: 'Consumption', workloadProfileType: 'Consumption' }]
    appLogsConfiguration: { destination: 'azure-monitor' }
    zoneRedundant: false
  }
}

resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: '${prefix}-logs'
  location: location
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 30
    features: { disableLocalAuth: true }
  }
}

resource environmentLogs 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  scope: environment
  name: 'pilot-app-logs'
  properties: {
    workspaceId: logs.id
    logs: [
      { category: 'ContainerAppConsoleLogs', enabled: true }
      { category: 'ContainerAppSystemLogs', enabled: true }
    ]
  }
}

output registryName string = registry.name
output registryServer string = registry.properties.loginServer
output environmentId string = environment.id
output cosmosEndpoint string = cosmos.outputs.endpoint
output cosmosDatabase string = cosmos.outputs.databaseName
output runtimeIdentityId string = identities.outputs.runtime.id
output runtimeClientId string = identities.outputs.runtime.clientId
output pullIdentityId string = identities.outputs.pull.id
output benchmarkClientId string = identities.outputs.benchmark.clientId
output benchmarkObjectId string = identities.outputs.benchmark.principalId
