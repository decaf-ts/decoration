import { it } from "@decaf-ts/for-testing";
import {
  ExtensionConflictError,
  ExtensionError,
  ExtensionPack,
  registerExtensionPack,
  registerExtensionTarget,
  resolveExtension,
} from "../../src";

const disposers: Array<() => void> = [];
let sequence = 0;

type Kind = "static" | "prototype";

function track<T extends () => void>(disposer: T): T {
  disposers.push(disposer);
  return disposer;
}

function packName(label: string): string {
  sequence += 1;
  return `extension-registry-snapshot-${label}-${sequence}`;
}

function thrown(fn: () => unknown): any {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("Expected function to throw");
}

function expectValidationError(error: any, fragment: string): void {
  expect(error).toBeInstanceOf(ExtensionError);
  expect(error).not.toBeInstanceOf(ExtensionConflictError);
  expect(error.name).toBe("ExtensionError");
  expect(error.code).toBe(400);
  expect(error.message.startsWith("[ExtensionError][400] ")).toBe(true);
  expect(error.message).toContain(fragment);
}

function fieldFor(kind: Kind): "statics" | "prototype" {
  return kind === "static" ? "statics" : "prototype";
}

function holderFor(TargetModel: any, kind: Kind): any {
  return kind === "static" ? TargetModel : TargetModel.prototype;
}

function registerInstalledVictim(kind: Kind, label: string) {
  const name = packName(label);
  const TargetModel = class TargetModel {};
  track(registerExtensionTarget("Model", TargetModel));
  const fn1 = function victimFn() {
    return "victim";
  };
  const field = fieldFor(kind);
  const victim = track(
    registerExtensionPack({
      name,
      onConflict: "override",
      [field]: { Model: { k: fn1 } },
    } as unknown as ExtensionPack)
  );
  const installation = victim.install({ Model: TargetModel });
  track(installation.dispose);
  const holder = holderFor(TargetModel, kind);
  expect(holder.k).toBe(fn1);
  expect(resolveExtension("Model", kind, "k")).toBe(fn1);
  expect(resolveExtension(TargetModel, kind, "k")).toBe(fn1);
  return { name, TargetModel, victim, installation, fn1, holder };
}

