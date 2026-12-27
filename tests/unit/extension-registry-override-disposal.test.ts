import { it } from "@decaf-ts/for-testing";
import { defineExtension, resolveExtension } from "../../src";

const disposers: Array<() => void> = [];

function track<T extends () => void>(disposer: T): T {
  disposers.push(disposer);
  return disposer;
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

describe("defineExtension override disposal after stale predecessor disposal", () => {
  it("does not resurrect a predecessor disposed while its override was current", () => {
    class TargetModel {}
    const predecessor = function predecessor() {
      return "predecessor";
    };
    const override = function override() {
      return "override";
    };
    const disposePredecessor = track(
      defineExtension(TargetModel, "static", "operation", predecessor, {
        owner: "predecessor",
      })
    );
    const disposeOverride = track(
      defineExtension(TargetModel, "static", "operation", override, {
        owner: "override",
        onConflict: "override",
      })
    );

    expect(TargetModel.operation).toBe(override);
    expect(resolveExtension(TargetModel, "static", "operation")).toBe(override);

    expect(() => disposePredecessor()).not.toThrow();
    expect(() => disposePredecessor()).not.toThrow();
    expect(TargetModel.operation).toBe(override);
    expect(resolveExtension(TargetModel, "static", "operation")).toBe(override);

    disposeOverride();
    expect(Object.getOwnPropertyDescriptor(TargetModel, "operation")).toBeUndefined();
    expect("operation" in TargetModel).toBe(false);
    expect(TargetModel.operation).toBeUndefined();
    expect(resolveExtension(TargetModel, "static", "operation")).toBeUndefined();
  });

  it("skips a disposed middle link in a triple override chain", () => {
    class TargetModel {}
    const root = function root() {
      return "root";
    };
    const middle = function middle() {
      return "middle";
    };
    const top = function top() {
      return "top";
    };
    const disposeRoot = track(
      defineExtension(TargetModel, "static", "chain", root, {
        owner: "root",
      })
    );
    const disposeMiddle = track(
      defineExtension(TargetModel, "static", "chain", middle, {
        owner: "middle",
        onConflict: "override",
      })
    );
    const disposeTop = track(
      defineExtension(TargetModel, "static", "chain", top, {
        owner: "top",
        onConflict: "override",
      })
    );

    expect(TargetModel.chain).toBe(top);

    disposeMiddle();
    expect(TargetModel.chain).toBe(top);
    expect(resolveExtension(TargetModel, "static", "chain")).toBe(top);

    disposeTop();
    expect(TargetModel.chain).toBe(root);
    expect(resolveExtension(TargetModel, "static", "chain")).toBe(root);

    disposeRoot();
    expect(Object.getOwnPropertyDescriptor(TargetModel, "chain")).toBeUndefined();
    expect("chain" in TargetModel).toBe(false);
    expect(TargetModel.chain).toBeUndefined();
    expect(resolveExtension(TargetModel, "static", "chain")).toBeUndefined();
  });

  it("leaves no property when every predecessor in a triple chain is disposed while the top override is current", () => {
    class TargetModel {}
    const root = function root() {
      return "root";
    };
    const middle = function middle() {
      return "middle";
    };
    const top = function top() {
      return "top";
    };
    const disposeRoot = track(
      defineExtension(TargetModel, "static", "allStale", root, {
        owner: "root",
      })
    );
    const disposeMiddle = track(
      defineExtension(TargetModel, "static", "allStale", middle, {
        owner: "middle",
        onConflict: "override",
      })
    );
    const disposeTop = track(
      defineExtension(TargetModel, "static", "allStale", top, {
        owner: "top",
        onConflict: "override",
      })
    );

    expect(TargetModel.allStale).toBe(top);

    disposeRoot();
    disposeMiddle();
    expect(TargetModel.allStale).toBe(top);
    expect(resolveExtension(TargetModel, "static", "allStale")).toBe(top);

    disposeTop();
    expect(Object.getOwnPropertyDescriptor(TargetModel, "allStale")).toBeUndefined();
    expect("allStale" in TargetModel).toBe(false);
    expect(TargetModel.allStale).toBeUndefined();
    expect(
      resolveExtension(TargetModel, "static", "allStale")
    ).toBeUndefined();
  });

  it("restores a pre-existing own property descriptor when an intermediate override is disposed while the top override is current", () => {
    class TargetModel {}
    const original = function original() {
      return "original";
    };
    const firstOverride = function firstOverride() {
      return "firstOverride";
    };
    const secondOverride = function secondOverride() {
      return "secondOverride";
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

    const disposeFirst = track(
      defineExtension(TargetModel, "static", "existing", firstOverride, {
        owner: "first",
        onConflict: "override",
      })
    );
    const disposeSecond = track(
      defineExtension(TargetModel, "static", "existing", secondOverride, {
        owner: "second",
        onConflict: "override",
      })
    );

    expect(TargetModel.existing).toBe(secondOverride);
    expect(resolveExtension(TargetModel, "static", "existing")).toBe(
      secondOverride
    );

    disposeFirst();
    expect(TargetModel.existing).toBe(secondOverride);
    expect(resolveExtension(TargetModel, "static", "existing")).toBe(
      secondOverride
    );

    disposeSecond();
    expect(Object.getOwnPropertyDescriptor(TargetModel, "existing")).toEqual(
      originalDescriptor
    );
    expect(TargetModel.existing).toBe(original);
    expect(
      resolveExtension(TargetModel, "static", "existing")
    ).toBeUndefined();
  });
});
