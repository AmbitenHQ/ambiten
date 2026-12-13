---
"@ambiten/core": minor
---

Introduce model-level tenant isolation policies and secure tenant-aware relationship handling.

- Add database-per-tenant and collection-per-tenant isolation policies to `AmbitenModel`.
- Introduce `modelKey` for stable logical model identification.
- Add `relationshipAuthorizer` for trusted cross-tenant relationship authorization.
- Introduce tenant-aware relationship contracts, including `TenantReference` and `Relationship`.
- Add explicit same-tenant and cross-tenant relationship scopes.
- Introduce fail-closed cross-tenant relationship authorization helpers and `RelationshipAccessError`.
- Preserve configured tenant isolation mappings during model construction.
- Correct the database-mode policy mapping to use `databases`.
