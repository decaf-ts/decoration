import { it } from "@decaf-ts/for-testing";
import * as pkg from "../../src";
import {
  defineExtension,
  ExtensionConflictError,
  ExtensionError,
  ExtensionPack,
  ExtensionRegistration,
  registerExtensionPack,
  registerExtensionTarget,
  resolveExtension,
} from "../../src";

const disposers: Array<() => void> = [];
let sequence = 0;

function track<T extends () => void>(disposer: T): T {
  disposers.push(disposer);
  return disposer;
}

function packName(label: string): string {
  sequence += 1;
  return `extension-registry-test-${label}-${sequence}`;
}

function thrown(fn: () => unknown): any {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("Expected function to throw");
}

function expectError(
  fn: () => unknown,
  name: string,
  code: number,
  messagePart?: string
): any {
  const error = thrown(fn);
  expect(error).toBeInstanceOf(ExtensionError);
  expect(error.name).toBe(name);
  expect(error.code).toBe(code);
  expect(error.message.startsWith(`[${name}][${code}] `)).toBe(true);
  if (messagePart !== undefined) expect(error.message).toContain(messagePart);
  return error;
}

const RESERVED_EXTENSION_NAMES = [
  "__proto__",
  "constructor",
  "prototype",
  "toString",
  "toLocaleString",
  "valueOf",
  "hasOwnProperty",
  "isPrototypeOf",
  "propertyIsEnumerable",
  "__defineGetter__",
  "__defineSetter__",
  "__lookupGetter__",
  "__lookupSetter__",
];

function snapshotReservedDescriptors(target: any) {
  return {
    targetOwn: RESERVED_EXTENSION_NAMES.map((key) =>
      Object.getOwnPropertyDescriptor(target, key)
    ),
    prototypeOwn: RESERVED_EXTENSION_NAMES.map((key) =>
      Object.getOwnPropertyDescriptor(target.prototype, key)
    ),
    objectPrototypeOwn: RESERVED_EXTENSION_NAMES.map((key) =>
      Object.getOwnPropertyDescriptor(Object.prototype, key)
    ),
    targetProto: Object.getPrototypeOf(target),
    prototypeProto: Object.getPrototypeOf(target.prototype),
  };
}

function expectReservedDescriptorsUnchanged(
  target: any,
  snapshot: ReturnType<typeof snapshotReservedDescriptors>
) {
  expect(
    RESERVED_EXTENSION_NAMES.map((key) =>
      Object.getOwnPropertyDescriptor(target, key)
    )
  ).toEqual(snapshot.targetOwn);
  expect(
    RESERVED_EXTENSION_NAMES.map((key) =>
      Object.getOwnPropertyDescriptor(target.prototype, key)
    )
  ).toEqual(snapshot.prototypeOwn);
  expect(
    RESERVED_EXTENSION_NAMES.map((key) =>
      Object.getOwnPropertyDescriptor(Object.prototype, key)
    )
  ).toEqual(snapshot.objectPrototypeOwn);
  expect(Object.getPrototypeOf(target)).toBe(snapshot.targetProto);
  expect(Object.getPrototypeOf(target.prototype)).toBe(snapshot.prototypeProto);
  expect(({} as any).polluted).toBeUndefined();
  expect(Object.getPrototypeOf({})).toBe(Object.prototype);
}

afterEach(() => {
  while (disposers.length) {
    const disposer = disposers.pop()!;
    try {
      disposer();
    } catch {
      void 0;
    }
  }
});

describe("extension registry exports and errors", () => {
  it("exports the registry API from the package root", () => {
    expect(typeof pkg.registerExtensionPack).toBe("function");
    expect(typeof pkg.defineExtension).toBe("function");
    expect(typeof pkg.resolveExtension).toBe("function");
    expect(typeof pkg.registerExtensionTarget).toBe("function");
    expect(typeof pkg.ExtensionError).toBe("function");
    expect(typeof pkg.ExtensionConflictError).toBe("function");
  });

  it("formats ExtensionError with the default 500 code and a custom 400 code", () => {
    const defaultError = new ExtensionError("default failure");
    expect(defaultError).toBeInstanceOf(Error);
    expect(defaultError.name).toBe("ExtensionError");
    expect(defaultError.code).toBe(500);
    expect(defaultError.message).toBe("[ExtensionError][500] default failure");

    const customError = new ExtensionError("bad input", 400);
    expect(customError.name).toBe("ExtensionError");
    expect(customError.code).toBe(400);
    expect(customError.message).toBe("[ExtensionError][400] bad input");
  });

  it("formats ExtensionConflictError as an ExtensionError with code 409", () => {
    const error = new ExtensionConflictError("duplicate slot");
    expect(error).toBeInstanceOf(ExtensionError);
    expect(error).toBeInstanceOf(ExtensionConflictError);
    expect(error.name).toBe("ExtensionConflictError");
    expect(error.code).toBe(409);
    expect(error.message).toBe(
      "[ExtensionConflictError][409] duplicate slot"
    );
  });
});

describe("extension pack validation", () => {
  const fn = function sample() {
    return "sample";
  };

  const cases: Array<[string, () => unknown, string]> = [
    [
      "rejects a null pack",
      () => null,
      "Extension pack must be an object",
    ],
    [
      "rejects a non-object pack",
      () => "not-a-pack",
      "Extension pack must be an object",
    ],
    [
      "rejects a pack without a name",
      () => ({}),
      "must declare a non-empty name",
    ],
    [
      "rejects an empty pack name",
      () => ({ name: "" }),
      "must declare a non-empty name",
    ],
    [
      "rejects a whitespace-only pack name",
      () => ({ name: "   " }),
      "must declare a non-empty name",
    ],
    [
      "rejects an invalid onConflict policy",
      () => ({ name: packName("policy"), onConflict: "ignore" }),
      "invalid onConflict policy",
    ],
    [
      "rejects an array statics map",
      () => ({ name: packName("array-statics"), statics: [] }),
      "invalid statics map",
    ],
    [
      "rejects a string statics map",
      () => ({ name: packName("string-statics"), statics: "nope" }),
      "invalid statics map",
    ],
    [
      "rejects a null prototype map",
      () => ({ name: packName("null-prototype"), prototype: null }),
      "invalid prototype map",
    ],
    [
      "rejects an array target definitions map",
      () => ({
        name: packName("array-definitions"),
        statics: { Model: [] },
      }),
      "invalid statics definitions for Model",
    ],
    [
      "rejects a null target definitions map",
      () => ({
        name: packName("null-definitions"),
        statics: { Model: null },
      }),
      "invalid statics definitions for Model",
    ],
    [
      "rejects a primitive target definitions map",
      () => ({
        name: packName("primitive-definitions"),
        prototype: { Model: "nope" },
      }),
      "invalid prototype definitions for Model",
    ],
    [
      "rejects an empty target name",
      () => ({
        name: packName("empty-target"),
        statics: { "": { sample: fn } },
      }),
      "declares an empty target",
    ],
    [
      "rejects a whitespace-only target name",
      () => ({
        name: packName("whitespace-target"),
        statics: { "   ": { sample: fn } },
      }),
      "declares an empty target",
    ],
    [
      "rejects an empty key",
      () => ({
        name: packName("empty-key"),
        statics: { Model: { "": fn } },
      }),
      "declares an empty key",
    ],
    [
      "rejects a whitespace-only key",
      () => ({
        name: packName("whitespace-key"),
        prototype: { Model: { "   ": fn } },
      }),
      "declares an empty key",
    ],
    [
      "rejects a non-function static entry",
      () => ({
        name: packName("non-function-static"),
        statics: { Model: { sample: 42 } },
      }),
      "declares non-function statics.Model.sample",
    ],
    [
      "rejects a non-function prototype entry",
      () => ({
        name: packName("non-function-prototype"),
        prototype: { Model: { sample: "no" } },
      }),
      "declares non-function prototype.Model.sample",
    ],
  ];

  cases.forEach(([label, makePack, fragment]) => {
    it(label, () => {
      const error = thrown(() =>
        registerExtensionPack(makePack() as ExtensionPack)
      );
      expect(error).toBeInstanceOf(ExtensionError);
      expect(error).not.toBeInstanceOf(ExtensionConflictError);
      expect(error.name).toBe("ExtensionError");
      expect(error.code).toBe(400);
      expect(error.message.startsWith("[ExtensionError][400] ")).toBe(true);
      expect(error.message).toContain(fragment);
    });
  });
});

