# Description

@decaf-ts/decoration provides two complementary capabilities:

- A small, builder-style API (`Decoration`) to define and apply decorators that can vary by "flavour" (for example, different frameworks or environments) while keeping a stable key-based API.
- A centralized runtime `Metadata` store for reading and writing structured information about classes and their members, using `reflect-metadata` for design-time type hints.

This module standardizes how decorators are composed, discovered, and executed across contexts, and how metadata is stored and queried at runtime.

## Main building blocks

### Decoration (builder and registry)

- You create a decoration pipeline for a key, for example `Decoration.for("component")`.
- For the default flavour (`"decaf"`), you define the base decorators with `define(...)`.
- For other flavours (for example `"vue"` or `"nest"`), you can override the base decorators with `define(...)` for that flavour or extend them with `extend(...)`.
- At runtime, a global flavour resolver installed with `Decoration.setResolver(...)` decides which flavour applies to a target. If that flavour has its own decorators, they are used; otherwise the default base decorators are used.
- Extras registered with `extend(...)` come from the resolved flavour when that flavour has a registered entry, and from the default flavour otherwise.
- The result of `apply()` is a decorator function whose name encodes the flavour and key (for example `decaf_mykey_decorator_for`) to aid debugging.

### Decorator utilities

- `metadata(key, value)`: writes arbitrary metadata on a class or member.
- `metadataArray(key, ...values)`: appends values to a metadata array for a class or member.
- `prop()`: captures the Reflect `design:type` for a property and records it under `properties.<prop>`.
- `method()`: captures the Reflect `design:paramtypes` and `design:returntype` for a method.
- `param()` / `paramMetadata(key, value)`: records parameter types and optional parameter metadata.
- `apply(...decorators)`: composes multiple decorators of different kinds and applies them in order, threading replacement constructors/descriptors through the chain.
- `propMetadata(key, value)` / `methodMetadata(key, value)`: convenience factories combining `metadata(...)` with `prop()` / `method()`.
- `description(text)`: stores a human-friendly description for a class or property under `description.class` or `description.<prop>`.
- `uses(flavour)`: binds a class to a flavour so flavour-aware decorators can resolve it.

### Metadata store

- Static convenience API backed by a singleton instance. It maps each class constructor to a structured metadata object, with inheritance-aware reads and defensive copies.
- Keys are nested (for example `properties.name`, `description.class`) and navigated with a splitter (default `"."`).
- When mirroring is enabled (default), the internal metadata object is also defined on the constructor under the non-enumerable `DecorationKeys.REFLECT` key for quick inspection.
- Helper methods:
  - `properties(ctor)`: list known property names that have recorded type info.
  - `methods(ctor)`: list known method names that have recorded type info.
  - `description(ctor, prop?)`: read the description for a class or a property.
  - `type(ctor, prop)`: read the recorded design type for a property.
  - `params(ctor, method)` / `return(ctor, method)`: read recorded method signature types.
  - `get` / `set(ctor, key, value)`: low-level access to arbitrary paths.
  - `invalidate()`: increment the metadata revision and clear resolved caches after changing mirrored metadata or constructor prototypes directly.

## Constants and types

- `DefaultFlavour`: the default flavour identifier (`"decaf"`).
- `ObjectKeySplitter`: delimiter for nested metadata keys (`"."`).
- `DecorationKeys`: well-known metadata keys (`REFLECT`, `PROPERTIES`, `CLASS`, `DESCRIPTION`, `FLAVOUR`, etc.).
- `DefaultMetadata`: the default metadata shape used as a base.
- `BasicMetadata` / `Constructor`: utility types that describe the metadata structure and a class constructor signature.

## Design highlights

- **Composable and flavour-aware**: the `Decoration` builder lets different environments or frameworks contribute distinct decorator behavior under the same semantic key, useful for adapters (for example Angular vs React components) without changing consumer imports.
- **Predictable application order**: the resolved base decorators are applied first, followed by the extras for that flavour.
- **Introspectable metadata**: the `Metadata` store makes it easy to record and query runtime facts about models, properties, and behavior. This is especially useful for ORMs, serializers, validators, and UI bindings.
