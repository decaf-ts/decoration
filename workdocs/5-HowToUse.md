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

## Extension Registry

The extension registry lets a module or library describe static and prototype
extensions as a declarative pack, then install them explicitly on a target
surface. Registering a pack only stores metadata; nothing is attached until
`install()` runs. Dependent packages expose idempotent `installX()` facades;
pack-backed facades call `registerExtensionPack(...)` and `install(...)` only
when that facade runs — nothing pack-related happens at import — and the same
facade registers the library version (`crypto`'s facade installs only its
`ModelBuilder` helper and registers no version). Importing
`@decaf-ts/decoration` does not itself call `Metadata.registerLibrary`, though
it still runs a pre-existing static initializer in `src/decoration/builder.ts`
that registers the global flavour and pending decorator resolvers.

```typescript
import {
  Metadata,
  registerExtensionPack,
  registerExtensionTarget,
  resolveExtension,
} from "@decaf-ts/decoration";

class MyModelSurface {}

registerExtensionTarget("Model", MyModelSurface);
registerExtensionTarget("Metadata", Metadata);

const registration = registerExtensionPack({
  name: "@example/my-extensions",
  statics: {
    Model: {
      describeModel: () => "extension",
    },
  },
  prototype: {
    Metadata: {
      extensionTag: function () {
        return "ext";
      },
    },
  },
});

const installation = registration.install();
console.log(installation.keys);
console.log(resolveExtension("Model", "static", "describeModel"));

installation.dispose();
registration.dispose();
```

- Pass `targets` to `install({ Model: target })` to override registered targets
  for that installation. Target values must be objects or constructors; a
  missing target throws `ExtensionError`.
- The default `onConflict: "reject"` throws `ExtensionConflictError` (code
  `409`) when a key or pack name is already defined. With
  `onConflict: "override"`, the new definition is installed and the previous
  one (or original holder descriptor) is restored when the current definition
  is disposed. Disposing a definition that is no longer current (an overridden
  predecessor) is a safe no-op that marks it stale without touching the
  current definition; restore walks past such disposed predecessors, so they
  are never resurrected, and if none remain active the original holder
  descriptor or absence is restored. Disposing predecessor and override in
  either order therefore cleans up completely. Pack definitions are compared
  by identity when registering the same name again.
- Reserved target names and keys (`__proto__`, `constructor`, `prototype`, and
  other `Object.prototype` member names) throw `ExtensionError` (code `400`)
  regardless of `onConflict` during pack validation, `defineExtension`, and
  `registerExtensionTarget`.
- Re-installing the same function through `defineExtension` is idempotent only
  when the `owner` also matches; a different owner follows the reject/override
  policy with a distinct entry. Re-registering a different pack under an
  existing name with `onConflict: "override"` validates duplicate slots and
  conflicts before disposing the previous registration, and target resolution
  uses a null-prototype record.
- `resolveExtension(target, kind, key)` accepts either a registered target name
  (`ExtensionTarget`) and looks up pack metadata, or a target object/constructor
  and looks up the active installed definition; both return the function or
  `undefined`.
- `defineExtension(target, kind, key, fn, options?)` is the low-level primitive
  behind pack installation and returns a stale-safe disposer that restores the
  nearest active previous definition (skipping disposed predecessors) or the
  target's original descriptor/absence.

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
- **Why is my flavour ignored?** Import the flavour package and run its decoration/install step (for adapters, for example, importing `@decaf-ts/core/ram` sets the current flavour; framework packages expose `installX()` facades such as `installUiDecorators()`/`installForNest()`). Then install a resolver that returns that flavour for the target (or use `@uses(flavour)` on the class).
- **Why is a package missing from `Metadata.libraries()` / a `Model.*` static undefined after import?** Package imports no longer self-register their library version or mutate classes. Call the package's `installX()` facade (or import the free introspection function) instead of relying on import-time side effects. `Metadata.registerLibrary` remains available for explicit registration; duplicate registration throws unless `Metadata.allowReregistration(true)` is set.