describe("extension pack registration", () => {
  it("records metadata only, never mutating targets, and resolves declared keys before install", () => {
    const name = packName("metadata-only");
    class TargetModel {}
    const hello = function hello() {
      return "hello";
    };
    const greet = function greet() {
      return "greet";
    };
    const pack: ExtensionPack = {
      name,
      statics: { Model: { hello } },
      prototype: { Model: { greet } },
    };

    const disposeTarget = track(
      registerExtensionTarget("Model", TargetModel)
    );
    const registration = track(registerExtensionPack(pack));

    expect(registration.name).toBe(name);
    expect(registration.pack).toBe(pack);
    expect(resolveExtension("Model", "static", "hello")).toBe(hello);
    expect(resolveExtension("Model", "prototype", "greet")).toBe(greet);
    expect(resolveExtension("Model", "static", "absent")).toBeUndefined();
    expect(
      resolveExtension(TargetModel, "static", "hello")
    ).toBeUndefined();
    expect(Object.getOwnPropertyDescriptor(TargetModel, "hello")).toBeUndefined();
    expect(
      Object.getOwnPropertyDescriptor(TargetModel.prototype, "greet")
    ).toBeUndefined();
    disposeTarget();
  });

  it("is idempotent by pack name for identical definitions and rejects same-name drift", () => {
    const name = packName("idempotent");
    const first = function first() {
      return 1;
    };
    const second = function second() {
      return 2;
    };
    const pack: ExtensionPack = {
      name,
      statics: { Model: { value: first } },
    };

    const registration = track(registerExtensionPack(pack));
    expect(registerExtensionPack(pack)).toBe(registration);
    expect(
      registerExtensionPack({
        name,
        statics: { Model: { value: first } },
      })
    ).toBe(registration);
    expect(resolveExtension("Model", "static", "value")).toBe(first);

    const error = thrown(() =>
      registerExtensionPack({
        name,
        statics: { Model: { value: second } },
      })
    );
    expect(error).toBeInstanceOf(ExtensionConflictError);
    expect(error).toBeInstanceOf(ExtensionError);
    expect(error.name).toBe("ExtensionConflictError");
    expect(error.code).toBe(409);
    expect(error.message.startsWith("[ExtensionConflictError][409] ")).toBe(
      true
    );
    expect(resolveExtension("Model", "static", "value")).toBe(first);
  });

  it("replaces a same-name registration only when the incoming pack overrides", () => {
    const name = packName("same-name-override");
    const first = function first() {
      return 1;
    };
    const second = function second() {
      return 2;
    };
    const third = function third() {
      return 3;
    };

    const original = track(
      registerExtensionPack({
        name,
        statics: { Model: { value: first } },
      })
    );
    const overridePack: ExtensionPack = {
      name,
      statics: { Model: { value: second } },
      onConflict: "override",
    };
    const replacement = track(registerExtensionPack(overridePack));

    expect(replacement).not.toBe(original);
    expect(replacement.pack).toBe(overridePack);
    expect(resolveExtension("Model", "static", "value")).toBe(second);

    expect(
      registerExtensionPack({
        name,
        statics: { Model: { value: second } },
        onConflict: "override",
      })
    ).toBe(replacement);

    original();
    expect(resolveExtension("Model", "static", "value")).toBe(second);

    const thirdRegistration = track(
      registerExtensionPack({
        name,
        statics: { Model: { value: third } },
        onConflict: "override",
      })
    );
    expect(thirdRegistration).not.toBe(replacement);
    expect(resolveExtension("Model", "static", "value")).toBe(third);
  });

  it("rejects duplicate slots inside one pack", () => {
    const name = packName("duplicate-slot");
    const fn = function duplicate() {
      return true;
    };
    const statics = { Model: { duplicate: fn } } as any;
    const originalEntries = Object.entries;
    const spy = jest.spyOn(Object, "entries").mockImplementation(((
      value: any
    ) => {
      if (value === statics) {
        return [
          ["Model", statics.Model],
          ["Model", statics.Model],
        ];
      }
      return originalEntries(value);
    }) as typeof Object.entries);

    try {
      const error = thrown(() =>
        registerExtensionPack({ name, statics } as ExtensionPack)
      );
      expect(error).toBeInstanceOf(ExtensionConflictError);
      expect(error.name).toBe("ExtensionConflictError");
      expect(error.code).toBe(409);
      expect(error.message).toContain("more than once");
    } finally {
      spy.mockRestore();
    }
    expect(
      resolveExtension("Model", "static", "duplicate")
    ).toBeUndefined();
  });

  it("rejects cross-pack slot conflicts unless the incoming pack overrides", () => {
    const first = function first() {
      return 1;
    };
    const second = function second() {
      return 2;
    };
    const owner = track(
      registerExtensionPack({
        name: packName("slot-owner"),
        statics: { Model: { slot: first } },
      })
    );

    const conflict = thrown(() =>
      registerExtensionPack({
        name: packName("slot-conflict"),
        statics: { Model: { slot: second } },
      })
    );
    expect(conflict).toBeInstanceOf(ExtensionConflictError);
    expect(conflict.code).toBe(409);
    expect(resolveExtension("Model", "static", "slot")).toBe(first);

    const overriding = track(
      registerExtensionPack({
        name: packName("slot-override"),
        statics: { Model: { slot: second } },
        onConflict: "override",
      })
    );
    expect(resolveExtension("Model", "static", "slot")).toBe(second);
    overriding();
    expect(resolveExtension("Model", "static", "slot")).toBe(first);
    owner();
    expect(resolveExtension("Model", "static", "slot")).toBeUndefined();
  });

  it("leaves no partial entries or reserved name when registration conflicts", () => {
    const taken = function taken() {
      return "taken";
    };
    const fresh = function fresh() {
      return "fresh";
    };
    const conflicting = function conflicting() {
      return "conflicting";
    };
    const name = packName("atomic-registration");

    const owner = track(
      registerExtensionPack({
        name: packName("atomic-owner"),
        statics: { Model: { taken } },
      })
    );

    const error = thrown(() =>
      registerExtensionPack({
        name,
        statics: { Model: { fresh, taken: conflicting } },
      })
    );
    expect(error).toBeInstanceOf(ExtensionConflictError);
    expect(resolveExtension("Model", "static", "fresh")).toBeUndefined();
    expect(resolveExtension("Model", "static", "taken")).toBe(taken);

    const retry = track(
      registerExtensionPack({
        name,
        statics: { Model: { fresh } },
      })
    );
    expect(retry.name).toBe(name);
    expect(resolveExtension("Model", "static", "fresh")).toBe(fresh);
    owner();
  });
});

