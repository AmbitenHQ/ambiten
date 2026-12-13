# @ambiten/adapter-fastify

## 1.0.7

### Patch Changes

- @ambiten/adapter-runtime@3.0.0

## 1.0.6

### Patch Changes

- Updated dependencies [d96aaf8]
  - @ambiten/adapter-types@1.0.2
  - @ambiten/adapter-runtime@2.0.0

## 1.0.5

### Patch Changes

- 694fc85: Fix Fastify execution-context propagation by running route handlers inside the Ambiten adapter runtime boundary.

  Previously, the adapter entered and exited `runWithAdapterContext()` during an empty `preHandler` hook before application handlers executed. This could cause tenant, request, transaction, and other execution-scoped state to be unavailable to downstream application code.

  Fastify route handlers now execute inside the Ambiten runtime boundary, preserving context throughout asynchronous service and model execution.

## 1.0.4

### Patch Changes

- 444d821: Fix Fastify execution-context propagation by running route handlers inside the Ambiten adapter runtime boundary.

  Previously, the adapter entered and exited `runWithAdapterContext()` during an empty `preHandler` hook before application handlers executed. This could cause tenant, request, transaction, and other execution-scoped state to be unavailable to downstream application code.

  Fastify route handlers now execute inside the Ambiten runtime boundary, preserving context throughout asynchronous service and model execution.
