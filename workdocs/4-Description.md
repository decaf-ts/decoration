# Description

@decaf-ts/decoration provides three complementary capabilities:

- A small, builder-style API (`Decoration`) to define and apply decorators that can vary by "flavour" (for example, different frameworks or environments) while keeping a stable key-based API.
- A centralized runtime `Metadata` store for reading and writing structured information about classes and their members, using `reflect-metadata` for design-time type hints.
- An extension registry for declaratively registering and explicitly installing static or prototype extensions on target surfaces.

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

### Constructor statics (`inheritConstructorStatics`)

- `inheritConstructorStatics(target, source)` copies `source`'s own static members (and those of its constructor-prototype ancestors, stopping before `Function`/`Object`) onto the wrapper constructor `target` used by class decorators, and returns `target`. It does not link `target`'s constructor prototype chain to `source`.
- For each constructor in that chain it copies every own key from `Reflect.ownKeys(...)` with the original property descriptor, preserving symbols, getters/setters, and non-enumerable members. It skips keys `target` already owns, duplicate keys already copied from a more derived constructor, and reserved keys `length`, `name`, `prototype`, `arguments`, `caller`, `constructor`, `DecorationKeys.CONSTRUCTOR` (`__original`), and `DecorationKeys.REFLECT` (`__decaf`). Reserving `constructor` ensures a source's own static `constructor` member is never copied onto the wrapper; all other statics-copy behavior is unchanged.
- `__original` and `__decaf` are metadata-owned non-configurable properties that each wrapper must define on itself; copying the source descriptor would make the second metadata write throw.
- Copied static methods are the same function objects, but `this` at call time is the wrapper constructor, not the original class. Static reads and writes act on the wrapper's copied own statics and are visible through the exported decorated class. `@model` already behaved this way; the helper makes own static state consistent across decorated classes.
- Private static fields are outside the copy semantics: a copied static method that evaluates `this.#privateStatic` throws because the wrapper lacks the original class's private brand. Reference the declaring class explicitly in such methods.

### Extension registry

- `registerExtensionPack(pack)` validates and registers an `ExtensionPack` (`name`, optional `statics` / `prototype` maps by `ExtensionTarget`, optional `onConflict`). Registration is metadata-only: it never mutates classes; classes are patched only when `install(targets?)` runs.
- `ExtensionTarget` names the supported surfaces: `"Model"`, `"Metadata"`, `"Injectables"`, `"Adapter"`, and `"Context"`. Bind runtime targets with `registerExtensionTarget(target, value)` or pass a `targets` mapping to `install(...)`.
- `registration.install(targets?)` installs the pack's static and prototype functions through `defineExtension(...)`, returns an `ExtensionInstallation` with `keys` and `dispose()`, and is idempotent for the same resolved target set.
- `dispose()` is safe to call more than once and the disposal order does not matter: each installed entry tracks its own disposed state, so disposing an overridden predecessor while its override is current marks the predecessor stale and leaves the current definition in place (it is never resurrected). Disposing the current definition restores the nearest still-active previous definition, skipping any predecessors that were already disposed; when no active predecessor remains, the target's original property descriptor or absence is restored. Disposing the predecessor and override entries in any order therefore cleans up the target completely. Calling the registration handle or `registration.dispose()` also removes the pack from the registry.
- `resolveExtension(...)` looks up registered extension functions; `defineExtension(target, kind, key, fn, options?)` is the low-level primitive for installing one function directly and returns a stale-safe disposer.
- Conflicts throw `ExtensionConflictError` (code `409`) under the default `"reject"` policy; `"override"` keeps the previous definition reachable so disposal can restore it, skipping predecessors that were already disposed. Invalid extension/pack input throws `ExtensionError` (`400`), and missing/invalid targets or use after disposal throw `ExtensionError`.
- Reserved target names and keys (`__proto__`, `constructor`, `prototype`, and other `Object.prototype` member names) are rejected with `ExtensionError` (`400`) regardless of `onConflict` during pack validation, direct installation, and target registration. Re-installing the same function under the same `owner` is idempotent; a different `owner` follows the reject/override policy with a distinct entry. Overriding an existing pack name validates the new pack's duplicate slots and conflicts before disposing the prior registration, and target resolution uses a null-prototype lookup record.
- The registry is the runtime mechanism for package extension packs: each pack-backed module calls `registerExtensionPack(...)` and `install(...)` only when its idempotent `installX()` facade runs — nothing pack-related runs at import. The same `installX()` facade registers the package version via `Metadata.registerLibrary` (except `crypto`, whose facade installs only its `ModelBuilder` helper and registers no version). `decoration` itself does not call `Metadata.registerLibrary` at import; it still has a pre-existing import-time static initializer in `src/decoration/builder.ts` that registers the global flavour and pending decorator resolvers.

### Metadata store