describe("extension pack installation", () => {
  it("installs statics on the target and prototype methods on its prototype with key descriptors", () => {
    const name = packName("install-placement");
    class TargetModel {}
    class TargetMetadata {}
    const staticA = function staticA() {
      return "a";
    };
    const staticB = function staticB() {
      return "b";
    };
    const protoC = function protoC() {
      return "c";
    };
    const pack: ExtensionPack = {
      name,
      statics: {
        Model: { staticA },
        Metadata: { staticB },
      },
      prototype: {
        Model: { protoC },
      },
    };
    const registration = track(registerExtensionPack(pack));

    const installation = registration.install({
      Model: TargetModel,
      Metadata: TargetMetadata,
    });

    expect(installation.name).toBe(name);
    expect(installation.keys).toEqual([
      { target: "Model", kind: "static", key: "staticA" },
      { target: "Metadata", kind: "static", key: "staticB" },
      { target: "Model", kind: "prototype", key: "protoC" },
    ]);
    expect(TargetModel.staticA).toBe(staticA);
    expect(TargetMetadata.staticB).toBe(staticB);
    expect(TargetModel.prototype.protoC).toBe(protoC);
    expect(Object.getOwnPropertyDescriptor(TargetModel, "staticA")).toEqual({
      value: staticA,
      writable: true,
      enumerable: false,
      configurable: true,
    });
    expect(
      Object.getOwnPropertyDescriptor(TargetModel.prototype, "protoC")
    ).toEqual({
      value: protoC,
      writable: true,
      enumerable: false,
      configurable: true,
    });
    expect(resolveExtension(TargetModel, "static", "staticA")).toBe(staticA);
    expect(
      resolveExtension(TargetModel, "prototype", "protoC")
    ).toBe(protoC);

    track(installation.dispose);
  });

  it("returns the cached installation for repeated installs on the same targets", () => {
    const name = packName("install-idempotent");
    class TargetModel {}
    const value = function value() {
      return 1;
    };
    const registration = track(
      registerExtensionPack({
        name,
        statics: { Model: { value } },
      })
    );

    const first = registration.install({ Model: TargetModel });
    const staticDescriptor = Object.getOwnPropertyDescriptor(
      TargetModel,
      "value"
    );
    const second = registration.install({ Model: TargetModel });

    expect(second).toBe(first);
    expect(TargetModel.value).toBe(value);
    expect(Object.getOwnPropertyDescriptor(TargetModel, "value")).toEqual(
      staticDescriptor
    );
    expect(second.keys).toEqual([
      { target: "Model", kind: "static", key: "value" },
    ]);
    track(first.dispose);
  });

  it("installs separately per distinct target object and disposes only its own installation", () => {
    const name = packName("install-targets");
    class FirstTarget {}
    class SecondTarget {}
    const value = function value() {
      return 1;
    };
    const registration = track(
      registerExtensionPack({
        name,
        statics: { Model: { value } },
      })
    );

    const first = registration.install({ Model: FirstTarget });
    const second = registration.install({ Model: SecondTarget });

    expect(second).not.toBe(first);
    expect(FirstTarget.value).toBe(value);
    expect(SecondTarget.value).toBe(value);

    first.dispose();
    expect(FirstTarget.value).toBeUndefined();
    expect(resolveExtension(FirstTarget, "static", "value")).toBeUndefined();
    expect(SecondTarget.value).toBe(value);
    expect(resolveExtension(SecondTarget, "static", "value")).toBe(value);

    second.dispose();
    expect(SecondTarget.value).toBeUndefined();
    expect(resolveExtension(SecondTarget, "static", "value")).toBeUndefined();
    first.dispose();
  });

  it("throws a 400 ExtensionError when a required target is missing and installs nothing", () => {
    const name = packName("install-missing-target");
    class PresentTarget {}
    const present = function present() {
      return "present";
    };
    const missing = function missing() {
      return "missing";
    };
    const registration = track(
      registerExtensionPack({
        name,
        statics: {
          Model: { present },
          Metadata: { missing },
        },
      })
    );

    const error = expectError(
      () => registration.install({ Model: PresentTarget }),
      "ExtensionError",
      400,
      "requires target Metadata"
    );
    expect(error.message).toContain("static.missing");
    expect(Object.getOwnPropertyDescriptor(PresentTarget, "present")).toBeUndefined();
    expect(
      resolveExtension(PresentTarget, "static", "present")
    ).toBeUndefined();
  });

  it("rolls back earlier defines when a later define conflicts during install", () => {
    const name = packName("install-rollback");
    const free = function free() {
      return "free";
    };
    const taken = function taken() {
      return "new-taken";
    };
    const originalTaken = function originalTaken() {
      return "original-taken";
    };
    class TargetModel {}
    Object.defineProperty(TargetModel, "taken", {
      value: originalTaken,
      writable: true,
      enumerable: false,
      configurable: true,
    });
    const registration = track(
      registerExtensionPack({
        name,
        statics: {
          Model: { free, taken },
        },
      })
    );

    const error = expectError(
      () =>
        registration.install({
          Model: TargetModel,
        }),
      "ExtensionConflictError",
      409,
      "static taken"
    );
    expect(error.message).toContain("property already exists");
    expect(Object.getOwnPropertyDescriptor(TargetModel, "free")).toBeUndefined();
    expect(TargetModel.free).toBeUndefined();
    expect(resolveExtension(TargetModel, "static", "free")).toBeUndefined();
    expect(TargetModel.taken).toBe(originalTaken);
  });

  it("uses registered targets for no-argument install", () => {
    const name = packName("install-registered");
    class RegisteredModel {}
    const value = function value() {
      return 1;
    };
    track(registerExtensionTarget("Model", RegisteredModel));
    const registration = track(
      registerExtensionPack({
        name,
        statics: { Model: { value } },
      })
    );

    const installation = registration.install();

    expect(installation.keys).toEqual([
      { target: "Model", kind: "static", key: "value" },
    ]);
    expect(RegisteredModel.value).toBe(value);
    expect(resolveExtension(RegisteredModel, "static", "value")).toBe(value);
    track(installation.dispose);
  });

  it("merges registered targets with explicit targets and lets explicit targets override them", () => {
    const name = packName("install-explicit");
    class RegisteredModel {}
    class RegisteredMetadata {}
    class ExplicitModel {}
    class ExplicitMetadata {}
    const modelFn = function modelFn() {
      return "model";
    };
    const metadataFn = function metadataFn() {
      return "metadata";
    };
    track(registerExtensionTarget("Model", RegisteredModel));
    track(registerExtensionTarget("Metadata", RegisteredMetadata));
    const registration = track(
      registerExtensionPack({
        name,
        statics: {
          Model: { modelFn },
          Metadata: { metadataFn },
        },
      })
    );

    const merged = registration.install({ Metadata: ExplicitMetadata });
    expect(RegisteredModel.modelFn).toBe(modelFn);
    expect(RegisteredMetadata.metadataFn).toBeUndefined();
    expect(ExplicitMetadata.metadataFn).toBe(metadataFn);

    const overridden = registration.install({
      Model: ExplicitModel,
      Metadata: ExplicitMetadata,
    });
    expect(overridden).not.toBe(merged);
    expect(RegisteredModel.modelFn).toBe(modelFn);
    expect(ExplicitModel.modelFn).toBe(modelFn);
    expect(resolveExtension(ExplicitModel, "static", "modelFn")).toBe(modelFn);
    track(merged.dispose);
    track(overridden.dispose);
  });

  it("restores previous and removes registered targets when their disposers run", () => {
    const name = packName("install-target-disposer");
    class FirstModel {}
    class SecondModel {}
    const value = function value() {
      return 1;
    };
    const registration = track(
      registerExtensionPack({
        name,
        statics: { Model: { value } },
      })
    );

    const disposeFirst = track(
      registerExtensionTarget("Model", FirstModel)
    );
    const disposeSecond = track(
      registerExtensionTarget("Model", SecondModel)
    );

    const secondInstall = registration.install();
    expect(SecondModel.value).toBe(value);
    expect(resolveExtension(FirstModel, "static", "value")).toBeUndefined();

    disposeFirst();
    const beforeSecondDispose = registration.install();
    expect(beforeSecondDispose).toBe(secondInstall);
    expect(SecondModel.value).toBe(value);

    disposeSecond();
    expect(SecondModel.value).toBe(value);
    expect(resolveExtension(SecondModel, "static", "value")).toBe(value);

    const firstInstall = registration.install();
    expect(firstInstall).not.toBe(secondInstall);
    expect(FirstModel.value).toBe(value);

    disposeFirst();
    expect(firstInstall.keys).toEqual([
      { target: "Model", kind: "static", key: "value" },
    ]);
    expectError(
      () => registration.install(),
      "ExtensionError",
      400,
      "requires target Model"
    );
    track(secondInstall.dispose);
    track(firstInstall.dispose);
  });
});

