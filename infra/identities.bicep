targetScope = 'resourceGroup'

@description('Short pilot prefix used in Azure resource names.')
param prefix string
param location string = resourceGroup().location
@description('GitHub repository component of the exact OIDC subject, including immutable IDs where enabled.')
param repositorySubject string

var identities = [
  'runtime'
  'pull'
  'deploy'
  'smoke'
  'benchmark'
]

resource identity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = [for purpose in identities: {
  name: '${prefix}-${purpose}'
  location: location
}]

resource deployFederation 'Microsoft.ManagedIdentity/userAssignedIdentities/federatedIdentityCredentials@2023-01-31' = {
  parent: identity[2]
  name: 'github-pilot-deploy'
  properties: {
    audiences: ['api://AzureADTokenExchange']
    issuer: 'https://token.actions.githubusercontent.com'
    subject: 'repo:${repositorySubject}:environment:pilot-deploy'
  }
}

resource smokeFederation 'Microsoft.ManagedIdentity/userAssignedIdentities/federatedIdentityCredentials@2023-01-31' = {
  parent: identity[3]
  name: 'github-pilot-smoke'
  properties: {
    audiences: ['api://AzureADTokenExchange']
    issuer: 'https://token.actions.githubusercontent.com'
    subject: 'repo:${repositorySubject}:environment:pilot-smoke'
  }
}

resource benchmarkFederation 'Microsoft.ManagedIdentity/userAssignedIdentities/federatedIdentityCredentials@2023-01-31' = {
  parent: identity[4]
  name: 'github-pilot-benchmark'
  properties: {
    audiences: ['api://AzureADTokenExchange']
    issuer: 'https://token.actions.githubusercontent.com'
    subject: 'repo:${repositorySubject}:environment:pilot-benchmark'
  }
}

output runtime resourceOutputType = {
  id: identity[0].id
  principalId: identity[0].properties.principalId
  clientId: identity[0].properties.clientId
}
output pull resourceOutputType = {
  id: identity[1].id
  principalId: identity[1].properties.principalId
  clientId: identity[1].properties.clientId
}
output deploy resourceOutputType = {
  id: identity[2].id
  principalId: identity[2].properties.principalId
  clientId: identity[2].properties.clientId
}
output smoke resourceOutputType = {
  id: identity[3].id
  principalId: identity[3].properties.principalId
  clientId: identity[3].properties.clientId
}
output benchmark resourceOutputType = {
  id: identity[4].id
  principalId: identity[4].properties.principalId
  clientId: identity[4].properties.clientId
}

type resourceOutputType = {
  id: string
  principalId: string
  clientId: string
}
