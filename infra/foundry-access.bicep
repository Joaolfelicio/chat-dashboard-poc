targetScope = 'resourceGroup'

@description('Existing, key-disabled Foundry resource with the approved Decision deployment.')
param accountName string
param runtimePrincipal string
@description('Subscription-scoped custom role with only the Decision inference DataAction.')
param decisionRoleId string

resource foundry 'Microsoft.CognitiveServices/accounts@2025-06-01' existing = {
  name: accountName
}

resource infer 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: foundry
  name: guid(foundry.id, runtimePrincipal, decisionRoleId)
  properties: {
    principalId: runtimePrincipal
    principalType: 'ServicePrincipal'
    roleDefinitionId: decisionRoleId
  }
}