describe("defineExtension", () => {
  it("installs static and prototype extensions with caching and resolves before and after dispose", () => {
    class TargetModel {}
    const staticFn = function staticFn() {
      return "static";
    };
    const prototypeFn = function prototypeFn() {
      return "prototype";
    };

    expect(
      resolveExtension(TargetModel, "static", "staticFn")
    ).toBeUndefined();
    const disposeStatic = track(
      defineExtension(TargetModel, "static", "staticFn", staticFn, {
        owner: "test-owner",
      })
    );
    expect(TargetModel.staticFn).toBe(staticFn);
    expect(resolveExtension(TargetModel, "static", "staticFn")).toBe(staticFn);
    expect(resolveExtension("Model", "static", "staticFn")).toBeUndefined();
    expect(
      Object.getOwnPropertyDescriptor(TargetModel, "staticFn")
    ).toEqual({
      value: staticFn,
      writable: true,
      enumerable: false,
      configurable: true,
    });

    const disposePrototype = track(
      defineExtension(TargetModel, "prototype", "prototypeFn", prototypeFn)
    );
    expect(TargetModel.prototype.prototypeFn).toBe(prototypeFn);
    expect(
      resolveExtension(TargetModel, "prototype", "prototypeFn")
    ).toBe(prototypeFn);

    disposeStatic();
    expect(TargetModel.staticFn).toBeUndefined();
    expect("staticFn" in TargetModel).toBe(false);
    expect(
      resolveExtension(TargetModel, "static", "staticFn")
    ).toBeUndefined();

    disposePrototype();
    expect(TargetModel.prototype.prototypeFn).toBeUndefined();
    expect(
      resolveExtension(TargetModel, "prototype", "prototypeFn")
    ).toBeUndefined();
  });

  it("supports enumerable and owner options", () => {
    class TargetModel {}
    const hidden = function hidden() {
      return "hidden";
    };
    const visible = function visible() {
      return "visible";
    };

    const disposeHidden = track(
      defineExtension(TargetModel, "static", "hidden", hidden, {
        owner: "owner-a",
      })
    );
    const disposeVisible = track(
      defineExtension(TargetModel, "static", "visible", visible, {
        owner: "owner-b",
        enumerable: true,
      })
    );

    expect(Object.getOwnPropertyDescriptor(TargetModel, "hidden")?.enumerable).toBe(
      false
    );
    expect(
      Object.getOwnPropertyDescriptor(TargetModel, "visible")?.enumerable
    ).toBe(true);
    expect(Object.keys(TargetModel)).toContain("visible");
    expect(Object.keys(TargetModel)).not.toContain("hidden");

    const error = expectError(
      () =>
        defineExtension(
          TargetModel,
          "static",
          "hidden",
          function other() {
            return "other";
          }
        ),
      "ExtensionConflictError",
      409,
      "already defined by owner-a"
    );
    expect(error.message).toContain("static hidden");
    disposeHidden();
    disposeVisible();
  });

  it("is idempotent for the same function and returns the existing disposer", () => {
    class TargetModel {}
    const fn = function idempotent() {
      return 1;
    };
    const first = track(
      defineExtension(TargetModel, "static", "idempotent", fn)
    );
    const second = defineExtension(TargetModel, "static", "idempotent", fn);

    expect(second).toBe(first);
    expect(TargetModel.idempotent).toBe(fn);
    second();
    expect(TargetModel.idempotent).toBeUndefined();
    expect(resolveExtension(TargetModel, "static", "idempotent")).toBeUndefined();
    first();
  });

  it("rejects conflicts with an existing installed extension", () => {
    class TargetModel {}
    const first = function first() {
      return 1;
    };
    const second = function second() {
      return 2;
    };
    const dispose = track(
      defineExtension(TargetModel, "static", "conflict", first, {
        owner: "first-owner",
      })
    );

    const error = expectError(
      () =>
        defineExtension(TargetModel, "static", "conflict", second, {
          owner: "second-owner",
        }),
      "ExtensionConflictError",
      409,
      "already defined by first-owner"
    );
    expect(error.message).toContain("static conflict");
    expect(TargetModel.conflict).toBe(first);
    expect(resolveExtension(TargetModel, "static", "conflict")).toBe(first);
    dispose();
  });

  it("rejects conflicts with a pre-existing own property and restores its descriptor on override dispose", () => {
    class TargetModel {}
    const original = function original() {
      return "original";
    };
    const replacement = function replacement() {
      return "replacement";
    };
    Object.defineProperty(TargetModel, "existing", {
      value: original,
      writable: false,
      enumerable: true,
      configurable: true,
    });
    const originalDescriptor = Object.getOwnPropertyDescriptor(
      TargetModel,
      "existing"
    );

    const error = expectError(
      () =>
        defineExtension(TargetModel, "static", "existing", replacement),
      "ExtensionConflictError",
      409,
      "property already exists on target"
    );
    expect(error.message).toContain("static existing");
    expect(TargetModel.existing).toBe(original);

    const dispose = track(
      defineExtension(TargetModel, "static", "existing", replacement, {
        onConflict: "override",
      })
    );
    expect(TargetModel.existing).toBe(replacement);
    expect(resolveExtension(TargetModel, "static", "existing")).toBe(
      replacement
    );
    dispose();
    expect(Object.getOwnPropertyDescriptor(TargetModel, "existing")).toEqual(
      originalDescriptor
    );
    expect(TargetModel.existing).toBe(original);
    expect(
      resolveExtension(TargetModel, "static", "existing")
    ).toBeUndefined();
  });

  it("rejects conflicts with inherited properties and restores inheritance on override dispose", () => {
    class BaseModel {
      static inherited() {
        return "base";
      }
    }
    class SubModel extends BaseModel {}
    const baseImpl = BaseModel.inherited;
    const override = function override() {
      return "override";
    };

    expect(
      Object.getOwnPropertyDescriptor(SubModel, "inherited")
    ).toBeUndefined();
    const error = expectError(
      () => defineExtension(SubModel, "static", "inherited", override),
      "ExtensionConflictError",
      409,
      "property already exists on target"
    );
    expect(error.message).toContain("static inherited");
    expect(SubModel.inherited).toBe(baseImpl);

    const dispose = track(
      defineExtension(SubModel, "static", "inherited", override, {
        onConflict: "override",
      })
    );
    expect(SubModel.inherited).toBe(override);
    expect(BaseModel.inherited).toBe(baseImpl);
    expect(Object.getOwnPropertyDescriptor(SubModel, "inherited")).toEqual({
      value: override,
      writable: true,
      enumerable: false,
      configurable: true,
    });
    dispose();
    expect(
      Object.getOwnPropertyDescriptor(SubModel, "inherited")
    ).toBeUndefined();
    expect(SubModel.inherited).toBe(baseImpl);
    expect(
      resolveExtension(SubModel, "static", "inherited")
    ).toBeUndefined();
  });

  it("restores the previous installed extension on override dispose and keeps disposers idempotent", () => {
    class TargetModel {}
    const first = function first() {
      return 1;
    };
    const second = function second() {
      return 2;
    };
    const disposeFirst = track(
      defineExtension(TargetModel, "static", "chain", first, {
        owner: "one",
      })
    );
    const disposeSecond = track(
      defineExtension(TargetModel, "static", "chain", second, {
        owner: "two",
        onConflict: "override",
      })
    );

    expect(TargetModel.chain).toBe(second);
    expect(resolveExtension(TargetModel, "static", "chain")).toBe(second);

    disposeSecond();
    disposeSecond();
    expect(TargetModel.chain).toBe(first);
    expect(resolveExtension(TargetModel, "static", "chain")).toBe(first);

    disposeFirst();
    disposeFirst();
    expect(TargetModel.chain).toBeUndefined();
    expect("chain" in TargetModel).toBe(false);
    expect(resolveExtension(TargetModel, "static", "chain")).toBeUndefined();
  });

  it("skips inactive predecessors when resolving override disposal", () => {
    class TargetModel {}
    const inactive = function inactive() {
      return "inactive";
    };
    const active = function active() {
      return "active";
    };
    const disposeInactive = track(
      defineExtension(TargetModel, "static", "lazy", inactive, {
        isActive: () => false,
      })
    );
    const disposeActive = track(
      defineExtension(TargetModel, "static", "lazy", active)
    );

    expect(TargetModel.lazy).toBe(active);
    expect(resolveExtension(TargetModel, "static", "lazy")).toBe(active);
    disposeActive();
    expect(TargetModel.lazy).toBeUndefined();
    expect(resolveExtension(TargetModel, "static", "lazy")).toBeUndefined();
    disposeInactive();
  });

  it("validates kind, target, key, function and prototype availability", () => {
    class TargetModel {}
    const fn = function fn() {
      return 1;
    };

    expectError(
      () =>
        defineExtension(
          TargetModel,
          "instance" as any,
          "key",
          fn
        ),
      "ExtensionError",
      400,
      "Invalid extension kind"
    );
    expectError(
      () => defineExtension(null as any, "static", "key", fn),
      "ExtensionError",
      400,
      "target must be an object or constructor"
    );
    expectError(
      () => defineExtension(TargetModel, "static", "", fn),
      "ExtensionError",
      400,
      "key must be a non-empty string"
    );
    expectError(
      () => defineExtension(TargetModel, "static", "key", "nope" as any),
      "ExtensionError",
      400,
      "must be a function"
    );
    expectError(
      () => defineExtension({}, "prototype", "key", fn),
      "ExtensionError",
      400,
      "has no prototype"
    );
  });
});

