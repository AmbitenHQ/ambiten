
import {
  authorizeRelationshipLookup,
  createTenantRef,
  RelationshipAccessError,
} from '../lib-core/model/relationship';

describe('Ambiten relationship authorization', () => {
  const relationship = {
    ref: 'users',
    localField: 'ownerId',
    scope: 'cross-tenant' as const,
  };

  it('should resolve a same-tenant reference without invoking the authorizer', async () => {
    const authorizer = jest.fn().mockResolvedValue(true);
    const reference = createTenantRef('tenant-a', 'user-123');

    const result = await authorizeRelationshipLookup(
      reference,
      relationship,
      'tenant-a',
      authorizer
    );

    expect(result).toEqual({
      targetTenantId: 'tenant-a',
      documentId: 'user-123',
    });

    expect(authorizer).not.toHaveBeenCalled();
  });

  it('should invoke the registered authorizer for a cross-tenant reference', async () => {
    const authorizer = jest.fn().mockResolvedValue(true);
    const reference = createTenantRef('tenant-b', 'user-456');

    const result = await authorizeRelationshipLookup(
      reference,
      relationship,
      'tenant-a',
      authorizer
    );

    expect(authorizer).toHaveBeenCalledTimes(1);
    expect(authorizer).toHaveBeenCalledWith({
      operation: 'read',
      sourceTenantId: 'tenant-a',
      targetTenantId: 'tenant-b',
      documentId: 'user-456',
      ref: 'users',
      localField: 'ownerId',
    });

    expect(result).toEqual({
      targetTenantId: 'tenant-b',
      documentId: 'user-456',
    });
  });

  it('should reject cross-tenant access when no authorizer is registered', async () => {
    const reference = createTenantRef('tenant-b', 'user-456');

    await expect(
      authorizeRelationshipLookup(
        reference,
        relationship,
        'tenant-a'
      )
    ).rejects.toThrow(RelationshipAccessError);
  });

  it('should reject cross-tenant access when the authorizer denies access', async () => {
    const authorizer = jest.fn().mockResolvedValue(false);
    const reference = createTenantRef('tenant-b', 'user-456');

    await expect(
      authorizeRelationshipLookup(
        reference,
        relationship,
        'tenant-a',
        authorizer
      )
    ).rejects.toThrow('Cross-tenant reference access denied.');

    expect(authorizer).toHaveBeenCalledTimes(1);
  });

  it('should fail closed when the authorizer does not return true', async () => {
    const authorizer = jest.fn().mockResolvedValue(undefined);
    const reference = createTenantRef('tenant-b', 'user-456');

    await expect(
      authorizeRelationshipLookup(
        reference,
        relationship,
        'tenant-a',
        authorizer
      )
    ).rejects.toThrow('Cross-tenant reference access denied.');
  });

  it('should reject cross-tenant access when the relationship does not declare cross-tenant scope', async () => {
    const authorizer = jest.fn().mockResolvedValue(true);
    const reference = createTenantRef('tenant-b', 'user-456');

    await expect(
      authorizeRelationshipLookup(
        reference,
        {
          ref: 'users',
          localField: 'ownerId',
        },
        'tenant-a',
        authorizer
      )
    ).rejects.toThrow(
      'Cross-tenant access is not declared for this relationship.'
    );

    expect(authorizer).not.toHaveBeenCalled();
  });

  it('should require trusted tenant context for tenant-qualified references', async () => {
    const reference = createTenantRef('tenant-b', 'user-456');

    await expect(
      authorizeRelationshipLookup(
        reference,
        relationship,
        undefined,
        jest.fn().mockResolvedValue(true)
      )
    ).rejects.toThrow(
      'Active, trusted tenant context is required for tenant-qualified references.'
    );
  });

  it('should reject ordinary IDs for cross-tenant relationships', async () => {
    const authorizer = jest.fn().mockResolvedValue(true);

    await expect(
      authorizeRelationshipLookup(
        'user-456',
        relationship,
        'tenant-a',
        authorizer
      )
    ).rejects.toThrow(
      'Cross-tenant relationships require { tenantId, documentId }.'
    );

    expect(authorizer).not.toHaveBeenCalled();
  });
});
