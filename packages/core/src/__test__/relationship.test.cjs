const { test } = require('node:test')
const assert = require('node:assert/strict')
const {
  createTenantRef,
  isTenantRef,
  authorizeRelationshipLookup,
  RelationshipAccessError,
  referenceKey
} = require('../dist/relationship.js')

const same = { ref: 'Customer', localField: 'customerId' }
const cross = {
  ref: 'Customer',
  localField: 'customerId',
  scope: 'cross-tenant'
}

test('plain ObjectId-like refs remain local to the active tenant', async () => {
  const id = { toHexString: () => 'a'.repeat(24) }
  assert.deepEqual(await authorizeRelationshipLookup(id, same, 'tenant1'), {
    targetTenantId: 'tenant1',
    documentId: id
  })
})
test('tenant-qualified references are serializable plain records', () => {
  const r = createTenantRef('tenant2', '507f1f77bcf86cd799439011')
  assert.deepEqual(JSON.parse(JSON.stringify(r)), r)
  assert.equal(isTenantRef(r), true)
})
test('same-tenant qualified references work without cross-tenant privileges', async () => {
  const r = createTenantRef('tenant1', 'a')
  assert.deepEqual(await authorizeRelationshipLookup(r, same, 'tenant1'), {
    targetTenantId: 'tenant1',
    documentId: 'a'
  })
})
test('undeclared cross-tenant relationship fails closed', async () => {
  await assert.rejects(
    authorizeRelationshipLookup(
      createTenantRef('tenant2', 'x'),
      same,
      'tenant1'
    ),
    e => e.code === 'AMBITEN_RELATIONSHIP_ACCESS'
  )
})
test('cross-tenant relationship requires trusted authorizer', async () => {
  await assert.rejects(
    authorizeRelationshipLookup(
      createTenantRef('tenant2', 'x'),
      cross,
      'tenant1'
    )
  )
})
test('deny result prevents lookup', async () => {
  await assert.rejects(
    authorizeRelationshipLookup(
      createTenantRef('tenant2', 'x'),
      cross,
      'tenant1',
      async () => false
    )
  )
})
test('only true explicitly grants access and passes resource scope', async () => {
  let request
  const r = await authorizeRelationshipLookup(
    createTenantRef('tenant2', 'abc'),
    cross,
    'tenant1',
    async req => {
      request = req
      return true
    }
  )
  assert.deepEqual(r, { targetTenantId: 'tenant2', documentId: 'abc' })
  assert.deepEqual(request, {
    operation: 'read',
    sourceTenantId: 'tenant1',
    targetTenantId: 'tenant2',
    documentId: 'abc',
    ref: 'Customer',
    localField: 'customerId'
  })
})
test('cross-tenant relationship rejects raw ObjectId without tenant ID', async () => {
  await assert.rejects(
    authorizeRelationshipLookup('id', cross, 'tenant1', async () => true)
  )
})
test('missing trusted context rejects tenant reference', async () => {
  await assert.rejects(
    authorizeRelationshipLookup(
      createTenantRef('tenant2', 'id'),
      cross,
      undefined,
      () => true
    )
  )
})
test('invalid query operator reference rejected', async () => {
  assert.throws(
    () => createTenantRef('tenant2', { $ne: null }),
    RelationshipAccessError
  )
  await assert.rejects(
    authorizeRelationshipLookup(
      { tenantId: 'tenant2', documentId: { $ne: null } },
      cross,
      'tenant1',
      async () => true
    )
  )
  await assert.rejects(
    authorizeRelationshipLookup({ $ne: null }, same, 'tenant1')
  )
})
test('partial references cannot downgrade to unconstrained ObjectIds', async () => {
  await assert.rejects(
    authorizeRelationshipLookup({ tenantId: 'tenant2' }, same, 'tenant1')
  )
  await assert.rejects(
    authorizeRelationshipLookup({ documentId: 'id' }, same, 'tenant1')
  )
})
test('identity comparison normalized for ObjectId and strings', () => {
  assert.equal(
    referenceKey({ toHexString: () => 'a'.repeat(24) }),
    'a'.repeat(24)
  )
  assert.equal(referenceKey('a'.repeat(24)), 'a'.repeat(24))
})