describe("extension registration disposal", () => {
  it("treats calling a registration and calling dispose as equivalent disposers", () => {
    const callableName = packName("callable-disposer");
    const disposeName = packName("dispose-disposer");
    const first = function first() {
      return 1;
    };
    const second = function second() {
      return 2;
    };
    const callable = track(
      registerExtensionPack({
        name: callableName,
        statics: { Model: { callableValue: first } },
      })
    );
    const disposable = track(
      registerExtensionPack({
        name: disposeName,
        statics: { Model: { disposeValue: first } },
      })
    );

    callable();
    callable();
    expect(
      resolveExtension("Model", "static", "callableValue")
    ).toBeUndefined();

    const callableReplacement = track(
      registerExtensionPack({
        name: callableName,
        statics: { Model: { callableValue: second } },
      })
    );
    expect(callableReplacement.name).toBe(callableName);
    expect(
      resolveExtension("Model", "static", "callableValue")
    ).toBe(second);

    disposable.dispose();
    disposable.dispose();
    expect(
      resolveExtension("Model", "static", "disposeValue")
    ).toBeUndefined();
    const disposeReplacement = track(
      registerExtensionPack({
        name: disposeName,
        statics: { Model: { disposeValue: second } },
      })
    );
    expect(disposeReplacement.name).toBe(disposeName);
    expect(
      resolveExtension("Model", "static", "disposeValue")
    ).toBe(second);
  });

  it("removes table entries and restores the overridden entry", () => {
    const first = function first() {
      return 1;
    };
    const second = function second() {
      return 2;
    };
    const original = track(
      registerExtensionPack({
        name: packName("restore-original"),
        statics: { Model: { slot: first } },
      })
    );
    const override = track(
      registerExtensionPack({
        name: packName("restore-override"),
        statics: { Model: { slot: second } },
        onConflict: "override",
      })
    );

    expect(resolveExtension("Model", "static", "slot")).toBe(second);
    override.dispose();
    expect(resolveExtension("Model", "static", "slot")).toBe(first);
    original.dispose();
    expect(resolveExtension("Model", "static", "slot")).toBeUndefined();
  });

  it("does not resurrect a disposed pack when packs are disposed out of order", () => {
    const first = function first() {
      return 1;
    };
    const second = function second() {
      return 2;
    };
    const originalName = packName("out-of-order-original");
    const overrideName = packName("out-of-order-override");
    const original = registerExtensionPack({
      name: originalName,
      statics: { Model: { slot: first } },
    });
    const override = registerExtensionPack({
      name: overrideName,
      statics: { Model: { slot: second } },
      onConflict: "override",
    });

    original.dispose();
    expect(resolveExtension("Model", "static", "slot")).toBe(second);
    override.dispose();
    expect(resolveExtension("Model", "static", "slot")).toBeUndefined();

    const reRegistered = track(
      registerExtensionPack({
        name: originalName,
        statics: { Model: { slot: first } },
      })
    );
    expect(reRegistered.name).toBe(originalName);
    expect(resolveExtension("Model", "static", "slot")).toBe(first);
  });

  it("removes installed extensions when the registration is disposed", () => {
    const name = packName("dispose-installed");
    class TargetModel {}
    const value = function value() {
      return 1;
    };
    const registration = track(
      registerExtensionPack({
        name,
        statics: { Model: { value } },
      })
    );
    const installation = registration.install({ Model: TargetModel });

    expect(TargetModel.value).toBe(value);
    expect(resolveExtension(TargetModel, "static", "value")).toBe(value);

    registration.dispose();

    expect(TargetModel.value).toBeUndefined();
    expect("value" in TargetModel).toBe(false);
    expect(resolveExtension(TargetModel, "static", "value")).toBeUndefined();
    expect(() => installation.dispose()).not.toThrow();
    expectError(
      () => registration.install({ Model: TargetModel }),
      "ExtensionError",
      500,
      "has been disposed"
    );
  });

  it("restores overridden target descriptors when an installed registration is disposed", () => {
    const original = function original() {
      return "original";
    };
    const replacement = function replacement() {
      return "replacement";
    };
    class TargetModel {}
    Object.defineProperty(TargetModel, "value", {
      value: original,
      writable: false,
      enumerable: true,
      configurable: true,
    });
    const originalDescriptor = Object.getOwnPropertyDescriptor(
      TargetModel,
      "value"
    );
    const registration = track(
      registerExtensionPack({
        name: packName("dispose-installed-override"),
        statics: { Model: { value: replacement } },
        onConflict: "override",
      })
    );
    const installation = registration.install({ Model: TargetModel });

    expect(TargetModel.value).toBe(replacement);
    expect(resolveExtension(TargetModel, "static", "value")).toBe(replacement);

    registration();
    expect(TargetModel.value).toBe(original);
    expect(Object.getOwnPropertyDescriptor(TargetModel, "value")).toEqual(
      originalDescriptor
    );
    expect(resolveExtension(TargetModel, "static", "value")).toBeUndefined();
    installation.dispose();
  });
});

