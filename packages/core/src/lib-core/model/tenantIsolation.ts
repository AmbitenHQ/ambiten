/**
 * Fail-closed namespace rules for tenant-scoped Ambiten models.
 * This is a trust-boundary guard, not a substitute for authenticating the caller.
 * Maps MUST be configured by the application/operator, never built from headers.
 */
export type TenantIsolationPolicy =
  | {
    mode: 'database';
    /** Tenant ID -> authoritative database name. */
    databases: Readonly<Record<string, string>>;
  }
  | {
    mode: 'collection';
    /** The only database permitted for this model. */
    database: string;
    /** Tenant ID -> authoritative collection name within that database. */
    collections: Readonly<Record<string, string>>;
  };

export class TenantIsolationError extends Error {
  readonly code = 'AMBITEN_TENANT_ISOLATION';
  constructor(message: string) {
    super(message);
    this.name = 'TenantIsolationError';
  }
}

export function assertTenantNamespace(
  policy: TenantIsolationPolicy,
  scope: { tenantId?: unknown; dbName: string; collectionName: string }
): void {
  const { tenantId, dbName, collectionName } = scope;
  if (typeof tenantId !== 'string' || tenantId.trim() === '') {
    throw new TenantIsolationError('A nonempty tenantId is required for tenant-scoped operations.');
  }
  if (typeof dbName !== 'string' || !dbName.trim() ||
    typeof collectionName !== 'string' || !collectionName.trim()) {
    throw new TenantIsolationError('Resolved database and collection names must be nonempty.');
  }

  if (policy.mode === 'database') {
    const expected = Object.prototype.hasOwnProperty.call(policy.databases, tenantId)
      ? policy.databases[tenantId] : undefined;

    if (policy.mode === "database") {
      const expected = Object.prototype.hasOwnProperty.call(
        policy.databases,
        tenantId
      )
        ? policy.databases[tenantId]
        : undefined;

      if (!expected || dbName !== expected) {
        throw new TenantIsolationError(
          `Tenant "${tenantId}" is not permitted to access database "${dbName}".`
        );
      }

      return;
    }

    if (!expected || dbName !== expected) {
      throw new TenantIsolationError(`Tenant "${tenantId}" is not permitted to access database "${dbName}".`);
    }
    return;
  }

  const expectedCollection = Object.prototype.hasOwnProperty.call(policy.collections, tenantId)
    ? policy.collections[tenantId] : undefined;
  if (!expectedCollection || dbName !== policy.database || collectionName !== expectedCollection) {
    throw new TenantIsolationError(
      `Tenant "${tenantId}" is not permitted to access collection "${dbName}.${collectionName}".`
    );
  }
}

/** Reject server-side aggregation escapes across collections and writes outside a model. */
export function assertTenantPipeline(pipeline: readonly unknown[]): void {
  const forbidden = new Set([
    '$lookup', '$graphLookup', '$unionWith', '$out', '$merge',
    '$function', '$accumulator', '$where'
  ]);
  function visit(value: unknown): void {
    if (Array.isArray(value)) {
      for (const v of value) visit(v);
    } else if (value !== null && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        if (forbidden.has(key)) {
          throw new TenantIsolationError(`Aggregation stage/operator "${key}" is not allowed in strict collection isolation.`);
        }
        visit(child);
      }
    }
  }
  visit(pipeline);
}

/** Reject rewriting a document's tenant identity, even via nested update operators. */
export function assertTenantIdentityMutation(value: unknown, tenantId: string): void {
  if (value === null || typeof value !== 'object') return;
  const blockedOperators = new Set(['$rename', '$replaceRoot', '$replaceWith', '$setField', '$unsetField']);
  function visit(node: unknown): void {
    if (Array.isArray(node)) { for (const v of node) visit(v); return; }
    if (node === null || typeof node !== 'object') return;
    for (const [key, child] of Object.entries(node)) {
      if (blockedOperators.has(key)) {
        throw new TenantIsolationError(`Update operator "${key}" is unsupported under strict tenant isolation.`);
      }
      if (key === 'tenantId' || key.startsWith('tenantId.')) {
        // Updating tenantId is disallowed, even if the new value equals the current tenant.
        throw new TenantIsolationError(`Updates to the tenantId field are forbidden (active tenant: "${tenantId}").`);
      }
      if (typeof child === 'string' && child === 'tenantId' && key === '$rename') {
        throw new TenantIsolationError('Renaming fields to tenantId is forbidden.');
      }
      visit(child);
    }
  }
  visit(value);
}

/** Safe insert/replacement checks. Missing tenantId can be populated by schema runtime defaults. */
export function assertTenantDocument(value: unknown, tenantId: string): void {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TenantIsolationError('Expected a document object.');
  }
  if (Object.prototype.hasOwnProperty.call(value, 'tenantId')) {
    const docTenant = (value as { tenantId?: unknown }).tenantId;
    if (docTenant !== undefined && docTenant !== tenantId) {
      throw new TenantIsolationError(`Document tenantId does not match active tenant "${tenantId}".`);
    }
  }
}

/** Validate each operation in a MongoDB bulkWrite array. */
export function assertTenantBulkOperations(operations: readonly unknown[], tenantId: string): void {
  if (!Array.isArray(operations)) throw new TenantIsolationError('Bulk operations must be an array.');
  for (const operation of operations) {
    if (!operation || typeof operation !== 'object') throw new TenantIsolationError('Invalid bulk operation.');
    for (const [kind, spec] of Object.entries(operation)) {
      if (!spec || typeof spec !== 'object') throw new TenantIsolationError(`Invalid bulk operation ${kind}.`);
      const s = spec as Record<string, unknown>;
      if (kind === 'insertOne') {
        assertTenantDocument(s.document, tenantId);
      } else if (kind === 'updateOne' || kind === 'updateMany') {
        assertTenantIdentityMutation(s.update, tenantId);
      } else if (kind === 'replaceOne') {
        assertTenantDocument(s.replacement, tenantId);
      } else if (kind !== 'deleteOne' && kind !== 'deleteMany') {
        throw new TenantIsolationError(`Bulk operation ${kind} is unsupported under strict tenant isolation.`);
      }
    }
  }
}