function expectVictimIntact(
  setup: ReturnType<typeof registerInstalledVictim>,
  kind: Kind
): void {
  expect(setup.holder.k).toBe(setup.fn1);
  expect(resolveExtension("Model", kind, "k")).toBe(setup.fn1);
  expect(resolveExtension(setup.TargetModel, kind, "k")).toBe(setup.fn1);
  expect(setup.victim.name).toBe(setup.name);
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

describe("snapshot validation rejects mutable getter packs before mutation", () => {
  for (const kind of ["static", "prototype"] as const) {
    it(`rejects a mutable ${kind} getter returning a non-function on the validation read and keeps the previous registration`, () => {
      const setup = registerInstalledVictim(
        kind,
        `mutable-${kind}-non-function`
      );
      const field = fieldFor(kind);
      const fn2 = function replacement() {
        return "replacement";
      };
      let reads = 0;
      const clean = { Model: { k: fn2 } };
      const dirty = { Model: { k: fn2, bad: 42 } };
      const pack = {
        name: setup.name,
        onConflict: "override",
        get [field]() {
          reads += 1;
          return reads === 1 ? dirty : clean;
        },
      } as unknown as ExtensionPack;

      const error = thrown(() => registerExtensionPack(pack));
      expectValidationError(error, "non-function");
      expect(error.message).toContain(`${field}.Model.bad`);
      expect(reads).toBe(1);
      expectVictimIntact(setup, kind);
      expect(resolveExtension("Model", kind, "bad")).toBeUndefined();
      expect(resolveExtension(setup.TargetModel, kind, "bad")).toBeUndefined();
      expect(Object.getOwnPropertyDescriptor(setup.holder, "bad")).toBeUndefined();
    });

    for (const reservedKey of ["toString", "__proto__"] as const) {
      it(`rejects a mutable ${kind} getter returning reserved key ${reservedKey} on the validation read and keeps the previous registration`, () => {
        const setup = registerInstalledVictim(
          kind,
          `mutable-${kind}-reserved-${reservedKey.replace(/[^a-z]/gi, "")}`
        );
        const field = fieldFor(kind);
        const fn2 = function replacement() {
          return "replacement";
        };
        let reads = 0;
        const clean = { Model: { k: fn2 } };
        const dirty = { Model: { k: fn2, [reservedKey]: fn2 } };
        const pack = {
          name: setup.name,
          onConflict: "override",
          get [field]() {
            reads += 1;
            return reads === 1 ? dirty : clean;
          },
        } as unknown as ExtensionPack;

        const error = thrown(() => registerExtensionPack(pack));
        expectValidationError(error, "reserved");
        expect(error.message).toContain(reservedKey);
        expect(reads).toBe(1);
        expectVictimIntact(setup, kind);
        expect(
          resolveExtension("Model", kind, reservedKey)
        ).toBeUndefined();
        expect(
          Object.getOwnPropertyDescriptor(setup.holder, reservedKey)
        ).toBeUndefined();
      });
    }
  }
});

describe("snapshot validation rejects Proxy packs before mutation", () => {
  for (const kind of ["static", "prototype"] as const) {
    const cases: Array<[string, () => Record<string, unknown>, string]> = [
      ["non-function", () => ({ bad: 42 }), "non-function"],
      ["reserved", () => ({ toString: function reserved() {} }), "reserved"],
    ];
    for (const [label, buildExtra, fragment] of cases) {
      it(`rejects a Proxy ${kind} map that returns dirty ${label} members and keeps the previous registration`, () => {
        const setup = registerInstalledVictim(kind, `proxy-${kind}-${label}`);
        const field = fieldFor(kind);
        const fn2 = function replacement() {
          return "replacement";
        };
        const clean = { Model: { k: fn2 } };
        const dirty = { Model: { k: fn2, ...buildExtra() } };
        let reads = 0;
        const base = {
          name: setup.name,
          onConflict: "override",
          [field]: clean,
        };
        const proxy = new Proxy(base, {
          get(target, prop, receiver) {
            if (prop === field) {
              reads += 1;
              return reads === 1 ? dirty : clean;
            }
            return Reflect.get(target, prop, receiver);
          },
        });

        const error = thrown(() =>
          registerExtensionPack(proxy as unknown as ExtensionPack)
        );
        expectValidationError(error, fragment);
        expect(reads).toBe(1);
        expectVictimIntact(setup, kind);
        expect(resolveExtension("Model", kind, "bad")).toBeUndefined();
        expect(resolveExtension("Model", kind, "toString")).toBeUndefined();
        expect(Object.getOwnPropertyDescriptor(setup.holder, "bad")).toBeUndefined();
        expect(
          Object.getOwnPropertyDescriptor(setup.holder, "toString")
        ).toBeUndefined();
      });
    }
  }
});

describe("single-read snapshot semantics", () => {
  for (const kind of ["static", "prototype"] as const) {
    it(`snapshots only the first clean ${kind} getter read and never admits a dirty later read`, () => {
      const TargetModel = class TargetModel {};
      track(registerExtensionTarget("Model", TargetModel));
      const field = fieldFor(kind);
      const fn = function snapshotFn() {
        return "snapshot";
      };
      let reads = 0;
      const clean = { Model: { k: fn } };
      const dirty = { Model: { k: fn, bad: 42, toString: fn } };
      const pack = {
        name: packName(`clean-first-${kind}`),
        onConflict: "override",
        get [field]() {
          reads += 1;
          return reads === 1 ? clean : dirty;
        },
      } as unknown as ExtensionPack;

      const registration = track(registerExtensionPack(pack));
      expect(reads).toBe(1);
      expect(resolveExtension("Model", kind, "k")).toBe(fn);
      expect(resolveExtension("Model", kind, "bad")).toBeUndefined();
      expect(resolveExtension("Model", kind, "toString")).toBeUndefined();

      const installation = registration.install({ Model: TargetModel });
      track(installation.dispose);
      const holder = holderFor(TargetModel, kind);
      expect(holder.k).toBe(fn);
      expect(holder.bad).toBeUndefined();
      expect(Object.getOwnPropertyDescriptor(holder, "toString")).toBeUndefined();
      expect(resolveExtension(TargetModel, kind, "k")).toBe(fn);
      expect(reads).toBe(1);

      installation.dispose();
      expect(holder.k).toBeUndefined();
      expect(reads).toBe(1);

      registration.dispose();
      expect(reads).toBe(1);
      expect(resolveExtension("Model", kind, "k")).toBeUndefined();
    });
  }

  it("applies the SAA-5724 mutable statics repro from the single clean snapshot and never admits bad", () => {
    const setup = registerInstalledVictim("static", "repro-override");
    const fn2 = function replacement() {
      return "replacement";
    };
    let reads = 0;
    const pack = {
      name: setup.name,
      onConflict: "override",
      get statics() {
        reads += 1;
        return reads === 1
          ? { Model: { k: fn2 } }
          : { Model: { k: fn2, bad: 42 } };
      },
    } as unknown as ExtensionPack;

    const registration = track(registerExtensionPack(pack));
    expect(reads).toBe(1);
    expect(resolveExtension("Model", "static", "k")).toBe(fn2);
    expect(resolveExtension("Model", "static", "bad")).toBeUndefined();
    expect(resolveExtension(setup.TargetModel, "static", "bad")).toBeUndefined();
    expect(
      thrown(() => setup.victim.install({ Model: setup.TargetModel }))
    ).toBeInstanceOf(ExtensionError);
    expect(reads).toBe(1);

    const installation = registration.install({ Model: setup.TargetModel });
    track(installation.dispose);
    expect(setup.TargetModel.k).toBe(fn2);
    expect((setup.TargetModel as any).bad).toBeUndefined();
    expect(reads).toBe(1);

    registration.dispose();
    expect(reads).toBe(1);
    expect(resolveExtension("Model", "static", "k")).toBeUndefined();
    expect(resolveExtension("Model", "static", "bad")).toBeUndefined();
  });

  it("keeps the previous same-name registration intact when a clean-first mutable getter pack omits override", () => {
    const setup = registerInstalledVictim("static", "repro-no-override");
    const fn2 = function replacement() {
      return "replacement";
    };
    let reads = 0;
    const pack = {
      name: setup.name,
      get statics() {
        reads += 1;
        return reads === 1
          ? { Model: { k: fn2 } }
          : { Model: { k: fn2, bad: 42 } };
      },
    } as unknown as ExtensionPack;

    const error = thrown(() => registerExtensionPack(pack));
    expect(error).toBeInstanceOf(ExtensionConflictError);
    expect(error.code).toBe(409);
    expect(reads).toBe(1);
    expectVictimIntact(setup, "static");
    expect(resolveExtension("Model", "static", "bad")).toBeUndefined();
  });

  it("snapshots a Proxy pack once on the first read and ignores dirty later reads", () => {
    const TargetModel = class TargetModel {};
    track(registerExtensionTarget("Model", TargetModel));
    const name = packName("proxy-clean-first");
    const staticFn = function staticFn() {
      return "static";
    };
    const prototypeFn = function prototypeFn() {
      return "prototype";
    };
    const cleanStatics = { Model: { k: staticFn } };
    const dirtyStatics = { Model: { k: staticFn, bad: 42 } };
    const cleanPrototype = { Model: { k: prototypeFn } };
    const dirtyPrototype = { Model: { k: prototypeFn, toString: prototypeFn } };
    let staticsReads = 0;
    let prototypeReads = 0;
    const base = {
      name,
      onConflict: "override",
      statics: cleanStatics,
      prototype: cleanPrototype,
    };
    const proxy = new Proxy(base, {
      get(target, prop, receiver) {
        if (prop === "statics") {
          staticsReads += 1;
          return staticsReads === 1 ? cleanStatics : dirtyStatics;
        }
        if (prop === "prototype") {
          prototypeReads += 1;
          return prototypeReads === 1 ? cleanPrototype : dirtyPrototype;
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    const registration = track(
      registerExtensionPack(proxy as unknown as ExtensionPack)
    );
    expect(staticsReads).toBe(1);
    expect(prototypeReads).toBe(1);
    expect(resolveExtension("Model", "static", "k")).toBe(staticFn);
    expect(resolveExtension("Model", "prototype", "k")).toBe(prototypeFn);
    expect(resolveExtension("Model", "static", "bad")).toBeUndefined();
    expect(resolveExtension("Model", "prototype", "toString")).toBeUndefined();

    const installation = registration.install({ Model: TargetModel });
    track(installation.dispose);
    expect(TargetModel.k).toBe(staticFn);
    expect(TargetModel.prototype.k).toBe(prototypeFn);
    expect((TargetModel as any).bad).toBeUndefined();
    expect(
      Object.getOwnPropertyDescriptor(TargetModel.prototype, "toString")
    ).toBeUndefined();
    expect(staticsReads).toBe(1);
    expect(prototypeReads).toBe(1);

    installation.dispose();
    registration.dispose();
    expect(staticsReads).toBe(1);
    expect(prototypeReads).toBe(1);
    expect(resolveExtension("Model", "static", "k")).toBeUndefined();
    expect(resolveExtension("Model", "prototype", "k")).toBeUndefined();
  });

  it("reads statics and prototype getters only once and survives a getter that throws on a second read", () => {
    const TargetModel = class TargetModel {};
    track(registerExtensionTarget("Model", TargetModel));
    const name = packName("single-read");
    const staticFn = function staticFn() {
      return "static";
    };
    const prototypeFn = function prototypeFn() {
      return "prototype";
    };
    let nameReads = 0;
    let conflictReads = 0;
    let staticsReads = 0;
    let prototypeReads = 0;
    const pack = {
      get name() {
        nameReads += 1;
        return name;
      },
      get onConflict() {
        conflictReads += 1;
        return "reject";
      },
      get statics() {
        staticsReads += 1;
        if (staticsReads > 1) throw new Error("statics getter read twice");
        return { Model: { k: staticFn } };
      },
      get prototype() {
        prototypeReads += 1;
        if (prototypeReads > 1)
          throw new Error("prototype getter read twice");
        return { Model: { k: prototypeFn } };
      },
    } as unknown as ExtensionPack;

    const registration = track(registerExtensionPack(pack));
    expect(nameReads).toBe(1);
    expect(conflictReads).toBe(1);
    expect(staticsReads).toBe(1);
    expect(prototypeReads).toBe(1);

    const installation = registration.install({ Model: TargetModel });
    track(installation.dispose);
    expect(TargetModel.k).toBe(staticFn);
    expect(TargetModel.prototype.k).toBe(prototypeFn);
    expect(resolveExtension("Model", "static", "k")).toBe(staticFn);
    expect(resolveExtension("Model", "prototype", "k")).toBe(prototypeFn);
    expect(resolveExtension(TargetModel, "static", "k")).toBe(staticFn);
    expect(resolveExtension(TargetModel, "prototype", "k")).toBe(prototypeFn);
    expect(staticsReads).toBe(1);
    expect(prototypeReads).toBe(1);

    const identical = registerExtensionPack({
      name,
      onConflict: "reject",
      statics: { Model: { k: staticFn } },
      prototype: { Model: { k: prototypeFn } },
    });
    expect(identical).toBe(registration);
    expect(staticsReads).toBe(1);
    expect(prototypeReads).toBe(1);

    expect(registration.install({ Model: TargetModel })).toBe(installation);
    expect(staticsReads).toBe(1);
    expect(prototypeReads).toBe(1);

    installation.dispose();
    expect(TargetModel.k).toBeUndefined();
    expect(TargetModel.prototype.k).toBeUndefined();
    expect(resolveExtension(TargetModel, "static", "k")).toBeUndefined();
    expect(resolveExtension(TargetModel, "prototype", "k")).toBeUndefined();
    expect(staticsReads).toBe(1);
    expect(prototypeReads).toBe(1);

    registration.dispose();
    expect(resolveExtension("Model", "static", "k")).toBeUndefined();
    expect(resolveExtension("Model", "prototype", "k")).toBeUndefined();
    expect(nameReads).toBe(1);
    expect(conflictReads).toBe(1);
    expect(staticsReads).toBe(1);
    expect(prototypeReads).toBe(1);
  });

  it("does not let later mutations of the original pack maps or getters affect install, matching, resolution, or dispose", () => {
    const TargetModel = class TargetModel {};
    track(registerExtensionTarget("Model", TargetModel));
    const name = packName("snapshot-mutation");
    const staticFn = function staticFn() {
      return "static";
    };
    const prototypeFn = function prototypeFn() {
      return "prototype";
    };
    const replacementFn = function replacementFn() {
      return "replacement";
    };
    const statics: Record<string, Record<string, any>> = {
      Model: { k: staticFn },
    };
    const prototype: Record<string, Record<string, any>> = {
      Model: { k: prototypeFn },
    };
    let staticsReads = 0;
    let prototypeReads = 0;
    const originalPack = {
      name,
      onConflict: "reject",
      get statics() {
        staticsReads += 1;
        return statics;
      },
      get prototype() {
        prototypeReads += 1;
        return prototype;
      },
    } as unknown as ExtensionPack;

    const registration = track(registerExtensionPack(originalPack));
    expect(staticsReads).toBe(1);
    expect(prototypeReads).toBe(1);

    statics.Model.k = replacementFn;
    statics.Model.bad = 42;
    Object.defineProperty(statics.Model, "toString", {
      value: replacementFn,
      writable: true,
      configurable: true,
      enumerable: true,
    });
    prototype.Model.k = replacementFn;
    prototype.Model.bad = 42;
    Object.defineProperty(prototype.Model, "__proto__", {
      value: replacementFn,
      writable: true,
      configurable: true,
      enumerable: true,
    });

    expect(resolveExtension("Model", "static", "k")).toBe(staticFn);
    expect(resolveExtension("Model", "prototype", "k")).toBe(prototypeFn);
    expect(resolveExtension("Model", "static", "bad")).toBeUndefined();
    expect(resolveExtension("Model", "static", "toString")).toBeUndefined();
    expect(resolveExtension("Model", "prototype", "bad")).toBeUndefined();
    expect(resolveExtension("Model", "prototype", "__proto__")).toBeUndefined();

    const installation = registration.install({ Model: TargetModel });
    track(installation.dispose);
    expect(TargetModel.k).toBe(staticFn);
    expect(TargetModel.prototype.k).toBe(prototypeFn);
    expect((TargetModel as any).bad).toBeUndefined();
    expect((TargetModel.prototype as any).bad).toBeUndefined();
    expect(Object.getOwnPropertyDescriptor(TargetModel, "toString")).toBeUndefined();
    expect(
      Object.getOwnPropertyDescriptor(TargetModel.prototype, "__proto__")
    ).toBeUndefined();
    expect(resolveExtension(TargetModel, "static", "k")).toBe(staticFn);
    expect(resolveExtension(TargetModel, "prototype", "k")).toBe(prototypeFn);

    const identical = registerExtensionPack({
      name,
      onConflict: "reject",
      statics: { Model: { k: staticFn } },
      prototype: { Model: { k: prototypeFn } },
    });
    expect(identical).toBe(registration);
    expect(staticsReads).toBe(1);
    expect(prototypeReads).toBe(1);

    const conflict = thrown(() =>
      registerExtensionPack({
        name,
        statics: { Model: { k: replacementFn } },
        prototype: { Model: { k: prototypeFn } },
      })
    );
    expect(conflict).toBeInstanceOf(ExtensionConflictError);
    expect(conflict.code).toBe(409);
    expect(resolveExtension("Model", "static", "k")).toBe(staticFn);

    installation.dispose();
    expect(TargetModel.k).toBeUndefined();
    expect(TargetModel.prototype.k).toBeUndefined();
    expect(resolveExtension(TargetModel, "static", "k")).toBeUndefined();
    expect(resolveExtension(TargetModel, "prototype", "k")).toBeUndefined();
    expect(staticsReads).toBe(1);
    expect(prototypeReads).toBe(1);

    registration();
    expect(resolveExtension("Model", "static", "k")).toBeUndefined();
    expect(resolveExtension("Model", "prototype", "k")).toBeUndefined();
    expect(staticsReads).toBe(1);
    expect(prototypeReads).toBe(1);
  });
});