describe("registry import-order stability", () => {
  const fnA = function packA() {
    return "A";
  };
  const fnB = function packB() {
    return "B";
  };

  function runDistinctOrder(
    order: Array<"a" | "b">
  ): Record<string, boolean | number> {
    const nameA = packName("distinct-a");
    const nameB = packName("distinct-b");
    class TargetModel {}
    const packs: Record<"a" | "b", ExtensionPack> = {
      a: {
        name: nameA,
        statics: { Model: { alpha: fnA } },
        prototype: { Model: { protoAlpha: fnA } },
      },
      b: {
        name: nameB,
        statics: { Model: { beta: fnB } },
        prototype: { Model: { protoBeta: fnB } },
      },
    };
    const registrations = new Map<"a" | "b", ExtensionRegistration>();
    for (const id of order) {
      registrations.set(id, track(registerExtensionPack(packs[id])));
    }
    const installationA = registrations
      .get("a")!
      .install({ Model: TargetModel });
    const installationB = registrations
      .get("b")!
      .install({ Model: TargetModel });
    track(installationA.dispose);
    track(installationB.dispose);
    const result = {
      alphaStatic: resolveExtension("Model", "static", "alpha") === fnA,
      betaStatic: resolveExtension("Model", "static", "beta") === fnB,
      alphaPrototype:
        resolveExtension("Model", "prototype", "protoAlpha") === fnA,
      betaPrototype:
        resolveExtension("Model", "prototype", "protoBeta") === fnB,
      alphaInstalled: TargetModel.alpha === fnA,
      betaInstalled: TargetModel.beta === fnB,
      alphaPrototypeInstalled: TargetModel.prototype.protoAlpha === fnA,
      betaPrototypeInstalled: TargetModel.prototype.protoBeta === fnB,
      alphaKeys: installationA.keys.length,
      betaKeys: installationB.keys.length,
    };
    installationA.dispose();
    installationB.dispose();
    registrations.get("a")!.dispose();
    registrations.get("b")!.dispose();
    return result;
  }

  it("resolves and installs distinct packs regardless of registration order", () => {
    const forward = runDistinctOrder(["a", "b"]);
    const reverse = runDistinctOrder(["b", "a"]);
    expect(forward).toEqual({
      alphaStatic: true,
      betaStatic: true,
      alphaPrototype: true,
      betaPrototype: true,
      alphaInstalled: true,
      betaInstalled: true,
      alphaPrototypeInstalled: true,
      betaPrototypeInstalled: true,
      alphaKeys: 2,
      betaKeys: 2,
    });
    expect(reverse).toEqual(forward);
  });

  function runConflictOrder(
    order: ["a", "b"] | ["b", "a"]
  ): Record<string, unknown> {
    const first = order[0] === "a" ? fnA : fnB;
    const second = order[1] === "a" ? fnA : fnB;
    const firstName = packName(`conflict-${order[0]}-first`);
    const secondName = packName(`conflict-${order[1]}-first`);
    const winner = track(
      registerExtensionPack({
        name: firstName,
        statics: { Model: { slot: first } },
      })
    );
    const error = thrown(() =>
      registerExtensionPack({
        name: secondName,
        statics: { Model: { slot: second } },
      })
    );
    const result = {
      isConflict: error instanceof ExtensionConflictError,
      isExtension: error instanceof ExtensionError,
      name: error.name,
      code: error.code,
      winnerPreserved:
        resolveExtension("Model", "static", "slot") === first,
      loserAbsent: resolveExtension("Model", "static", "slot") !== second,
    };
    winner();
    return result;
  }

  it("fails conflicting packs regardless of registration order", () => {
    const forward = runConflictOrder(["a", "b"]);
    const reverse = runConflictOrder(["b", "a"]);
    expect(forward).toEqual({
      isConflict: true,
      isExtension: true,
      name: "ExtensionConflictError",
      code: 409,
      winnerPreserved: true,
      loserAbsent: true,
    });
    expect(reverse).toEqual(forward);
  });

  function runOverrideOrder(
    order: Array<"a" | "b">
  ): Record<string, string> {
    const nameA = packName("override-order-a");
    const nameB = packName("override-order-b");
    const packs: Record<"a" | "b", ExtensionPack> = {
      a: {
        name: nameA,
        statics: { Model: { slot: fnA } },
        onConflict: "override",
      },
      b: {
        name: nameB,
        statics: { Model: { slot: fnB } },
        onConflict: "override",
      },
    };
    const registrations = order.map((id) =>
      track(registerExtensionPack(packs[id]))
    );
    const resolved = resolveExtension("Model", "static", "slot");
    const result = {
      resolvedOwner: resolved === fnA ? "a" : resolved === fnB ? "b" : "none",
      lastRegistered: order[order.length - 1],
    };
    for (const registration of [...registrations].reverse()) {
      registration.dispose();
    }
    return result;
  }

  it("resolves a pack overriding another to the last registered owner regardless of order", () => {
    expect(runOverrideOrder(["a", "b"])).toEqual({
      resolvedOwner: "b",
      lastRegistered: "b",
    });
    expect(runOverrideOrder(["b", "a"])).toEqual({
      resolvedOwner: "a",
      lastRegistered: "a",
    });
  });
});

