import { Metadata } from "../../src";
import { DecorationKeys, DecorationState } from "../../src/constants";
import * as metadataLink from "../../src/decoration/metadataLink";

describe("resolved metadata cache", () => {
  afterEach(() => jest.restoreAllMocks());

  it("resolves inherited values once per key, including missing keys", () => {
    class CachedBase {}
    class CachedChild extends CachedBase {}
    Metadata.set(CachedBase, "schema", { base: true });
    Metadata.set(CachedChild, "schema", { child: true });
    const merge = jest.spyOn(Metadata as any, "mergeMetadataChain");
    const collect = jest.spyOn(Metadata as any, "collectConstructorChain");
    expect(Metadata.get(CachedChild, "schema")).toEqual({
      base: true,
      child: true,
    });
    expect(Metadata.get(CachedChild, "schema")).toEqual({
      base: true,
      child: true,
    });
    expect(merge).toHaveBeenCalledTimes(1);
    expect(Metadata.get(CachedChild, "missing")).toBeUndefined();
    expect(Metadata.get(CachedChild, "missing")).toBeUndefined();
    expect(collect).toHaveBeenCalledTimes(1);
  });

  it("invalidates derived values and cached misses when the base changes", () => {
    class MutableBase {}
    class MutableChild extends MutableBase {}
    expect(Metadata.get(MutableChild, "schema.value")).toBeUndefined();
    const revision = (Metadata as any)._revision;
    Metadata.set(MutableBase, "schema.value", 1);
    expect((Metadata as any)._revision).toBeGreaterThan(revision);
    expect(Metadata.get(MutableChild, "schema.value")).toBe(1);
    Metadata.set(MutableBase, "schema.value", 2);
    expect(Metadata.get(MutableChild, "schema.value")).toBe(2);
  });

  it("retains keyed inheritance semantics when a child leaf is undefined", () => {
    class DefinedBase {}
    class UndefinedChild extends DefinedBase {}
    Metadata.set(DefinedBase, "schema.value", 1);
    Metadata.set(UndefinedChild, "schema.value", undefined);
    for (let i = 0; i < 2; i++) {
      expect(Metadata.get(UndefinedChild, "schema.value")).toBe(1);
      expect(Metadata.get(UndefinedChild, "schema")).toEqual({
        value: undefined,
      });
    }
  });

  it("keeps cold and warm public objects and arrays independent", () => {
    class DefensiveCopies {}
    Metadata.set(DefensiveCopies, "schema", {
      nested: { value: 1 },
      list: [1, 2],
    });
    const first = Metadata.get(DefensiveCopies, "schema");
    first.nested.value = 9;
    first.list.push(3);
    const second = Metadata.get(DefensiveCopies, "schema");
    second.nested.value = 8;
    second.list.pop();
    expect(Metadata.get(DefensiveCopies, "schema")).toEqual({
      nested: { value: 1 },
      list: [1, 2],
    });
    Metadata.get(DefensiveCopies, "schema.list").push(4);
    expect(Metadata.get(DefensiveCopies, "schema.list")).toEqual([1, 2]);
    const whole = Metadata.get(DefensiveCopies) as any;
    whole.schema.nested.value = 0;
    expect((Metadata.get(DefensiveCopies) as any).schema.nested.value).toBe(1);
  });

  it("retains constructor and non-plain value identities", () => {
    class ValueIdentity {}
    const date = new Date();
    const regexp = /test/;
    Metadata.set(ValueIdentity, "schema", { type: String, date, regexp });
    for (let i = 0; i < 2; i++) {
      const value = Metadata.get(ValueIdentity, "schema");
      expect(value.type).toBe(String);
      expect(value.date).toBe(date);
      expect(value.regexp).toBe(regexp);
    }
  });

  it("resolves pending decorators before caching their result", () => {
    class PendingMetadata {}
    Metadata.set(
      PendingMetadata,
      DecorationKeys.DECORATION,
      DecorationState.PENDING
    );
    const resolver = jest
      .spyOn(metadataLink, "resolvePendingDecorators")
      .mockImplementation((model) => {
        if (model === PendingMetadata) {
          Metadata.set(model, "schema.value", "resolved");
          Metadata.set(model, DecorationKeys.DECORATION, true);
        }
      });
    expect(Metadata.get(PendingMetadata, "schema.value")).toBe("resolved");
    expect(Metadata.get(PendingMetadata, "schema.value")).toBe("resolved");
    expect(resolver).toHaveBeenCalledTimes(1);
  });

  it("does not cache unresolved pending decorators", () => {
    class StillPending {}
    Metadata.set(
      StillPending,
      DecorationKeys.DECORATION,
      DecorationState.PENDING
    );
    const resolver = jest
      .spyOn(metadataLink, "resolvePendingDecorators")
      .mockImplementation(() => {});
    Metadata.get(StillPending, "missing");
    Metadata.get(StillPending, "missing");
    expect(resolver).toHaveBeenCalledTimes(2);
  });

  it("does not cache decorators while they are being applied", () => {
    class ApplyingMetadata {}
    Metadata.set(
      ApplyingMetadata,
      DecorationKeys.DECORATION,
      DecorationState.ONGOING
    );
    const merge = jest.spyOn(Metadata as any, "mergeMetadataChain");
    Metadata.get(ApplyingMetadata);
    Metadata.get(ApplyingMetadata);
    expect(merge).toHaveBeenCalledTimes(2);
  });

  it("keeps symbol-key lookups separate from string-key lookups", () => {
    class SymbolMetadata {}
    const key = Symbol("schema");
    (Metadata as any).innerSet(Metadata.Symbol(SymbolMetadata), key, {
      value: 1,
    });
    Metadata.set(SymbolMetadata, "schema", { value: 2 });
    const get = Metadata.get.bind(Metadata) as (
      model: typeof SymbolMetadata,
      key: string | symbol
    ) => any;
    for (let i = 0; i < 2; i++) {
      expect(get(SymbolMetadata, key)).toEqual({ value: 1 });
      expect(get(SymbolMetadata, "schema")).toEqual({ value: 2 });
    }
  });

  it("refreshes inherited metadata after a direct prototype change", () => {
    class FirstParent {}
    class SecondParent {}
    class ChangedParent extends FirstParent {}
    Metadata.set(FirstParent, "value", 1);
    Metadata.set(SecondParent, "value", 2);
    expect(Metadata.get(ChangedParent, "value")).toBe(1);
    Object.setPrototypeOf(ChangedParent, SecondParent);
    expect(Metadata.get(ChangedParent, "value")).toBe(2);
  });

  it("detects metadata store replacement", () => {
    class ResetStore {}
    Metadata.set(ResetStore, "value", 1);
    expect(Metadata.get(ResetStore, "value")).toBe(1);
    const store = (Metadata as any)._metadata;
    try {
      (Metadata as any)._metadata = {};
      expect(Metadata.get(ResetStore, "value")).toBeUndefined();
    } finally {
      (Metadata as any)._metadata = store;
    }
    expect(Metadata.get(ResetStore, "value")).toBe(1);
  });

  it("detects splitter changes without metadata writes", () => {
    class DifferentSplitter {}
    Metadata.set(DifferentSplitter, "nested.value", 1);
    expect(Metadata.get(DifferentSplitter, "nested.value")).toBe(1);
    const splitter = Metadata.splitter;
    try {
      Metadata.splitter = "/";
      expect(Metadata.get(DifferentSplitter, "nested.value")).toBeUndefined();
      expect(Metadata.get(DifferentSplitter, "nested/value")).toBe(1);
    } finally {
      Metadata.splitter = splitter;
    }
    expect(Metadata.get(DifferentSplitter, "nested.value")).toBe(1);
  });

  it("resolves constructor aliases registered after a cached read", () => {
    class AliasSource {}
    class AliasTarget {}
    Metadata.set(AliasSource, "value", "source");
    Metadata.set(AliasTarget, "value", "target");
    expect(Metadata.get(AliasSource, "value")).toBe("source");
    Metadata.set(AliasSource, DecorationKeys.CONSTRUCTOR, AliasTarget);
    expect(Metadata.get(AliasSource, "value")).toBe("target");
  });

  it("detects a renamed constructor", () => {
    class RenamedMetadata {}
    Metadata.set(RenamedMetadata, "value", 1);
    expect(Metadata.get(RenamedMetadata, "value")).toBe(1);
    Object.defineProperty(RenamedMetadata, "name", {
      value: "RenamedMetadataAfter",
    });
    expect(Metadata.get(RenamedMetadata, "value")).toBeUndefined();
  });

  it("supports explicit invalidation after direct mirrored writes", () => {
    class MirroredMutation {}
    Metadata.set(MirroredMutation, "value", 1);
    expect(Metadata.get(MirroredMutation, "value")).toBe(1);
    (MirroredMutation as any)[Metadata.baseKey].value = 2;
    (Metadata as any).invalidate();
    expect(Metadata.get(MirroredMutation, "value")).toBe(2);
  });

  it("keeps string-handle lookups live", () => {
    Metadata.set("metadata-cache-handle", "value", 1);
    expect(Metadata.get("metadata-cache-handle" as any, "value")).toBe(1);
    Metadata.set("metadata-cache-handle", "value", 2);
    expect(Metadata.get("metadata-cache-handle" as any, "value")).toBe(2);
  });
});
