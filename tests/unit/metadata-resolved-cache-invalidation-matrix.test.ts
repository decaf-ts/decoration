import { Metadata, description } from "../../src";
import { DecorationKeys, DecorationState } from "../../src/constants";
import * as metadataLink from "../../src/decoration/metadataLink";

function resolvedEntry(ctor: any) {
  return (Metadata as any)._resolved.get(ctor);
}

describe("resolved metadata cache invalidation matrix", () => {
  afterEach(() => jest.restoreAllMocks());

  it("never serves stale cached values after base, middle or leaf writes", () => {
    class MatrixBase {}
    class MatrixMiddle extends MatrixBase {}
    class MatrixLeaf extends MatrixMiddle {}
    class MatrixSibling extends MatrixMiddle {}

    expect(Metadata.get(MatrixLeaf, "schema")).toBeUndefined();
    expect(resolvedEntry(MatrixLeaf)).toBeDefined();

    Metadata.set(MatrixBase, "schema", { base: 1 });
    expect(Metadata.get(MatrixLeaf, "schema")).toEqual({ base: 1 });
    Metadata.set(MatrixMiddle, "schema", { middle: 2 });
    expect(Metadata.get(MatrixLeaf, "schema")).toEqual({
      base: 1,
      middle: 2,
    });
    Metadata.set(MatrixLeaf, "schema", { leaf: 3 });
    expect(Metadata.get(MatrixLeaf, "schema")).toEqual({
      base: 1,
      middle: 2,
      leaf: 3,
    });
    expect(Metadata.get(MatrixSibling, "schema")).toEqual({
      base: 1,
      middle: 2,
    });

    Metadata.set(MatrixBase, "schema", { base: 10 });
    expect(Metadata.get(MatrixLeaf, "schema")).toEqual({
      base: 10,
      middle: 2,
      leaf: 3,
    });
    expect(Metadata.get(MatrixLeaf, "schema")).toEqual({
      base: 10,
      middle: 2,
      leaf: 3,
    });
    Metadata.set(MatrixMiddle, "schema", { middle: 20 });
    expect(Metadata.get(MatrixLeaf, "schema")).toEqual({
      base: 10,
      middle: 20,
      leaf: 3,
    });
    Metadata.set(MatrixLeaf, "schema", { leaf: 30 });
    expect(Metadata.get(MatrixLeaf, "schema")).toEqual({
      base: 10,
      middle: 20,
      leaf: 30,
    });
  });

  it("invalidates cached reads on re-decoration", () => {
    class Redecorated {}
    description("first")(Redecorated);
    expect(Metadata.description(Redecorated)).toBe("first");
    expect(Metadata.get(Redecorated, "description")).toEqual({
      class: "first",
    });
    expect(resolvedEntry(Redecorated)).toBeDefined();

    description("second")(Redecorated);
    expect(Metadata.description(Redecorated)).toBe("second");
    expect(Metadata.get(Redecorated, "description")).toEqual({
      class: "second",
    });

    description("third")(Redecorated);
    expect(Metadata.description(Redecorated)).toBe("third");
    expect(Metadata.get(Redecorated, "description")).toEqual({
      class: "third",
    });
  });

  it("resolves constructor aliases written after a cached read", () => {
    class AliasSource {}
    class AliasTarget {}
    Metadata.set(AliasSource, "value", "source");
    Metadata.set(AliasTarget, "value", "target");
    expect(Metadata.get(AliasSource, "value")).toBe("source");
    expect(resolvedEntry(AliasSource)).toBeDefined();

    Metadata.set(AliasSource, DecorationKeys.CONSTRUCTOR, AliasTarget);
    expect(Metadata.constr(AliasSource)).toBe(AliasTarget);
    expect(Metadata.get(AliasSource, "value")).toBe("target");
    expect(Metadata.get(AliasSource, "value")).toBe("target");
  });

  it("never caches pending reads and caches only after resolution finalizes", () => {
    class PendingFinalize {}
    Metadata.set(PendingFinalize, "schema.value", "initial");
    Metadata.set(
      PendingFinalize,
      DecorationKeys.DECORATION,
      DecorationState.PENDING
    );
    const resolver = jest
      .spyOn(metadataLink, "resolvePendingDecorators")
      .mockImplementation(() => {});

    expect(Metadata.get(PendingFinalize, "schema.value")).toBe("initial");
    expect(resolvedEntry(PendingFinalize)).toBeUndefined();
    expect(Metadata.get(PendingFinalize, "schema.value")).toBe("initial");
    expect(resolvedEntry(PendingFinalize)).toBeUndefined();

    resolver.mockImplementation((model) => {
      if (model === PendingFinalize) {
        Metadata.set(model, "schema.value", "resolved");
        Metadata.set(model, DecorationKeys.DECORATION, true);
      }
    });
    expect(Metadata.get(PendingFinalize, "schema.value")).toBe("resolved");
    expect(resolvedEntry(PendingFinalize)).toBeDefined();
    expect(resolvedEntry(PendingFinalize).values.get("schema.value")).toBe(
      "resolved"
    );
  });

  it("keeps ongoing reads uncached until decoration completes", () => {
    class OngoingFinalize {}
    Metadata.set(OngoingFinalize, "schema.value", "initial");
    Metadata.set(
      OngoingFinalize,
      DecorationKeys.DECORATION,
      DecorationState.PENDING
    );
    const resolver = jest
      .spyOn(metadataLink, "resolvePendingDecorators")
      .mockImplementation((model) => {
        if (model === OngoingFinalize) {
          Metadata.set(model, "schema.value", "resolving");
          Metadata.set(model, DecorationKeys.DECORATION, DecorationState.ONGOING);
        }
      });

    expect(Metadata.get(OngoingFinalize, "schema.value")).toBe("resolving");
    expect(resolvedEntry(OngoingFinalize)).toBeUndefined();
    expect(Metadata.get(OngoingFinalize, "schema.value")).toBe("resolving");
    expect(resolvedEntry(OngoingFinalize)).toBeUndefined();
    expect(resolver).toHaveBeenCalledTimes(1);

    Metadata.set(OngoingFinalize, DecorationKeys.DECORATION, true);
    expect(Metadata.get(OngoingFinalize, "schema.value")).toBe("resolving");
    expect(resolvedEntry(OngoingFinalize)).toBeDefined();
    expect(resolver).toHaveBeenCalledTimes(1);
  });

  it("refreshes after direct mirrored writes plus private invalidation", () => {
    class MirrorWrite {}
    Metadata.set(MirrorWrite, "schema", { nested: { value: 1 } });
    expect(Metadata.get(MirrorWrite, "schema")).toEqual({
      nested: { value: 1 },
    });
    const mirrored = (MirrorWrite as any)[Metadata.baseKey];
    mirrored.schema.nested.value = 2;
    expect(Metadata.get(MirrorWrite, "schema")).toEqual({
      nested: { value: 1 },
    });

    (Metadata as any).invalidate();
    expect(Metadata.get(MirrorWrite, "schema")).toEqual({
      nested: { value: 2 },
    });
  });

  it("detects metadata store replacement and splitter changes", () => {
    class StoreAndSplitter {}
    Metadata.set(StoreAndSplitter, "nested.value", 1);
    expect(Metadata.get(StoreAndSplitter, "nested.value")).toBe(1);

    const store = (Metadata as any)._metadata;
    const splitter = Metadata.splitter;
    try {
      (Metadata as any)._metadata = {};
      expect(Metadata.get(StoreAndSplitter, "nested.value")).toBeUndefined();
      (Metadata as any)._metadata = store;
      expect(Metadata.get(StoreAndSplitter, "nested.value")).toBe(1);

      Metadata.splitter = "/";
      expect(Metadata.get(StoreAndSplitter, "nested.value")).toBeUndefined();
      expect(Metadata.get(StoreAndSplitter, "nested/value")).toBe(1);
      Metadata.splitter = splitter;
      expect(Metadata.get(StoreAndSplitter, "nested.value")).toBe(1);
    } finally {
      (Metadata as any)._metadata = store;
      Metadata.splitter = splitter;
    }
  });

  it("detects direct prototype changes and constructor renames", () => {
    class FirstParent {}
    class SecondParent {}
    class PrototypeChild extends FirstParent {}
    Metadata.set(FirstParent, "value", 1);
    Metadata.set(SecondParent, "value", 2);
    expect(Metadata.get(PrototypeChild, "value")).toBe(1);
    Object.setPrototypeOf(PrototypeChild, SecondParent);
    expect(Metadata.get(PrototypeChild, "value")).toBe(2);

    class RenamedTarget {}
    Metadata.set(RenamedTarget, "value", 1);
    expect(Metadata.get(RenamedTarget, "value")).toBe(1);
    Object.defineProperty(RenamedTarget, "name", {
      value: "RenamedTargetAfter",
    });
    expect(Metadata.get(RenamedTarget, "value")).toBeUndefined();
  });

  it("ancestor prototype changes must not serve stale cached values", () => {
    class AncestorBase {}
    class AlternativeBase {}
    class MiddleAncestor extends AncestorBase {}
    class LeafAncestor extends MiddleAncestor {}
    Metadata.set(AncestorBase, "value", 1);
    Metadata.set(AlternativeBase, "value", 2);

    expect(Metadata.get(LeafAncestor, "value")).toBe(1);
    expect(resolvedEntry(LeafAncestor)).toBeDefined();
    Object.setPrototypeOf(MiddleAncestor, AlternativeBase);
    expect(Metadata.get(LeafAncestor, "value")).toBe(2);
    expect(resolvedEntry(LeafAncestor)).toBeDefined();
    expect(resolvedEntry(LeafAncestor).values.get("value")).toBe(2);
  });

  it("ancestor constructor renames must not serve stale cached values", () => {
    class RenameBase {}
    class RenameLeaf extends RenameBase {}
    Metadata.set(RenameBase, "schema", { base: true });
    Metadata.set(RenameLeaf, "schema", { leaf: true });

    expect(Metadata.get(RenameLeaf, "schema")).toEqual({
      base: true,
      leaf: true,
    });
    expect(resolvedEntry(RenameLeaf)).toBeDefined();
    Object.defineProperty(RenameBase, "name", { value: "RenamedAfter" });
    expect(Metadata.get(RenameLeaf, "schema")).toEqual({ leaf: true });
    expect(resolvedEntry(RenameLeaf).values.get("schema")).toEqual({
      leaf: true,
    });
  });
});