describe("extension registry reserved key hardening (F1)", () => {
  const fn = function reservedFn() {
    return "reserved";
  };

  for (const kind of ["static", "prototype"] as const) {
    const field = kind === "static" ? "statics" : "prototype";
    for (const policy of ["reject", "override"] as const) {
      it(`registerExtensionPack rejects reserved ${kind} keys for onConflict ${policy}`, () => {
        class TargetModel {}
        const snapshot = snapshotReservedDescriptors(TargetModel);
        for (const key of RESERVED_EXTENSION_NAMES) {
          const pack = {
            name: packName(`reserved-pack-${kind}-${policy}-${key}`),
            onConflict: policy,
            [field]: { Model: { [key]: fn } },
          } as unknown as ExtensionPack;
          const error = thrown(() => registerExtensionPack(pack));
          expect(error).toBeInstanceOf(ExtensionError);
          expect(error).not.toBeInstanceOf(ExtensionConflictError);
          expect(error.name).toBe("ExtensionError");
          expect(error.code).toBe(400);
          expect(error.message.startsWith("[ExtensionError][400] ")).toBe(true);
          expect(error.message).toContain("reserved");
          expect(error.message).toContain(key);
          expect(resolveExtension("Model", kind, key)).toBeUndefined();
        }
        expectReservedDescriptorsUnchanged(TargetModel, snapshot);
      });

      it(`defineExtension rejects reserved ${kind} keys for onConflict ${policy}`, () => {
        class TargetModel {}
        const snapshot = snapshotReservedDescriptors(TargetModel);
        for (const key of RESERVED_EXTENSION_NAMES) {
          const error = thrown(() =>
            defineExtension(TargetModel, kind, key, fn, {
              onConflict: policy,
            })
          );
          expect(error).toBeInstanceOf(ExtensionError);
          expect(error).not.toBeInstanceOf(ExtensionConflictError);
          expect(error.name).toBe("ExtensionError");
          expect(error.code).toBe(400);
          expect(error.message.startsWith("[ExtensionError][400] ")).toBe(true);
          expect(error.message).toContain("reserved");
          expect(error.message).toContain(key);
          expect(resolveExtension(TargetModel, kind, key)).toBeUndefined();
        }
        expectReservedDescriptorsUnchanged(TargetModel, snapshot);
      });
    }
  }

  it("rejects JSON.parse-own reserved keys and targets in pack registration", () => {
    class TargetModel {}
    const snapshot = snapshotReservedDescriptors(TargetModel);
    for (const kind of ["static", "prototype"] as const) {
      const field = kind === "static" ? "statics" : "prototype";
      for (const policy of ["reject", "override"] as const) {
        const parsedKey = JSON.parse(
          `{"name":"${packName("json-reserved-key")}","onConflict":"${policy}","${field}":{"Model":{"__proto__":"fn"}}}`
        );
        expect(
          Object.prototype.hasOwnProperty.call(
            parsedKey[field].Model,
            "__proto__"
          )
        ).toBe(true);
        const keyError = thrown(() => registerExtensionPack(parsedKey));
        expect(keyError).toBeInstanceOf(ExtensionError);
        expect(keyError).not.toBeInstanceOf(ExtensionConflictError);
        expect(keyError.name).toBe("ExtensionError");
        expect(keyError.code).toBe(400);
        expect(keyError.message).toContain("reserved");
        expect(keyError.message).toContain("__proto__");

        const parsedTarget = JSON.parse(
          `{"name":"${packName("json-reserved-target")}","onConflict":"${policy}","${field}":{"__proto__":{"sample":"fn"}}}`
        );
        expect(
          Object.prototype.hasOwnProperty.call(
            parsedTarget[field],
            "__proto__"
          )
        ).toBe(true);
        const targetError = thrown(() => registerExtensionPack(parsedTarget));
        expect(targetError).toBeInstanceOf(ExtensionError);
        expect(targetError).not.toBeInstanceOf(ExtensionConflictError);
        expect(targetError.name).toBe("ExtensionError");
        expect(targetError.code).toBe(400);
        expect(targetError.message).toContain("reserved");
        expect(targetError.message).toContain("__proto__");
      }
    }
    expectReservedDescriptorsUnchanged(TargetModel, snapshot);
  });

  it("rejects reserved target names declared by packs", () => {
    class TargetModel {}
    const snapshot = snapshotReservedDescriptors(TargetModel);
    for (const kind of ["static", "prototype"] as const) {
      const field = kind === "static" ? "statics" : "prototype";
      for (const policy of ["reject", "override"] as const) {
        for (const target of RESERVED_EXTENSION_NAMES) {
          const pack = {
            name: packName(`reserved-target-${kind}-${policy}-${target}`),
            onConflict: policy,
            [field]: { [target]: { sample: fn } },
          } as unknown as ExtensionPack;
          const error = thrown(() => registerExtensionPack(pack));
          expect(error).toBeInstanceOf(ExtensionError);
          expect(error).not.toBeInstanceOf(ExtensionConflictError);
          expect(error.name).toBe("ExtensionError");
          expect(error.code).toBe(400);
          expect(error.message).toContain("reserved");
          expect(error.message).toContain(target);
        }
      }
    }
    expectReservedDescriptorsUnchanged(TargetModel, snapshot);
  });
});

describe("extension registry reserved target hardening (F1)", () => {
  const fn = function marker() {
    return "marker";
  };

  it("rejects reserved target names passed to install and admits no hidden target", () => {
    class TargetModel {}
    const targetObject = { existing: "value" } as Record<string, unknown>;
    const snapshot = snapshotReservedDescriptors(TargetModel);
    const targetProto = Object.getPrototypeOf(targetObject);
    const targetKeys = Object.keys(targetObject);
    const targetObjProto = Object.getOwnPropertyDescriptor(
      targetObject,
      "__proto__"
    );
    const registration = track(
      registerExtensionPack({
        name: packName("install-reserved-target"),
        statics: { Model: { marker: fn } },
      })
    );

    for (const targetName of RESERVED_EXTENSION_NAMES) {
      const targets = { [targetName]: targetObject } as any;
      const error = thrown(() => registration.install(targets));
      expect(error).toBeInstanceOf(ExtensionError);
      expect(error).not.toBeInstanceOf(ExtensionConflictError);
      expect(error.name).toBe("ExtensionError");
      expect(error.code).toBe(400);
      expect(error.message).toContain("reserved");
      expect(error.message).toContain(targetName);
      expect(Object.keys(targetObject)).toEqual(targetKeys);
      expect(Object.getPrototypeOf(targetObject)).toBe(targetProto);
      expect(
        Object.getOwnPropertyDescriptor(targetObject, "__proto__")
      ).toEqual(targetObjProto);
    }

    expect(TargetModel.marker).toBeUndefined();
    expect(resolveExtension(TargetModel, "static", "marker")).toBeUndefined();
    expect(
      resolveExtension("__proto__" as any, "static", "marker")
    ).toBeUndefined();
    expectError(
      () => registration.install(),
      "ExtensionError",
      400,
      "requires target Model"
    );
    expectReservedDescriptorsUnchanged(TargetModel, snapshot);
    expect(({} as any).polluted).toBeUndefined();
    expect(Object.getPrototypeOf({})).toBe(Object.prototype);
  });

  it("rejects reserved target names in registerExtensionTarget and admits no hidden target", () => {
    class TargetModel {}
    const targetObject = { existing: "value" } as Record<string, unknown>;
    const snapshot = snapshotReservedDescriptors(TargetModel);
    const targetProto = Object.getPrototypeOf(targetObject);
    const targetKeys = Object.keys(targetObject);
    const targetObjProto = Object.getOwnPropertyDescriptor(
      targetObject,
      "__proto__"
    );
    const registration = track(
      registerExtensionPack({
        name: packName("register-reserved-target"),
        statics: { Model: { marker: fn } },
      })
    );

    for (const targetName of RESERVED_EXTENSION_NAMES) {
      const error = thrown(() =>
        registerExtensionTarget(targetName as any, targetObject)
      );
      expect(error).toBeInstanceOf(ExtensionError);
      expect(error).not.toBeInstanceOf(ExtensionConflictError);
      expect(error.name).toBe("ExtensionError");
      expect(error.code).toBe(400);
      expect(error.message).toContain("reserved");
      expect(error.message).toContain(targetName);
      expect(Object.keys(targetObject)).toEqual(targetKeys);
      expect(Object.getPrototypeOf(targetObject)).toBe(targetProto);
      expect(
        Object.getOwnPropertyDescriptor(targetObject, "__proto__")
      ).toEqual(targetObjProto);
    }

    expect(
      resolveExtension("__proto__" as any, "static", "marker")
    ).toBeUndefined();
    expectError(
      () => registration.install(),
      "ExtensionError",
      400,
      "requires target Model"
    );
    expectReservedDescriptorsUnchanged(TargetModel, snapshot);
  });
});

