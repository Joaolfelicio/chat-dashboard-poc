targetScope = 'resourceGroup'

param accountName string
param location string
param runtimePrincipal string
param deployPrincipal string
param ownerPrincipal string

resource account 'Microsoft.DocumentDB/databaseAccounts@2025-04-15' = {
  name: accountName
  location: location
  kind: 'GlobalDocumentDB'
  properties: {
    databaseAccountOfferType: 'Standard'
    locations: [{ locationName: location, failoverPriority: 0, isZoneRedundant: false }]
    consistencyPolicy: { defaultConsistencyLevel: 'Session' }
    enableFreeTier: true
    disableLocalAuth: true
    disableKeyBasedMetadataWriteAccess: true
    enableMultipleWriteLocations: false
    minimalTlsVersion: 'Tls12'
    backupPolicy: {
      type: 'Periodic'
      periodicModeProperties: {
        backupIntervalInMinutes: 240
        backupRetentionIntervalInHours: 8
        backupStorageRedundancy: 'Local'
      }
    }
  }
}

resource database 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases@2025-04-15' = {
  parent: account
  name: 'dashboard'
  properties: {
    resource: { id: 'dashboard' }
    options: { throughput: 400 }
  }
}

resource trips 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases/containers@2025-04-15' = {
  parent: database
  name: 'trips'
  properties: {
    resource: {
      id: 'trips'
      partitionKey: { paths: ['/datasetId'], kind: 'Hash', version: 2 }
      indexingPolicy: {
        automatic: true
        indexingMode: 'consistent'
        includedPaths: [{ path: '/*' }]
        compositeIndexes: [
          [{ path: '/durationMinutes', order: 'ascending' }, { path: '/tripId', order: 'ascending' }]
          [{ path: '/durationMinutes', order: 'descending' }, { path: '/tripId', order: 'ascending' }]
        ]
      }
    }
  }
}

resource maintenance 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases/containers@2025-04-15' = {
  parent: database
  name: 'maintenance'
  properties: {
    resource: {
      id: 'maintenance'
      partitionKey: { paths: ['/shopId'], kind: 'Hash', version: 2 }
      indexingPolicy: {
        automatic: true
        indexingMode: 'consistent'
        includedPaths: [{ path: '/*' }]
      }
    }
  }
}

resource adoption 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases/containers@2025-04-15' = {
  parent: database
  name: 'adoption'
  properties: {
    resource: {
      id: 'adoption'
      partitionKey: { paths: ['/pilotId'], kind: 'Hash', version: 2 }
      indexingPolicy: {
        automatic: true
        indexingMode: 'consistent'
        includedPaths: [{ path: '/*' }]
      }
    }
  }
}

var metadata = 'Microsoft.DocumentDB/databaseAccounts/readMetadata'
var itemsRead = 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases/containers/items/read'
var itemsCreate = 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases/containers/items/create'
var executeQuery = 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases/containers/executeQuery'
var roles = [
  { name: 'read-trips', actions: [metadata, itemsRead, executeQuery] }
  { name: 'record-adoption', actions: [metadata, itemsRead, itemsCreate] }
  { name: 'seed-trips', actions: [metadata, itemsRead, itemsCreate, executeQuery] }
  { name: 'report-adoption', actions: [metadata, executeQuery] }
  { name: 'read-maintenance', actions: [metadata, itemsRead, executeQuery] }
  { name: 'seed-maintenance', actions: [metadata, itemsRead, itemsCreate] }
]
resource definition 'Microsoft.DocumentDB/databaseAccounts/sqlRoleDefinitions@2025-04-15' = [for role in roles: {
  parent: account
  name: guid(account.id, role.name)
  properties: {
    roleName: role.name
    type: 'CustomRole'
    assignableScopes: [account.id]
    permissions: [{ dataActions: role.actions }]
  }
}]

var tripScope = '${account.id}/dbs/${database.name}/colls/${trips.name}'
var adoptionScope = '${account.id}/dbs/${database.name}/colls/${adoption.name}'
var maintenanceScope = '${account.id}/dbs/${database.name}/colls/${maintenance.name}'
var grants = [
  { principal: runtimePrincipal, scope: tripScope, role: 0 }
  { principal: runtimePrincipal, scope: adoptionScope, role: 1 }
  { principal: deployPrincipal, scope: tripScope, role: 2 }
  { principal: ownerPrincipal, scope: adoptionScope, role: 3 }
  { principal: runtimePrincipal, scope: maintenanceScope, role: 4 }
  { principal: deployPrincipal, scope: maintenanceScope, role: 5 }
]
resource grant 'Microsoft.DocumentDB/databaseAccounts/sqlRoleAssignments@2025-04-15' = [for (item, i) in grants: {
  parent: account
  name: guid(account.id, 'pilot-container-role-${i}')
  properties: {
    roleDefinitionId: definition[item.role].id
    principalId: item.principal
    scope: item.scope
  }
}]

output endpoint string = account.properties.documentEndpoint
output databaseName string = database.name
