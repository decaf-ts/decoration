import { Metadata } from "../../src";
import { DecorationKeys, DecorationState } from "../../src/constants";
import * as metadataLink from "../../src/decoration/metadataLink";

function resolvedEntry(ctor: any) {
  return (Metadata as any)._resolved.get(ctor);
}

describe("resolved metadata cache deep-freeze audit", () => {
  afterEach(() => jest.restoreAllMocks());

  it("deep-freezes cached keyed and whole resolved values, including arrays-of-objects", () => {
    class FreezeTarget {}
    const backing = {
      nested: { depth: { flag: true } },
      list: [
        { id: 1, tags: ["a"] },
        { id: 2, tags: ["b"] },
      ],
      matrix: [[{ cell: 1 }]],
    };
    Metadata.set(FreezeTarget, "schema", backing);

    const first = Metadata.get(FreezeTarget, "schema");
    expect(first).toEqual(backing);

    const entry = resolvedEntry(FreezeTarget);
    expect(entry).toBeDefined();
    const cached = entry.values.get("schema");
    expect(cached).not.toBe(backing);
    expect(Object.isFrozen(cached)).toBe(true);
    expect(Object.isFrozen(cached.nested)).toBe(true);
    expect(Object.isFrozen(cached.nested.depth)).toBe(true);
    expect(Object.isFrozen(cached.list)).toBe(true);
    expect(Object.isFrozen(cached.list[0])).toBe(true);
    expect(Object.isFrozen(cached.list[0].tags)).toBe(true);
    expect(Object.isFrozen(cached.matrix)).toBe(true);
    expect(Object.isFrozen(cached.matrix[0])).toBe(true);
    expect(Object.isFrozen(cached.matrix[0][0])).toBe(true);

    expect(Object.isFrozen(backing)).toBe(false);
    expect(Object.isFrozen(backing.nested)).toBe(false);
    expect(Object.isFrozen(backing.list)).toBe(false);
    expect(Object.isFrozen(backing.list[0])).toBe(false);

    const whole = Metadata.get(FreezeTarget) as any;
    expect(whole.schema).toEqual(backing);
    const wholeCached = entry.values.get(undefined);
    expect(Object.isFrozen(wholeCached)).toBe(true);
    expect(Object.isFrozen(wholeCached.schema)).toBe(true);
    expect(Object.isFrozen(wholeCached.schema.nested)).toBe(true);
    expect(Object.isFrozen(wholeCached.schema.list)).toBe(true);
    expect(Object.isFrozen(wholeCached.schema.list[0])).toBe(true);
    expect(Object.isFrozen(wholeCached.schema.list[0].tags)).toBe(true);
    expect(Object.isFrozen(wholeCached.schema.matrix[0][0])).toBe(true);
  });

  it("returns mutable deep clones from cached keyed and whole reads without affecting cache or backing metadata", () => {
    class MutableCloneTarget {}
    const backing = {
      nested: { depth: { flag: true } },
      list: [
        { id: 1, tags: ["a"] },
        { id: 2, tags: ["b"] },
      ],
      matrix: [[{ cell: 1 }]],
    };
    Metadata.set(MutableCloneTarget, "schema", backing);

    const first = Metadata.get(MutableCloneTarget, "schema");
    expect(Object.isFrozen(first)).toBe(false);
    expect(Object.isFrozen(first.nested)).toBe(false);
    expect(Object.isFrozen(first.nested.depth)).toBe(false);
    expect(Object.isFrozen(first.list)).toBe(false);
    expect(Object.isFrozen(first.list[0])).toBe(false);
    expect(Object.isFrozen(first.list[0].tags)).toBe(false);
    expect(Object.isFrozen(first.matrix[0])).toBe(false);
    expect(Object.isFrozen(first.matrix[0][0])).toBe(false);

    first.nested.depth.flag = false;
    first.list[0].id = 101;
    first.list[0].tags.push("mutated");
    first.list.push({ id: 3, tags: [] });
    first.matrix[0][0].cell = 99;

    const cached = resolvedEntry(MutableCloneTarget).values.get("schema");
    expect(cached).toEqual(backing);
    expect(backing.list[0].id).toBe(1);
    expect(backing.list[0].tags).toEqual(["a"]);
    expect(backing.matrix[0][0].cell).toBe(1);
    expect(Metadata.get(MutableCloneTarget, "schema")).toEqual(backing);
    expect(
      (MutableCloneTarget as any)[Metadata.baseKey].schema
    ).toEqual(backing);

    const whole = Metadata.get(MutableCloneTarget) as any;
    expect(Object.isFrozen(whole)).toBe(false);
    expect(Object.isFrozen(whole.schema)).toBe(false);
    expect(Object.isFrozen(whole.schema.list)).toBe(false);
    expect(Object.isFrozen(whole.schema.list[0])).toBe(false);
    whole.schema.nested.depth.flag = false;
    whole.schema.list[0].id = 202;
    whole.schema.list.push({ id: 4, tags: [] });
    whole.schema.matrix[0][0].cell = 7;

    expect(Metadata.get(MutableCloneTarget, "schema")).toEqual(backing);
    const wholeAgain = Metadata.get(MutableCloneTarget) as any;
    expect(wholeAgain.schema).toEqual(backing);
    expect(backing.list[0].id).toBe(1);
    expect(backing.list[0].tags).toEqual(["a"]);
    expect(backing.matrix[0][0].cell).toBe(1);
  });

  it("returns mutable defensive clones on the cold first read as well", () => {
    class ColdReadTarget {}
    const backing = { list: [{ id: 1 }], nested: { value: 1 } };
    Metadata.set(ColdReadTarget, "schema", backing);
    expect(resolvedEntry(ColdReadTarget)).toBeUndefined();

    const first = Metadata.get(ColdReadTarget, "schema");
    expect(Object.isFrozen(first)).toBe(false);
    expect(Object.isFrozen(first.list)).toBe(false);
    expect(Object.isFrozen(first.list[0])).toBe(false);
    first.list[0].id = 9;
    first.nested.value = 9;
    first.list.push({ id: 2 });

    expect(backing.list).toEqual([{ id: 1 }]);
    expect(backing.nested.value).toBe(1);
    expect(Metadata.get(ColdReadTarget, "schema")).toEqual(backing);
    expect(resolvedEntry(ColdReadTarget).values.get("schema")).toEqual(
      backing
    );
  });

  it("preserves constructor, Date, RegExp and other non-plain identities while freezing plain containers", () => {
    class CustomValue {}
    class IdentityTarget {}
    const date = new Date("2024-01-02T03:04:05.000Z");
    const regexp = /decaf/gi;
    const instance = new CustomValue();
    const map = new Map<string, any>([["key", { value: 1 }]]);
    const set = new Set<any>([{ value: 2 }]);
    Metadata.set(IdentityTarget, "schema", {
      ctor: String,
      date,
      regexp,
      instance,
      map,
      set,
    });

    const first = Metadata.get(IdentityTarget, "schema");
    const second = Metadata.get(IdentityTarget, "schema");
    for (const value of [first, second]) {
      expect(value.ctor).toBe(String);
      expect(value.date).toBe(date);
      expect(value.regexp).toBe(regexp);
      expect(value.instance).toBe(instance);
      expect(value.map).toBe(map);
      expect(value.set).toBe(set);
    }
    expect(first).not.toBe(second);

    const cached = resolvedEntry(IdentityTarget).values.get("schema");
    expect(cached).not.toBe(first);
    expect(Object.isFrozen(cached)).toBe(true);
    expect(cached.ctor).toBe(String);
    expect(cached.date).toBe(date);
    expect(cached.regexp).toBe(regexp);
    expect(cached.instance).toBe(instance);
    expect(cached.map).toBe(map);
    expect(cached.set).toBe(set);
    expect(Object.isFrozen(date)).toBe(false);
    expect(Object.isFrozen(regexp)).toBe(false);
    expect(Object.isFrozen(instance)).toBe(false);
    expect(Object.isFrozen(map)).toBe(false);
    expect(Object.isFrozen(set)).toBe(false);
    expect(Object.isFrozen(cached.date)).toBe(false);
  });

  it("preserves direct non-plain value identities without freezing them", () => {
    class DirectNonPlain {}
    const date = new Date("2020-05-06T07:08:09.000Z");
    const regexp = /identity/;
    const fn = function identity() {
      return 1;
    };
    Metadata.set(DirectNonPlain, "date", date);
    Metadata.set(DirectNonPlain, "regexp", regexp);
    Metadata.set(DirectNonPlain, "ctor", String);
    Metadata.set(DirectNonPlain, "fn", fn);

    for (let i = 0; i < 2; i++) {
      expect(Metadata.get(DirectNonPlain, "date")).toBe(date);
      expect(Metadata.get(DirectNonPlain, "regexp")).toBe(regexp);
      expect(Metadata.get(DirectNonPlain, "ctor")).toBe(String);
      expect(Metadata.get(DirectNonPlain, "fn")).toBe(fn);
    }

    const entry = resolvedEntry(DirectNonPlain);
    expect(entry.values.get("date")).toBe(date);
    expect(entry.values.get("regexp")).toBe(regexp);
    expect(entry.values.get("ctor")).toBe(String);
    expect(entry.values.get("fn")).toBe(fn);
    expect(Object.isFrozen(date)).toBe(false);
    expect(Object.isFrozen(regexp)).toBe(false);
    expect(Object.isFrozen(fn)).toBe(false);
  });

  it("deep-freezes cached values stored under symbol keys", () => {
    class SymbolFreezeTarget {}
    const key = Symbol("schema");
    (Metadata as any).innerSet(Metadata.Symbol(SymbolFreezeTarget), key, {
      nested: { value: 1 },
      list: [{ value: 2 }],
    });
    const returned = (Metadata.get as any)(SymbolFreezeTarget, key);
    expect(returned).toEqual({ nested: { value: 1 }, list: [{ value: 2 }] });
    const cached = resolvedEntry(SymbolFreezeTarget).values.get(key);
    expect(Object.isFrozen(cached)).toBe(true);
    expect(Object.isFrozen(cached.nested)).toBe(true);
    expect(Object.isFrozen(cached.list)).toBe(true);
    expect(Object.isFrozen(cached.list[0])).toBe(true);
    expect(Object.isFrozen(returned)).toBe(false);
    expect(Object.isFrozen(returned.nested)).toBe(false);
    expect(Object.isFrozen(returned.list[0])).toBe(false);
    returned.nested.value = 99;
    returned.list[0].value = 99;
    expect((Metadata.get as any)(SymbolFreezeTarget, key)).toEqual({
      nested: { value: 1 },
      list: [{ value: 2 }],
    });
  });

  it("does not cache or freeze pending reads and keeps nested plain objects isolated", () => {
    class PendingReadTarget {}
    const backing = { nested: { value: 1 } };
    Metadata.set(PendingReadTarget, "schema", backing);
    Metadata.set(
      PendingReadTarget,
      DecorationKeys.DECORATION,
      DecorationState.PENDING
    );
    const resolver = jest
      .spyOn(metadataLink, "resolvePendingDecorators")
      .mockImplementation(() => {});

    const first = Metadata.get(PendingReadTarget, "schema");
    const second = Metadata.get(PendingReadTarget, "schema");
    expect(resolver).toHaveBeenCalledTimes(2);
    expect(resolvedEntry(PendingReadTarget)).toBeUndefined();
    expect(Object.isFrozen(first)).toBe(false);
    expect(Object.isFrozen(first.nested)).toBe(false);
    first.nested.value = 2;
    expect(backing.nested.value).toBe(1);
    expect(second.nested.value).toBe(1);
  });

  it("does not cache or freeze pending reads and isolates backing array-of-objects entries", () => {
    class PendingArrayAliasTarget {}
    const backing = { list: [{ id: 1 }] };
    Metadata.set(PendingArrayAliasTarget, "schema", backing);
    Metadata.set(
      PendingArrayAliasTarget,
      DecorationKeys.DECORATION,
      DecorationState.PENDING
    );
    const resolver = jest
      .spyOn(metadataLink, "resolvePendingDecorators")
      .mockImplementation(() => {});

    const returned = Metadata.get(PendingArrayAliasTarget, "schema");
    expect(resolvedEntry(PendingArrayAliasTarget)).toBeUndefined();
    expect(Object.isFrozen(returned)).toBe(false);
    expect(Object.isFrozen(returned.list)).toBe(false);
    expect(Object.isFrozen(returned.list[0])).toBe(false);
    expect(returned.list[0]).not.toBe(backing.list[0]);
    returned.list[0].id = 99;
    expect(backing.list[0].id).toBe(1);
    expect(Metadata.get(PendingArrayAliasTarget, "schema").list[0].id).toBe(1);
    expect(resolvedEntry(PendingArrayAliasTarget)).toBeUndefined();
    expect(resolver).toHaveBeenCalledTimes(2);
  });

  it("does not cache or freeze ongoing reads and keeps nested plain objects isolated", () => {
    class OngoingReadTarget {}
    const backing = { nested: { value: 1 } };
    Metadata.set(OngoingReadTarget, "schema", backing);
    Metadata.set(
      OngoingReadTarget,
      DecorationKeys.DECORATION,
      DecorationState.ONGOING
    );

    const first = Metadata.get(OngoingReadTarget, "schema");
    const second = Metadata.get(OngoingReadTarget, "schema");
    expect(resolvedEntry(OngoingReadTarget)).toBeUndefined();
    expect(Object.isFrozen(first)).toBe(false);
    expect(Object.isFrozen(first.nested)).toBe(false);
    first.nested.value = 2;
    expect(backing.nested.value).toBe(1);
    expect(second.nested.value).toBe(1);
  });
});
