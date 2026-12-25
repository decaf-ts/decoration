import { it } from "@decaf-ts/for-testing";
import {
  Decoration,
  DecorationKeys,
  DecorationState,
  DefaultFlavour,
  Metadata,
} from "../../src/index";

function registerPendingMember(
  owner: any,
  propertyKey: string,
  onApply: (flavour: string) => void,
  definitionKey?: string
): void {
  (Decoration as any).ensureDefaultFlavour(owner);
  (Decoration as any).registerPendingDecorator(
    owner,
    owner.prototype,
    (flavour: string) => (target: any, key: any) => {
      if (typeof key === "undefined") return;
      onApply(flavour);
    },
    propertyKey,
    undefined,
    undefined,
    definitionKey
  );
}

function storedDecorationState(owner: any): any {
  return (Metadata as any).innerGet(
    Metadata.Symbol(owner),
    DecorationKeys.DECORATION
  );
}

describe("Decoration.finalize and pending resolution", () => {
  it("finalizes pending decorators explicitly for a flavour", () => {
    class ExplicitFinalizeModel {}
    const seen: string[] = [];

    registerPendingMember(ExplicitFinalizeModel, "field", (flavour) => {
      seen.push(flavour);
      Metadata.set(
        ExplicitFinalizeModel,
        Metadata.key("finalized", "field"),
        flavour
      );
    });

    expect(storedDecorationState(ExplicitFinalizeModel)).toBe(
      DecorationState.PENDING
    );
    expect(seen).toEqual([]);

    Decoration.finalize(ExplicitFinalizeModel, "explicit-flavour");

    expect(seen).toEqual(["explicit-flavour"]);
    expect(
      Metadata.get(ExplicitFinalizeModel, Metadata.key("finalized", "field"))
    ).toBe("explicit-flavour");
    expect(storedDecorationState(ExplicitFinalizeModel)).toBe(true);
  });

  it("finalizes pending decorators with the default flavour when no flavour is supplied", () => {
    class DefaultFinalizeModel {}
    const seen: string[] = [];

    registerPendingMember(
      DefaultFinalizeModel,
      "field",
      (flavour) => {
        seen.push(flavour);
        Metadata.set(
          DefaultFinalizeModel,
          Metadata.key("defaultFinalized", "field"),
          flavour
        );
      },
      "default-finalize-key"
    );

    expect(seen).toEqual([]);

    Decoration.finalize(DefaultFinalizeModel.prototype);

    expect(seen).toEqual([DefaultFlavour]);
    expect(
      Metadata.get(
        DefaultFinalizeModel,
        Metadata.key("defaultFinalized", "field")
      )
    ).toBe(DefaultFlavour);
  });

  it("resolves pending decorators when metadata is read", () => {
    class ResolveOnReadModel {}
    const seen: string[] = [];

    registerPendingMember(ResolveOnReadModel, "field", (flavour) => {
      seen.push(flavour);
      Metadata.set(
        ResolveOnReadModel,
        Metadata.key("resolvedOnRead", "field"),
        flavour
      );
    });

    expect(seen).toEqual([]);
    expect(storedDecorationState(ResolveOnReadModel)).toBe(
      DecorationState.PENDING
    );

    expect(
      Metadata.get(
        ResolveOnReadModel,
        Metadata.key("resolvedOnRead", "field")
      )
    ).toBe(DefaultFlavour);
    expect(seen).toEqual([DefaultFlavour]);
    expect(storedDecorationState(ResolveOnReadModel)).toBe(true);
  });

  it("keeps synchronous decorator behavior with the microtask fallback queued", async () => {
    const calls: string[] = [];
    const syncDecorator = Decoration.for("sync-microtask-key")
      .define((target: any, propertyKey?: any) => {
        if (typeof propertyKey === "undefined") return;
        calls.push(String(propertyKey));
        Metadata.set(
          target.constructor ?? target,
          Metadata.key("syncMicrotask", String(propertyKey)),
          "applied"
        );
      })
      .apply();

    class SyncMicrotaskModel {
      @syncDecorator
      field!: string;
    }

    expect(calls).toEqual(["field"]);
    expect(
      Metadata.get(SyncMicrotaskModel, Metadata.key("syncMicrotask", "field"))
    ).toBe("applied");
    expect(storedDecorationState(SyncMicrotaskModel)).toBe(true);

    await Promise.resolve();

    expect(calls).toEqual(["field"]);
    expect(
      Metadata.get(SyncMicrotaskModel, Metadata.key("syncMicrotask", "field"))
    ).toBe("applied");
  });

  it("resolves pending default-flavour entries once on the queued microtask", async () => {
    class MicrotaskFallbackModel {}
    const seen: string[] = [];

    registerPendingMember(MicrotaskFallbackModel, "field", (flavour) => {
      seen.push(flavour);
      Metadata.set(
        MicrotaskFallbackModel,
        Metadata.key("microtaskFallback", "field"),
        flavour
      );
    });

    expect(seen).toEqual([]);

    await Promise.resolve();
    expect(seen).toEqual([DefaultFlavour]);

    await Promise.resolve();
    expect(seen).toEqual([DefaultFlavour]);
  });

  it("does not return promises from generated class, property, or method decorators", () => {
    const classDecorator = Decoration.for("no-promise-class-key")
      .define(((target: any) => target) as ClassDecorator)
      .apply();
    const memberDecorator = Decoration.for("no-promise-member-key")
      .define(((target: any, propertyKey?: any) => {
        if (typeof propertyKey === "undefined") return;
        Metadata.set(
          target.constructor ?? target,
          Metadata.key("noPromise", String(propertyKey)),
          true
        );
      }) as PropertyDecorator)
      .apply();

    class NoPromiseModel {
      field!: string;
      compute() {
        return "ok";
      }
    }

    const classResult = classDecorator(NoPromiseModel);
    expect(classResult).toBe(NoPromiseModel);
    expect(classResult).not.toBeInstanceOf(Promise);
    expect((classResult as any).then).toBeUndefined();

    const propertyResult = memberDecorator(NoPromiseModel.prototype, "field");
    expect(propertyResult).toBeUndefined();
    expect(propertyResult).not.toBeInstanceOf(Promise);

    const methodDescriptor = Object.getOwnPropertyDescriptor(
      NoPromiseModel.prototype,
      "compute"
    ) as PropertyDescriptor;
    const methodResult = memberDecorator(
      NoPromiseModel.prototype,
      "compute",
      methodDescriptor
    );
    expect(methodResult).not.toBeInstanceOf(Promise);
    expect((methodResult as any)?.then).toBeUndefined();
    expect((classDecorator as any).constructor.name).not.toBe("AsyncFunction");
    expect((memberDecorator as any).constructor.name).not.toBe(
      "AsyncFunction"
    );
    expect(storedDecorationState(NoPromiseModel)).toBe(true);
  });
});
