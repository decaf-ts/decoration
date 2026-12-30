![Banner](./workdocs/assets/decaf-logo.svg)
## @decaf-ts/decoration

The decoration module provides a small, composable system for building and applying TypeScript decorators with flavour-aware resolution and a centralized runtime Metadata store. It lets you define base decorators, provide framework-specific overrides and extensions ("flavours"), and record/read rich metadata for classes and their members at runtime.

### Core Concepts

*   **Metadata**: A centralized, static class for reading and writing metadata for classes and their members. It supports nested keys and can mirror metadata on the constructor for easy access.
*   **Decoration**: A builder class for creating and managing decorators. It allows you to define a base set of decorators and then override or extend them with different "flavours".
*   **Flavours**: A mechanism for providing framework-specific implementations of decorators. This allows you to create libraries that are agnostic of the underlying framework, and then provide specific implementations for different environments (e.g., Angular, React, Vue).
*   **Decorators**: A set of utility decorators (`@metadata`, `@prop`, `@method`, `@param`, `@apply`) for working with the metadata system.

![Licence](https://img.shields.io/github/license/decaf-ts/decoration.svg?style=plastic)
![GitHub language count](https://img.shields.io/github/languages/count/decaf-ts/decoration?style=plastic)
![GitHub top language](https://img.shields.io/github/languages/top/decaf-ts/decoration?style=plastic)

[![Build & Test](https://github.com/decaf-ts/decoration/actions/workflows/jest-coverage.yaml/badge.svg?event=pull_request)](https://github.com/decaf-ts/decoration/actions/workflows/jest-coverage.yaml)
[![CodeQL](https://github.com/decaf-ts/decoration/actions/workflows/codeql-analysis.yml/badge.svg)](https://github.com/decaf-ts/decoration/actions/workflows/codeql-analysis.yml)[![Snyk Analysis](https://github.com/decaf-ts/decoration/actions/workflows/snyk-analysis.yaml/badge.svg)](https://github.com/decaf-ts/decoration/actions/workflows/snyk-analysis.yaml)
[![Release](https://github.com/decaf-ts/decoration/actions/workflows/release-on-merge-pr.yml/badge.svg?event=pull_request)](https://github.com/decaf-ts/decoration/actions/workflows/release-on-merge-pr.yml)

![Open Issues](https://img.shields.io/github/issues/decaf-ts/decoration.svg)
![Closed Issues](https://img.shields.io/github/issues-closed/decaf-ts/decoration.svg)
![Pull Requests](https://img.shields.io/github/issues-pr-closed/decaf-ts/decoration.svg)
![Maintained](https://img.shields.io/badge/Maintained%3F-yes-green.svg)

![Forks](https://img.shields.io/github/forks/decaf-ts/decoration.svg)
![Stars](https://img.shields.io/github/stars/decaf-ts/decoration.svg)
![Watchers](https://img.shields.io/github/watchers/decaf-ts/decoration.svg)

![Node Version](https://img.shields.io/badge/dynamic/json.svg?url=https%3A%2F%2Fraw.githubusercontent.com%2Fdecaf-ts%2Fdecoration%2Fmaster%2Fpackage.json&label=Node&query=$.engines.node&colorB=blue)
![NPM Version](https://img.shields.io/badge/dynamic/json.svg?url=https%3A%2F%2Fraw.githubusercontent.com%2Fdecaf-ts%2Fdecoration%2Fmaster%2Fpackage.json&label=NPM&query=$.engines.npm&colorB=purple)

Documentation available [here](https://decaf-ts.github.io/decoration/)

Minimal size: 7.1 KB kb gzipped


# Description

@decaf-ts/decoration provides three complementary capabilities:

- A small, builder-style API (`Decoration`) to define and apply decorators that can vary by "flavour" (for example, different frameworks or environments) while keeping a stable key-based API.
- A centralized runtime `Metadata` store for reading and writing structured information about classes and their members, using `reflect-metadata` for design-time type hints.
- Metadata-category decorator registration and discovery: decorator-providing modules publish decorators, `ModelBuilder` methods, and `AttributeBuilder` methods under named `Metadata` categories at import time, and consumers read them without any extension pack or explicit install wiring.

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

### Metadata-category decorator registration and discovery

- The previous extension-registry architecture is removed: `@decaf-ts/decoration` exports no `ExtensionPack`, `registerExtensionPack`, `resolveExtension`, `defineExtension`, `registerExtensionTarget`, `ExtensionInstallation`, `ExtensionError`, or `ExtensionConflictError`, and there is no `src/extensions/*` module.
- Decorator discovery now uses `Metadata` categories. `DecorationKeys.DECORATORS = "decorators"` and the `DecoratorCategories` enum define the supported category names:
  - `DecoratorCategories.DECORATORS` (`"decorators"`): the decorator-factory registry, whose key convention matches existing validation storage (`validation.<key>`).
  - `DecoratorCategories.MODEL_BUILDER` (`"modelBuilder"`): `ModelBuilder` prototype method implementations keyed by method name.
  - `DecoratorCategories.ATTRIBUTE_BUILDER` (`"attributeBuilder"`): `AttributeBuilder` prototype method implementations keyed by method name.
- `Metadata.registerDecorator(category, key, value)` stores a decorator or value under the category's `Metadata` bucket using the same `Symbol.for(category)` symbol and splitter layout as `Metadata.set(categoryString, key, value)`. It validates non-empty string category and key values, uses last-write-wins semantics, and is intended to be called at module import time by decorator-providing modules.
- `Metadata.decorators(category)` returns a defensive clone of the whole category map (`{}` when the category is absent); `Metadata.decorators(category, key)` returns a defensive clone of one value (`undefined` when absent). `Metadata.categories()` lists registered category names whose bucket exists in the metadata store.
- `ModelBuilder` (in the later Phase 2 children) reads the `modelBuilder`, `attributeBuilder`, and `decorators` categories so every loaded decorator is enabled automatically, with no extension pack and no explicit `installX()` wiring.
- Import-time behavior is restored: importing `@decaf-ts/decoration` calls `Metadata.registerLibrary(PACKAGE_NAME, VERSION)`, so `Metadata.libraries()` includes `@decaf-ts/decoration`. The `Decoration` static initializer registers the global flavour resolver and pending decorator resolver at import, and `package.json` declares truthful `sideEffects` entries for these import-time effects.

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
  - `registerLibrary(library, version)` / `libraries()`: register and list decoration-aware library versions; `registerLibrary` throws on duplicate registration unless `Metadata.allowReregistration(true)` is set. Importing this package registers `@decaf-ts/decoration` itself.
  - `registerDecorator(category, key, value)` / `decorators(category, key?)` / `categories()`: store and read decorator category registrations (see above).

## Constants and types

- `DefaultFlavour`: the default flavour identifier (`"decaf"`).
- `ObjectKeySplitter`: delimiter for nested metadata keys (`"."`).
- `DecorationKeys`: well-known metadata keys (`REFLECT`, `PROPERTIES`, `CLASS`, `DESCRIPTION`, `FLAVOUR`, `LIBRARIES`, `DECORATORS`, etc.).
- `DefaultMetadata`: the default metadata shape used as a base.
- `DecoratorCategories`: metadata categories for decorator discovery (`DECORATORS = "decorators"`, `MODEL_BUILDER = "modelBuilder"`, `ATTRIBUTE_BUILDER = "attributeBuilder"`).
- `BasicMetadata` / `Constructor`: utility types that describe the metadata structure and a class constructor signature.

## Design highlights

- **Composable and flavour-aware**: the `Decoration` builder lets different environments or frameworks contribute distinct decorator behavior under the same semantic key, useful for adapters (for example Angular vs React components) without changing consumer imports.
- **Predictable application order**: the resolved base decorators are applied first, followed by the extras for that flavour.
- **Introspectable metadata**: the `Metadata` store makes it easy to record and query runtime facts about models, properties, and behavior. This is especially useful for ORMs, serializers, validators, and UI bindings.
- **Import-time category discovery**: decorator-providing modules register themselves under metadata categories when imported, so loaded decorators are discovered automatically without extension packs or explicit install facades.


# How to Use

This guide provides examples of the main features of `@decaf-ts/decoration`.

> Decorator examples require TypeScript `experimentalDecorators` and `emitDecoratorMetadata`, plus treating `reflect-metadata` as a side-effectful import (for example `import "reflect-metadata";` in your entry point). `@prop()` and `@method()` rely on emitted design types.

## Metadata

The `Metadata` class is a centralized store for runtime type information and arbitrary metadata.

### Storing and Retrieving Metadata

You can use the `@metadata` decorator or `Metadata.set()` / `Metadata.get()` directly.

```typescript
import { metadata, Metadata } from "@decaf-ts/decoration";

@metadata("my-class-key", "my-class-value")
class MyClass {
  @metadata("my-prop-key", "my-prop-value")
  myProp!: string;
}

const classMetadata = Metadata.get(MyClass, "my-class-key"); // "my-class-value"
const propMetadata = Metadata.get(MyClass, "my-prop-key"); // "my-prop-value"

Metadata.set(MyClass, "description.class", "Example class");
Metadata.get(MyClass, "description.class"); // "Example class"
```

Nested keys are traversed along the configured splitter (default `"."`). Empty segments are dropped before traversal, so `"a..b"`, `".a"`, and `"a."` behave like `"a.b"` and `"a"`; a path with no non-empty segments returns `undefined` on read and is a no-op on write. Paths containing the segments `__proto__`, `prototype`, or `constructor` are rejected as a whole: `Metadata.get` returns `undefined`, and `Metadata.set` neither writes the value nor records it in the property index. Reads traverse own data descriptors only: inherited properties are never returned, own accessor getters are never invoked, and a path that resolves to an own accessor descriptor returns `undefined`. Writes inspect own data descriptors only — inherited properties and own or inherited accessors are never read or invoked — reuse an own intermediate only when it is a metadata-created null-prototype container, and replace any other own intermediate with a fresh null-prototype container (shallow-copying enumerable own data properties from a prior plain object, skipping forbidden keys and never invoking accessors). Intermediate containers and final values are defined with `Object.defineProperty` as writable, enumerable, configurable own data properties, avoiding inherited setters. Path segments and existing own intermediates are never traversed into or written on prototype objects, so metadata path writes cannot pollute prototypes; a caller that directly passes a prototype object as the root target of `setValueBySplitter` is outside that guarantee.

Metadata reads are defensive copies and are hardened against prototype pollution. `Metadata.get(ctor, "properties")` and `Metadata.get(ctor)` clone/merge plain objects by skipping the forbidden keys `__proto__`, `prototype`, and `constructor`, copying only own data descriptors, and defining result properties with `Object.defineProperty`; own accessor getters are never invoked, and an input such as a `JSON.parse` object with an own enumerable `__proto__` cannot yield a returned metadata object with an attacker-controlled prototype. `Object.prototype` is never polluted.

### Working with Property and Method Types

`@prop()`, `@method()`, and `@param()` capture design-time type information.

```typescript
import { prop, method, param, Metadata } from "@decaf-ts/decoration";

class MyService {
  @prop()
  myProperty!: string;

  @method()
  myMethod(@param() param1: number): boolean {
    return param1 > 0;
  }
}

Metadata.type(MyService, "myProperty"); // String
Metadata.return(MyService, "myMethod"); // Boolean
Metadata.params(MyService, "myMethod"); // [Number]
```

### Descriptions

`@description(...)` stores a description for the class or one of its properties. `Metadata.description(ctor)` reads the class description and `Metadata.description(ctor, prop)` reads a property description.

```typescript
import { description, Metadata } from "@decaf-ts/decoration";

@description("A user model")
class User {
  @description("Display name")
  name!: string;
}

Metadata.description(User); // "A user model"
Metadata.description(User, "name"); // "Display name"
```

## Decoration

The `Decoration` class creates and manages flavour-aware decorators.

### Creating a Simple Decorator

```typescript
import { Decoration } from "@decaf-ts/decoration";

const myDecorator = Decoration.for("my-decorator")
  .define((target: any) => {
    console.log("My decorator was applied to", target.name);
  })
  .apply();

@myDecorator
class MyDecoratedClass {}
```

### Creating a Flavoured Decorator

Use `Decoration.flavouredAs("vue")` to register decorators for a specific flavour, and `Decoration.setResolver(...)` to choose the flavour for a target.

```typescript
import { Decoration } from "@decaf-ts/decoration";

const defaultDecorator = Decoration.for("my-flavoured-decorator")
  .define((target: any) => {
    console.log("Default decorator applied to", target.name);
  })
  .apply();

Decoration.flavouredAs("vue")
  .for("my-flavoured-decorator")
  .define((target: any) => {
    console.log("Vue decorator applied to", target.name);
  })
  .apply();

@defaultDecorator
class MyDefaultClass {}

// Resolve the "vue" flavour for subsequently decorated targets
Decoration.setResolver(() => "vue");

@defaultDecorator
class MyVueClass {}
```

To replace a base decorator for one flavour, use the `{ decorator, args }` object form with `define(...)`. There is no `override(...)` builder method.

```typescript
Decoration.flavouredAs("drizzle")
  .for("validation.date")
  .define({
    decorator: (format: string) => (target: any, key?: string) => {
      console.log(format, target, key);
    },
    args: ["yyyy-MM-dd"],
  })
  .apply();
```

### Extending Decorators

`extend(...)` adds extra decorators that run after the key's base decorators.

```typescript
import { Decoration } from "@decaf-ts/decoration";

Decoration.for("my-extended-decorator")
  .define(() => {
    console.log("Base decorator applied");
  })
  .apply();

const extendedDecorator = Decoration.for("my-extended-decorator")
  .extend(() => {
    console.log("Extended decorator applied");
  })
  .apply();

@extendedDecorator
class MyExtendedClass {}
// Console output:
// Base decorator applied
// Extended decorator applied
```

## Inheriting Constructor Statics

`inheritConstructorStatics(target, source)` lets a class-decorator wrapper keep
the decorated class's static API. It copies `source`'s own static descriptors
(and those of its constructor-prototype ancestors) onto `target` without
linking `target`'s constructor prototype chain:

```typescript
import { inheritConstructorStatics } from "@decaf-ts/decoration";

class Counter {
  static count = 0;
  static next() {
    return ++Counter.count;
  }
}

function wrap(original: any) {
  const Wrapped: any = function (...args: any[]) {
    return new original(...args);
  };
  Wrapped.prototype = original.prototype;
  inheritConstructorStatics(Wrapped, original);
  Object.defineProperty(Wrapped, "name", {
    writable: false,
    enumerable: true,
    configurable: true,
    value: original.name,
  });
  return Wrapped;
}

const WrappedCounter = wrap(Counter);
WrappedCounter.next(); // 1
```

- Reserved keys (`length`, `name`, `prototype`, `arguments`, `caller`,
  `constructor`, `__original`, `__decaf`) and keys already owned by `target` are not copied.
- `this` inside a copied static method is the wrapper constructor. Reference
  the declaring class explicitly when a static method uses private static
  fields (`this.#privateStatic` throws on the wrapper).

## Metadata-category Decorator Registration

Decorator-providing modules publish their decorators and builder methods under
named `Metadata` categories at import time. `Metadata` then exposes them to
consumers without any extension pack or explicit `installX()` facade.

```typescript
import {
  DecorationKeys,
  DecoratorCategories,
  Metadata,
} from "@decaf-ts/decoration";

Metadata.registerDecorator(
  DecoratorCategories.MODEL_BUILDER,
  "fromJson",
  function fromJson(this: any, input: Record<string, unknown>) {
    return Object.assign(Object.create(null), input);
  }
);

Metadata.registerDecorator(
  DecoratorCategories.ATTRIBUTE_BUILDER,
  "asString",
  function asString(value: unknown) {
    return String(value);
  }
);

Metadata.registerDecorator(
  DecoratorCategories.DECORATORS,
  "validation.custom",
  (target: any) => target
);

const fromJson = Metadata.decorators<Function>(
  DecoratorCategories.MODEL_BUILDER,
  "fromJson"
);
const modelBuilderMethods = Metadata.decorators(
  DecoratorCategories.MODEL_BUILDER
);

console.log(typeof fromJson); // "function"
console.log(Object.keys(modelBuilderMethods)); // ["fromJson"]
console.log(Metadata.categories()); // includes "modelBuilder", "attributeBuilder", "decorators"
console.log(DecoratorCategories.DECORATORS === DecorationKeys.DECORATORS); // true
```

- `Metadata.registerDecorator(category, key, value)` stores a decorator or value
  under the category's `Metadata` bucket, using the same `Symbol.for(category)`
  symbol and splitter layout as `Metadata.set(categoryString, key, value)`.
  Category and key must be non-empty strings, and writes are last-write-wins.
  Call it at module import time from the module that provides the decorator.
- `DecoratorCategories` defines the supported categories: `DECORATORS`
  (`"decorators"`, the decorator-factory registry whose key convention matches
  existing validation storage such as `validation.<key>`), `MODEL_BUILDER`
  (`"modelBuilder"`, `ModelBuilder` prototype method implementations keyed by
  method name), and `ATTRIBUTE_BUILDER` (`"attributeBuilder"`,
  `AttributeBuilder` prototype method implementations keyed by method name).
- `Metadata.decorators(category)` returns a defensive clone of the whole
  category map (`{}` when absent); `Metadata.decorators(category, key)` returns
  a defensive clone of one value (`undefined` when absent).
  `Metadata.categories()` lists registered category names whose bucket exists.
- Later `ModelBuilder` phases read the `modelBuilder`, `attributeBuilder`, and
  `decorators` categories to enable every loaded decorator automatically, with
  no extension pack and no explicit install wiring.

### Import-time registration

Importing `@decaf-ts/decoration` calls
`Metadata.registerLibrary(PACKAGE_NAME, VERSION)`, so `Metadata.libraries()`
includes `@decaf-ts/decoration` immediately after import. The `Decoration`
static initializer registers the global flavour resolver and pending decorator
resolver at import time, and `package.json` declares matching `sideEffects`
entries for these import-time effects.

```typescript
import "@decaf-ts/decoration";
import { Metadata } from "@decaf-ts/decoration";

console.log(Metadata.libraries()["@decaf-ts/decoration"]); // package version
```

## Utility Decorators

### `@apply`

`@apply(...decorators)` applies multiple decorators to a single target in order and threads replacement constructors or descriptors through the chain.

```typescript
import { apply } from "@decaf-ts/decoration";

const decorator1: ClassDecorator = (target) => {
  console.log("Decorator 1");
};

const decorator2: ClassDecorator = (target) => {
  console.log("Decorator 2");
};

@apply(decorator1, decorator2)
class MyMultipliedClass {}
```

### `@propMetadata` and `@methodMetadata`

These helpers combine arbitrary metadata with type capture.

```typescript
import { propMetadata, methodMetadata, Metadata } from "@decaf-ts/decoration";

class MyMetaClass {
  @propMetadata("my-key", "my-value")
  myProp!: string;

  @methodMetadata("my-method-key", "my-method-value")
  myMethod(): void {}
}

Metadata.get(MyMetaClass, "my-key"); // "my-value"
Metadata.type(MyMetaClass, "myProp"); // String
Metadata.get(MyMetaClass, "my-method-key"); // "my-method-value"
```

### `@uses`

`@uses(flavour)` assigns a flavour to a class so flavour-aware decorators resolve against it.

```typescript
import { uses } from "@decaf-ts/decoration";

@uses("ram")
class RamOnlyService {}
```

## FAQ / Known Issues

- **`Decoration.setFlavourResolver is not a function`**: the setter is `Decoration.setResolver(resolver)`. It accepts a `(target) => string` function.
- **`Decoration.override` does not exist**: `define(...)` replaces the base decorator set registered for a key in that flavour. Use `extend(...)` to add decorators on top of the base set.
- **`Metadata.type(ctor, prop)` returns `undefined`**: `@prop()` needs emitted design metadata. Enable `emitDecoratorMetadata` and `experimentalDecorators` in `tsconfig.json` and import `reflect-metadata` once at runtime. You can also write a type explicitly with `Metadata.set(ctor, "properties.name", String)`.
- **Property metadata is not visible under `properties.<prop>`**: `@metadata("key", value)` stores the value under the exact key you passed on the owning class. Only `@prop()` and `@propMetadata()` populate `properties.<prop>`.
- **Property index and rejected/whole-object writes**: writes through `Metadata.set` to a path with an empty or forbidden segment (`__proto__`, `prototype`, `constructor`) are rejected and do not mutate the `properties` list. A whole-object write `Metadata.set(ctor, "properties", value)` accepts any non-null object or function value (plain objects, class instances, arrays, and cross-realm objects), records every own enumerable key except those forbidden names, and installs a property-index entry even when the filtered set is empty; `Metadata.properties(ctor)` treats an existing index entry as authoritative even when empty, falling back to raw `properties` metadata only when no index entry exists, and that raw fallback is also filtered to exclude the forbidden keys.
- **Metadata reads never invoke getters or return own accessors**: splitter reads (`getValueBySplitter`) use own data descriptors only; inherited properties/getters and forbidden segments are safe misses, an own accessor descriptor returns `undefined` without invoking its getter, and empty or separator-only paths return `undefined`. Plain-object clone/merge on public reads (`Metadata.get(ctor, key)`, `Metadata.get(ctor)`) skips forbidden keys (`__proto__`, `prototype`, `constructor`), copies own data descriptors only, never invokes own accessor getters, and defines results with `Object.defineProperty`, so a `JSON.parse` object with an own enumerable `__proto__` cannot yield a returned object with an attacker-controlled prototype and `Object.prototype` is never polluted.
- **Metadata reads cross the class hierarchy and are cached**: `Metadata.get(Child, key)` merges inherited metadata and caches the resolved value per constructor. Writes through `Metadata.set`/decorators, constructor renames, prototype-chain changes, and store/splitter replacements invalidate or refresh the cache automatically. Do not mutate the mirrored `__decaf` object directly — write through `Metadata.set` so the cache is invalidated. `Metadata.invalidate()` is an internal method, not public API.
- **`@param()` throws "Missing parameter types"**: parameter capture requires emitted `design:paramtypes` and `reflect-metadata`, and the decorator must be applied to a method parameter.
- **`Metadata.set(key, value)` does not exist**: use `Metadata.set(ctorOrId, key, value)`. `Metadata.get` and `Metadata.set` accept a constructor or a string identifier.
- **Why is my flavour ignored?** Import the flavour package (for example, importing `@decaf-ts/core/ram` sets the current flavour; decorator-providing modules register their decorators under `Metadata` categories at import time) and then install a resolver that returns that flavour for the target (or use `@uses(flavour)` on the class). No `installX()` facade is required for decoration.
- **Why is a package missing from `Metadata.libraries()` / a `Model.*` static undefined after import?** Import-time registration is restored: importing `@decaf-ts/decoration` calls `Metadata.registerLibrary(PACKAGE_NAME, VERSION)`, so `Metadata.libraries()` includes `@decaf-ts/decoration`. Decorator-providing modules likewise register their decorators under `Metadata` categories at import time (`Metadata.registerDecorator`), and `ModelBuilder` reads those categories to enable loaded decorators without an extension pack or explicit `installX()` facade. `Metadata.registerLibrary` also remains available for explicit registration; duplicate registration throws unless `Metadata.allowReregistration(true)` is set.


### Related

[![Readme Card](https://github-readme-stats.vercel.app/api/pin/?username=decaf-ts&repo=ts-workspace)](https://github.com/decaf-ts/ts-workspace)

### Social

[![LinkedIn](https://img.shields.io/badge/LinkedIn-0077B5?style=for-the-badge&logo=linkedin&logoColor=white)](https://www.linkedin.com/in/decaf-ts/)




#### Languages

![TypeScript](https://img.shields.io/badge/TypeScript-007ACC?style=for-the-badge&logo=typescript&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)
![NodeJS](https://img.shields.io/badge/Node.js-43853D?style=for-the-badge&logo=node.js&logoColor=white)
![ShellScript](https://img.shields.io/badge/Shell_Script-121011?style=for-the-badge&logo=gnu-bash&logoColor=white)

## Getting help

If you have bug reports, questions or suggestions please [create a new issue](https://github.com/decaf-ts/ts-workspace/issues/new/choose).

## Contributing

I am grateful for any contributions made to this project. Please read [this](./workdocs/tutorials/Contributing.md) to get started.

## Supporting

The first and easiest way you can support it is by [Contributing](./workdocs/tutorials/Contributing.md). Even just finding a typo in the documentation is important.

Financial support is always welcome and helps keep both me and the project alive and healthy.

So if you can, if this project in any way. either by learning something or simply by helping you save precious time, please consider donating.

## License

This project is released under the [Mozilla Public License 2.0](./LICENSE.md).

By developers, for developers...
