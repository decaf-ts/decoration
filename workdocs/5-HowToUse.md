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
- **Metadata reads cross the class hierarchy**: `Metadata.get(Child, key)` merges inherited metadata. If you mutate mirrored metadata or prototypes directly outside decorators, call `Metadata.invalidate()` so cached resolved metadata is rebuilt.
- **`@param()` throws "Missing parameter types"**: parameter capture requires emitted `design:paramtypes` and `reflect-metadata`, and the decorator must be applied to a method parameter.
- **`Metadata.set(key, value)` does not exist**: use `Metadata.set(ctorOrId, key, value)`. `Metadata.get` and `Metadata.set` accept a constructor or a string identifier.
- **Why is my flavour ignored?** Make sure the flavour package module is imported for its side effect, and install a resolver that returns that flavour for the target (or use `@uses(flavour)` on the class).