describe("extension registry ownership atomicity (F2)", () => {
  it("keeps pack A active after an overriding pack B defines the same key and function", () => {
    const shared = function shared() {
      return "shared";
    };
    class TargetModel {}
    const regA = track(
      registerExtensionPack({
        name: packName("ownership-pack-a"),
        statics: { Model: { k: shared } },
      })
    );
    const regB = track(
      registerExtensionPack({
        name: packName("ownership-pack-b"),
        statics: { Model: { k: shared } },
        onConflict: "override",
      })
    );

    const installationA = regA.install({ Model: TargetModel });
    track(installationA.dispose);
    const installationB = regB.install({ Model: TargetModel });
    track(installationB.dispose);

    expect(installationB).not.toBe(installationA);
    expect(installationB.dispose).not.toBe(installationA.dispose);
    expect(TargetModel.k).toBe(shared);
    expect(resolveExtension(TargetModel, "static", "k")).toBe(shared);

    installationB.dispose();
    expect(TargetModel.k).toBe(shared);
    expect(resolveExtension(TargetModel, "static", "k")).toBe(shared);

    installationA.dispose();
    expect(Object.getOwnPropertyDescriptor(TargetModel, "k")).toBeUndefined();
    expect("k" in TargetModel).toBe(false);
    expect(resolveExtension(TargetModel, "static", "k")).toBeUndefined();
  });

  it("restores pack A when an overriding pack install rolls back after defining the same key", () => {
    const shared = function shared() {
      return "shared";
    };
    const later = function later() {
      return "later";
    };
    const target: Record<string, unknown> = {};
    const regA = track(
      registerExtensionPack({
        name: packName("ownership-rollback-a"),
        statics: { Model: { k: shared } },
      })
    );
    const regB = track(
      registerExtensionPack({
        name: packName("ownership-rollback-b"),
        onConflict: "override",
        statics: { Model: { k: shared } },
        prototype: { Model: { later } },
      })
    );

    const installationA = regA.install({ Model: target });
    track(installationA.dispose);
    expect(target.k).toBe(shared);
    expect(resolveExtension(target, "static", "k")).toBe(shared);

    const error = expectError(
      () => regB.install({ Model: target }),
      "ExtensionError",
      400,
      "has no prototype"
    );
    expect(error.message).toContain("later");

    expect(target.k).toBe(shared);
    expect(resolveExtension(target, "static", "k")).toBe(shared);
    expect("later" in target).toBe(false);
    expect((target as any).prototype).toBeUndefined();

    installationA.dispose();
    expect(Object.getOwnPropertyDescriptor(target, "k")).toBeUndefined();
    expect(resolveExtension(target, "static", "k")).toBeUndefined();
  });

  it("keeps the previous owner's direct definition active after an overriding same-function define is disposed", () => {
    const shared = function shared() {
      return "shared";
    };
    class TargetModel {}
    const disposeA = track(
      defineExtension(TargetModel, "static", "sameFn", shared, { owner: "A" })
    );

    const conflict = expectError(
      () =>
        defineExtension(TargetModel, "static", "sameFn", shared, {
          owner: "B",
        }),
      "ExtensionConflictError",
      409,
      "already defined by A"
    );
    expect(conflict).toBeInstanceOf(ExtensionConflictError);
    expect(TargetModel.sameFn).toBe(shared);
    expect(resolveExtension(TargetModel, "static", "sameFn")).toBe(shared);

    const disposeB = defineExtension(
      TargetModel,
      "static",
      "sameFn",
      shared,
      { owner: "B", onConflict: "override" }
    );
    track(disposeB);
    expect(disposeB).not.toBe(disposeA);
    expect(TargetModel.sameFn).toBe(shared);
    expect(resolveExtension(TargetModel, "static", "sameFn")).toBe(shared);

    disposeB();
    expect(TargetModel.sameFn).toBe(shared);
    expect(resolveExtension(TargetModel, "static", "sameFn")).toBe(shared);

    disposeA();
    expect(
      Object.getOwnPropertyDescriptor(TargetModel, "sameFn")
    ).toBeUndefined();
    expect("sameFn" in TargetModel).toBe(false);
    expect(resolveExtension(TargetModel, "static", "sameFn")).toBeUndefined();
  });

  it("keeps the previous same-name registration active when an overriding pack has duplicate slots", () => {
    const originalFn = function originalFn() {
      return "original";
    };
    const replacementFn = function replacementFn() {
      return "replacement";
    };
    const name = packName("same-name-duplicate-slots");
    class TargetModel {}
    const original = track(
      registerExtensionPack({
        name,
        statics: { Model: { value: originalFn } },
      })
    );
    const installation = original.install({ Model: TargetModel });
    track(installation.dispose);

    const statics = { Model: { value: replacementFn } } as any;
    const originalEntries = Object.entries;
    const spy = jest.spyOn(Object, "entries").mockImplementation(((
      value: any
    ) => {
      if (value === statics) {
        return [
          ["Model", statics.Model],
          ["Model", statics.Model],
        ];
      }
      return originalEntries(value);
    }) as typeof Object.entries);

    let error: any;
    try {
      error = thrown(() =>
        registerExtensionPack({
          name,
          onConflict: "override",
          statics,
        } as ExtensionPack)
      );
    } finally {
      spy.mockRestore();
    }

    expect(error).toBeInstanceOf(ExtensionConflictError);
    expect(error).toBeInstanceOf(ExtensionError);
    expect(error.name).toBe("ExtensionConflictError");
    expect(error.code).toBe(409);
    expect(error.message).toContain("more than once");

    expect(TargetModel.value).toBe(originalFn);
    expect(resolveExtension(TargetModel, "static", "value")).toBe(originalFn);
    expect(resolveExtension("Model", "static", "value")).toBe(originalFn);

    original.dispose();
    expect(
      Object.getOwnPropertyDescriptor(TargetModel, "value")
    ).toBeUndefined();
    expect(TargetModel.value).toBeUndefined();
    expect(resolveExtension(TargetModel, "static", "value")).toBeUndefined();
    expect(resolveExtension("Model", "static", "value")).toBeUndefined();
  });

  it("keeps the previous same-name registration active when an overriding pack fails member validation", () => {
    const originalFn = function originalFn() {
      return "original";
    };
    const replacementFn = function replacementFn() {
      return "replacement";
    };
    const name = packName("same-name-invalid-member");
    class TargetModel {}
    const original = track(
      registerExtensionPack({
        name,
        statics: { Model: { value: originalFn } },
      })
    );
    const installation = original.install({ Model: TargetModel });
    track(installation.dispose);

    const error = thrown(() =>
      registerExtensionPack({
        name,
        onConflict: "override",
        statics: { Model: { value: replacementFn, bad: 42 } },
      } as any)
    );
    expect(error).toBeInstanceOf(ExtensionError);
    expect(error).not.toBeInstanceOf(ExtensionConflictError);
    expect(error.name).toBe("ExtensionError");
    expect(error.code).toBe(400);
    expect(error.message).toContain("non-function");

    expect(TargetModel.value).toBe(originalFn);
    expect(resolveExtension(TargetModel, "static", "value")).toBe(originalFn);
    expect(resolveExtension("Model", "static", "value")).toBe(originalFn);
    expect(resolveExtension("Model", "static", "bad")).toBeUndefined();

    original.dispose();
    expect(
      Object.getOwnPropertyDescriptor(TargetModel, "value")
    ).toBeUndefined();
    expect(TargetModel.value).toBeUndefined();
    expect(resolveExtension(TargetModel, "static", "value")).toBeUndefined();
    expect(resolveExtension("Model", "static", "value")).toBeUndefined();
  });
});
