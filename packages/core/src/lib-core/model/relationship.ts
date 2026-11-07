/**
 * Ambiten relationship contracts and policy checks. These helpers do not query MongoDB.
 * A reference is an address, never an access token.
 */
export type TenantId = string;

export interface TenantReference<Id = unknown> {
  readonly tenantId: TenantId;
  readonly documentId: Id;
}

/** A relationship is metadata; it never implicitly mutates another collection. */
export interface Relationship<T = Record<string, unknown>> {
  /** Logical name/collection identifier of the referenced model. */
  readonly ref: string;
  /** Local field holding an ID, IDs, TenantReference, or TenantReference[]. */
  readonly localField: keyof T;
  /** Defaults to same-tenant. Cross-tenant relationships require server authorization. */
  readonly scope?: 'same-tenant' | 'cross-tenant';
}

export class RelationshipAccessError extends Error {
  readonly code = 'AMBITEN_RELATIONSHIP_ACCESS';
  constructor(message: string) {
    super(message);
    this.name = 'RelationshipAccessError';
  }
}

export interface CrossTenantRelationshipRequest {
  readonly operation: 'read';
  readonly sourceTenantId: string;
  readonly targetTenantId: string;
  readonly documentId: unknown;
  readonly ref: string;
  readonly localField: string;
}

/**
 * This authorizer must check real business grants and authenticated principal access.
 * It must be registered in trusted application setup, not derived from the reference.
 */
export type CrossTenantRelationshipAuthorizer = (
  request: CrossTenantRelationshipRequest
) => Promise<boolean> | boolean;

/** A runtime descriptor plus constructors, not a replacement for MongoDB ObjectId. */
export const TenantRefType = Object.freeze({ kind: 'tenantRef' as const });

export function isReferenceId(value: unknown): boolean {
  return (typeof value === 'string' && value.length > 0) ||
    (typeof value === 'number' && Number.isFinite(value)) ||
    (value !== null && typeof value === 'object' &&
     'toHexString' in value && typeof value.toHexString === 'function');
}

export function createTenantRef<Id>(tenantId: string, documentId: Id): TenantReference<Id> {
  if (typeof tenantId !== 'string' || !tenantId.trim() || !isReferenceId(documentId)) {
    throw new RelationshipAccessError('Tenant references require a tenantId and documentId.');
  }
  return { tenantId, documentId };
}

export function isTenantRef(value: unknown): value is TenantReference {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const r = value as Record<string, unknown>;
  return typeof r.tenantId === 'string' && !!r.tenantId.trim() &&
    Object.prototype.hasOwnProperty.call(r, 'documentId') && isReferenceId(r.documentId);
}

export interface PlannedRelationshipLookup {
  readonly targetTenantId?: string;
  readonly documentId: unknown;
}

/**
 * Fail closed if a tenant-qualified reference changes tenant without an explicit
 * cross-tenant relationship declaration AND an affirmative application grant.
 * `sourceTenantId` comes from a trusted active runtime context, not from the reference.
 */
export async function authorizeRelationshipLookup<T>(
  value: unknown,
  relationship: Relationship<T>,
  sourceTenantId: string | undefined,
  authorizer?: CrossTenantRelationshipAuthorizer
): Promise<PlannedRelationshipLookup> {
  if (value == null) throw new RelationshipAccessError('Reference value is missing.');
  if (typeof relationship.ref !== 'string' || !relationship.ref.trim()) {
    throw new RelationshipAccessError('Relationship.ref must identify a related model.');
  }

  // Malformed composite objects should not be mistaken for ordinary _id values.
  if (typeof value === 'object' && !Array.isArray(value) &&
      ('tenantId' in value || 'documentId' in value) && !isTenantRef(value)) {
    throw new RelationshipAccessError('Malformed tenant-qualified reference.');
  }

  if (!isTenantRef(value)) {
    if (!isReferenceId(value)) {
      throw new RelationshipAccessError('Invalid document reference ID.');
    }
    if (relationship.scope === 'cross-tenant') {
      throw new RelationshipAccessError('Cross-tenant relationships require { tenantId, documentId }.');
    }
    return { targetTenantId: sourceTenantId, documentId: value };
  }

  if (!sourceTenantId) {
    throw new RelationshipAccessError('Active, trusted tenant context is required for tenant-qualified references.');
  }
  if (value.tenantId !== sourceTenantId) {
    if (relationship.scope !== 'cross-tenant') {
      throw new RelationshipAccessError('Cross-tenant access is not declared for this relationship.');
    }
    if (!authorizer) {
      throw new RelationshipAccessError('A trusted cross-tenant authorizer is required.');
    }
    const authorized = await authorizer({
      operation: 'read',
      sourceTenantId,
      targetTenantId: value.tenantId,
      documentId: value.documentId,
      ref: relationship.ref,
      localField: String(relationship.localField),
    });
    if (authorized !== true) {
      throw new RelationshipAccessError('Cross-tenant reference access denied.');
    }
  }
  return { targetTenantId: value.tenantId, documentId: value.documentId };
}

export function referenceKey(value: unknown): string {
  if (value != null && typeof value === 'object' &&
      'toHexString' in value && typeof value.toHexString === 'function') {
    return (value as { toHexString(): string }).toHexString();
  }
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  throw new RelationshipAccessError('Reference ID must be a string, number, or ObjectId-like value.');
}