- Static API backed by private static storage (the class is never instantiated). It maps each class constructor to a structured metadata object, with inheritance-aware reads and defensive copies.
- Keys are nested (for example `properties.name`, `description.class`) and navigated with a splitter (default `"."`).
- Splitter-based paths drop empty segments before validation and traversal (`"a..b"`, `".a"`, and `"a."` behave like `"a.b"` and `"a"`); a path with no non-empty segments is a no-op for writes and returns `undefined` for reads. Any path containing the prototype-sensitive segments `__proto__`, `prototype`, or `constructor` is rejected as a whole: `Metadata.get` returns `undefined`, and `Metadata.set` neither writes the value nor records it in the property index.
- Splitter reads (`getValueBySplitter`) and writes inspect own data descriptors only: inherited properties and own or inherited accessor getters are never invoked, and a read segment that resolves to an own accessor descriptor is a safe miss returning `undefined`. Empty or separator-only paths and paths containing forbidden segments also return `undefined` on read. Writes reuse an own intermediate only when it is a metadata-created null-prototype container, and replace any other own intermediate (a caller-created plain object, class instance, prototype object, or non-container) with a fresh metadata-created null-prototype container (`Object.create(null)`); when the old value is a plain object, its enumerable own data properties are shallow-copied (forbidden keys skipped, accessors not invoked). Intermediate containers and final values are defined with `Object.defineProperty` as writable, enumerable, configurable own data properties, avoiding inherited setters. Path segments and existing own intermediates are never traversed into or written on prototype objects, so metadata path writes cannot pollute prototypes; a caller that directly passes a prototype object as the root target of `setValueBySplitter` is outside that guarantee.
- Metadata reads clone and merge plain objects defensively (`Metadata.get(ctor, key)` and `Metadata.get(ctor)`): the forbidden keys `__proto__`, `prototype`, and `constructor` are skipped, only own data descriptors are copied, and result properties are defined with `Object.defineProperty`. Own accessor getters are never invoked during clone/merge, and an input such as a `JSON.parse` object with an own enumerable `__proto__` cannot produce a returned metadata object with an attacker-controlled prototype; `Object.prototype` is never polluted.
- When mirroring is enabled (default), the internal metadata object is also defined on the constructor under the non-enumerable `DecorationKeys.REFLECT` key for quick inspection.
- Resolved reads are memoized per constructor and key. The cache is invalidated automatically by `Metadata.set`/decorator writes, is resynchronized when the metadata store or splitter changes, and detects constructor renames and prototype-chain changes on the next read; result values are cloned before being returned to callers. `Metadata.invalidate()` is internal (not public API); write through `Metadata.set` rather than mutating the mirrored `__decaf` object directly.
- Helper methods:
  - `properties(ctor)`: list known property names that have recorded type info. `Metadata.set` updates the property index only for accepted writes: rejected empty or forbidden paths are not recorded; a whole-object write to `properties` accepts any non-null object or function value (plain objects, class instances, arrays, and cross-realm objects) and records every own enumerable key except `__proto__`, `prototype`, and `constructor` (installing an index entry even when that filtered set is empty); a nested `properties.*` path records the normalized remainder after `properties`. An existing index entry is authoritative even when empty; only when no index entry exists does it fall back to raw `properties` metadata, whose keys are also filtered to exclude `__proto__`, `prototype`, and `constructor`.
  - `methods(ctor)`: list known method names that have recorded type info.
  - `description(ctor, prop?)`: read the description for a class or a property.
  - `type(ctor, prop)`: read the recorded design type for a property.
  - `params(ctor, method)` / `return(ctor, method)`: read recorded method signature types.
  - `get` / `set(ctor, key, value)`: low-level access to arbitrary paths.

## Constants and types

- `DefaultFlavour`: the default flavour identifier (`"decaf"`).
- `ObjectKeySplitter`: delimiter for nested metadata keys (`"."`).
- `DecorationKeys`: well-known metadata keys (`REFLECT`, `PROPERTIES`, `CLASS`, `DESCRIPTION`, `FLAVOUR`, etc.).
- `DefaultMetadata`: the default metadata shape used as a base.
- `ExtensionKind`: `"static"` or `"prototype"`.
- `ExtensionConflictPolicy`: `"reject"` (default) or `"override"`.
- `BasicMetadata` / `Constructor`: utility types that describe the metadata structure and a class constructor signature.

## Design highlights

- **Composable and flavour-aware**: the `Decoration` builder lets different environments or frameworks contribute distinct decorator behavior under the same semantic key, useful for adapters (for example Angular vs React components) without changing consumer imports.
- **Predictable application order**: the resolved base decorators are applied first, followed by the extras for that flavour.
- **Introspectable metadata**: the `Metadata` store makes it easy to record and query runtime facts about models, properties, and behavior. This is especially useful for ORMs, serializers, validators, and UI bindings.
