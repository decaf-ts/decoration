import "reflect-metadata";
import {
  DecorationKeys,
  Metadata,
  getValueBySplitter,
  setValueBySplitter,
} from "../../src";

const POLLUTION_MARKER = "polluted";

function hasOwn(target: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

function resetPollutionMarker(): void {
  delete (Object.prototype as any)[POLLUTION_MARKER];
  delete (Function.prototype as any)[POLLUTION_MARKER];
}

describe("metadata splitter edge cases", () => {
  afterEach(() => {
    resetPollutionMarker();
  });

  describe("own object intermediates are never written into", () => {
    it("replaces an Object.prototype intermediate instead of polluting it", () => {
      const target: Record<string, any> = { x: Object.prototype };

      setValueBySplitter(target, `x.${POLLUTION_MARKER}`, "yes");

      expect(hasOwn(Object.prototype, POLLUTION_MARKER)).toBe(false);
      expect(({} as any)[POLLUTION_MARKER]).toBeUndefined();
      expect(target.x).not.toBe(Object.prototype);
      expect(hasOwn(target, "x")).toBe(true);
      expect(Object.getPrototypeOf(target.x)).toBeNull();
      expect(target.x[POLLUTION_MARKER]).toBe("yes");
      expect(hasOwn(target.x, POLLUTION_MARKER)).toBe(true);
    });

    it("replaces a class prototype intermediate instead of polluting it", () => {
      class SplitterProtoVictim {}
      const victimPrototype = SplitterProtoVictim.prototype;
      const target: Record<string, any> = { x: victimPrototype };

      setValueBySplitter(target, `x.${POLLUTION_MARKER}`, "yes");

      expect(hasOwn(victimPrototype, POLLUTION_MARKER)).toBe(false);
      expect((victimPrototype as any)[POLLUTION_MARKER]).toBeUndefined();
      expect(target.x).not.toBe(victimPrototype);
      expect(Object.getPrototypeOf(target.x)).toBeNull();
      expect(target.x[POLLUTION_MARKER]).toBe("yes");
    });

    it("replaces a Function.prototype intermediate instead of polluting it", () => {
      const target: Record<string, any> = { x: Function.prototype };

      setValueBySplitter(target, `x.${POLLUTION_MARKER}`, "yes");

      expect(hasOwn(Function.prototype, POLLUTION_MARKER)).toBe(false);
      expect((Function.prototype as any)[POLLUTION_MARKER]).toBeUndefined();
      expect(target.x).not.toBe(Function.prototype);
      expect(Object.getPrototypeOf(target.x)).toBeNull();
      expect(target.x[POLLUTION_MARKER]).toBe("yes");
    });

    it("does not pollute Object.prototype through Metadata properties writes", () => {
      class MetaProtoIntermediate {}

      Metadata.set(MetaProtoIntermediate as any, "properties", Object.prototype);
      Metadata.set(
        MetaProtoIntermediate as any,
        `properties.${POLLUTION_MARKER}`,
        "yes"
      );

      expect(hasOwn(Object.prototype, POLLUTION_MARKER)).toBe(false);
      expect(({} as any)[POLLUTION_MARKER]).toBeUndefined();
      expect(
        Metadata.get(
          MetaProtoIntermediate as any,
          `properties.${POLLUTION_MARKER}`
        )
      ).toBe("yes");
    });

    it("does not mutate a caller plain object intermediate but preserves its data", () => {
      const base = { keep: 1 };
      const target: Record<string, any> = { x: base };

      setValueBySplitter(target, "x.added", 2);

      expect(base).toEqual({ keep: 1 });
      expect(hasOwn(base, "added")).toBe(false);
      expect(target.x).not.toBe(base);
      expect(Object.getPrototypeOf(target.x)).toBeNull();
      expect(target.x.keep).toBe(1);
      expect(target.x.added).toBe(2);
    });

    it("preserves prior plain-object metadata through Metadata and does not mutate it", () => {
      class MetaPlainCopy {}
      const base = { keep: 1 };

      Metadata.set(MetaPlainCopy as any, "properties", base);
      Metadata.set(MetaPlainCopy as any, "properties.added", 2);

      expect(base).toEqual({ keep: 1 });
      expect(hasOwn(base, "added")).toBe(false);
      expect(Metadata.get(MetaPlainCopy as any, "properties.keep")).toBe(1);
      expect(Metadata.get(MetaPlainCopy as any, "properties.added")).toBe(2);
      const mirror = (MetaPlainCopy as any)[DecorationKeys.REFLECT];
      expect(mirror.properties).not.toBe(base);
      expect(Object.getPrototypeOf(mirror.properties)).toBeNull();
      expect(mirror.properties.keep).toBe(1);
      expect(mirror.properties.added).toBe(2);
    });

    it("still reuses metadata-created null-prototype intermediates", () => {
      const target: Record<string, any> = {};

      setValueBySplitter(target, "properties.first", String);
      const container = target.properties;
      setValueBySplitter(target, "properties.second", Number);

      expect(container).not.toBeUndefined();
      expect(Object.getPrototypeOf(container)).toBeNull();
      expect(target.properties).toBe(container);
      expect(Object.keys(container)).toEqual(["first", "second"]);
      expect(container.first).toBe(String);
      expect(container.second).toBe(Number);
    });
  });

  describe("rejected properties.* writes do not mutate the property index", () => {
    it("keeps the index unchanged after rejected writes on an existing class", () => {
      class RejectedPropertyIndex {}

      Metadata.set(RejectedPropertyIndex as any, "properties.name", String);
      Metadata.set(
        RejectedPropertyIndex as any,
        "properties.__proto__",
        String
      );
      Metadata.set(
        RejectedPropertyIndex as any,
        "properties.constructor",
        String
      );
      Metadata.set(
        RejectedPropertyIndex as any,
        "properties.prototype",
        String
      );

      expect(Metadata.properties(RejectedPropertyIndex as any)).toEqual([
        "name",
      ]);
      expect(
        Metadata.get(RejectedPropertyIndex as any, "properties.__proto__")
      ).toBeUndefined();
      expect(
        Metadata.get(RejectedPropertyIndex as any, "properties.constructor")
      ).toBeUndefined();
      expect(
        Metadata.get(RejectedPropertyIndex as any, "properties.prototype")
      ).toBeUndefined();
    });

    it("leaves the index undefined when only rejected writes are attempted on a fresh class", () => {
      class OnlyRejectedPropertyWrites {}

      Metadata.set(
        OnlyRejectedPropertyWrites as any,
        "properties.__proto__",
        String
      );
      Metadata.set(
        OnlyRejectedPropertyWrites as any,
        "properties.constructor",
        String
      );
      Metadata.set(
        OnlyRejectedPropertyWrites as any,
        "properties.prototype",
        String
      );

      expect(
        Metadata.properties(OnlyRejectedPropertyWrites as any)
      ).toBeUndefined();
    });

    it("lists only safe keys from a whole-object properties value with own enumerable __proto__", () => {
      class WholeObjectMixedProperties {}
      const value: Record<string, any> = {};
      Object.defineProperty(value, "__proto__", {
        value: { polluted: "x" },
        writable: true,
        enumerable: true,
        configurable: true,
      });
      value.name = String;

      Metadata.set(WholeObjectMixedProperties as any, "properties", value);

      expect(Metadata.properties(WholeObjectMixedProperties as any)).toEqual([
        "name",
      ]);
    });

    it("does not list __proto__ from a whole-object properties value containing only __proto__", () => {
      class WholeObjectOnlyProtoProperties {}
      const value: Record<string, any> = {};
      Object.defineProperty(value, "__proto__", {
        value: { polluted: "x" },
        writable: true,
        enumerable: true,
        configurable: true,
      });

      Metadata.set(WholeObjectOnlyProtoProperties as any, "properties", value);

      const properties = Metadata.properties(WholeObjectOnlyProtoProperties as any);
      expect(properties).not.toContain("__proto__");
      expect(properties).toEqual([]);
    });
  });

  describe("inherited getter is never invoked on write", () => {
    it("does not invoke an inherited getter when creating an own intermediate", () => {
      let invoked = 0;
      const inheritedValue = {};
      const target = Object.create({
        get evil() {
          invoked++;
          return inheritedValue;
        },
      }) as Record<string, any>;

      setValueBySplitter(target, "evil.x", 1);

      expect(invoked).toBe(0);
      expect(hasOwn(target, "evil")).toBe(true);
      expect(Object.getPrototypeOf(target.evil)).toBeNull();
      expect(target.evil.x).toBe(1);
      expect(hasOwn(inheritedValue, "x")).toBe(false);
    });

    it("does not invoke an own accessor getter when replacing an intermediate", () => {
      let invoked = 0;
      const target: Record<string, any> = {};
      Object.defineProperty(target, "evil", {
        get() {
          invoked++;
          return {};
        },
        enumerable: true,
        configurable: true,
      });

      setValueBySplitter(target, "evil.x", 1);

      expect(invoked).toBe(0);
      const descriptor = Object.getOwnPropertyDescriptor(target, "evil");
      expect(descriptor).toBeDefined();
      expect("value" in (descriptor as object)).toBe(true);
      expect("get" in (descriptor as object)).toBe(false);
      expect("set" in (descriptor as object)).toBe(false);
      expect(Object.getPrototypeOf(target.evil)).toBeNull();
      expect(target.evil.x).toBe(1);
    });
  });

  describe("empty-segment parity between get, set, and Metadata", () => {
    it("normalizes repeated separators in setValueBySplitter and getValueBySplitter", () => {
      const target: Record<string, any> = {};

      setValueBySplitter(target, "properties..name", String);

      expect(target.properties.name).toBe(String);
      expect(getValueBySplitter(target, "properties..name")).toBe(String);
      expect(getValueBySplitter(target, "properties.name")).toBe(String);
      expect(getValueBySplitter(target, "")).toBeUndefined();
      expect(getValueBySplitter(target, ".")).toBeUndefined();
      expect(getValueBySplitter(target, "...")).toBeUndefined();
    });

    it("normalizes empty segments for Metadata.set, Metadata.get, and the property index", () => {
      class EmptySegmentMetadata {}

      Metadata.set(EmptySegmentMetadata as any, "properties..name", String);

      expect(
        Metadata.get(EmptySegmentMetadata as any, "properties..name")
      ).toBe(String);
      expect(Metadata.properties(EmptySegmentMetadata as any)).toEqual([
        "name",
      ]);
    });

    it("normalizes empty segments with a custom splitter", () => {
      const target: Record<string, any> = {};

      setValueBySplitter(target, "properties||name", String, "|");

      expect(target.properties.name).toBe(String);
      expect(getValueBySplitter(target, "properties||name", "|")).toBe(String);
      expect(getValueBySplitter(target, "properties|name", "|")).toBe(String);
      expect(getValueBySplitter(target, "|", "|")).toBeUndefined();
      expect(getValueBySplitter(target, "", "|")).toBeUndefined();
    });

    it("normalizes empty segments with Metadata custom splitter", () => {
      const previousSplitter = Metadata.splitter;
      try {
        Metadata.splitter = "|";
        class EmptySegmentCustomMetadata {}

        Metadata.set(
          EmptySegmentCustomMetadata as any,
          "properties||email",
          String
        );

        expect(
          Metadata.get(EmptySegmentCustomMetadata as any, "properties||email")
        ).toBe(String);
        expect(
          Metadata.get(EmptySegmentCustomMetadata as any, "properties|email")
        ).toBe(String);
        expect(
          Metadata.properties(EmptySegmentCustomMetadata as any)
        ).toEqual(["email"]);
      } finally {
        Metadata.splitter = previousSplitter;
      }
    });
  });

  describe("optional QA coverage", () => {
    it("does not invoke an inherited setter and defines an own data property", () => {
      let calls = 0;
      const target = Object.create({
        set trap(_value: any) {
          calls++;
        },
      }) as Record<string, any>;

      setValueBySplitter(target, "trap", "v");

      expect(calls).toBe(0);
      const descriptor = Object.getOwnPropertyDescriptor(target, "trap");
      expect(descriptor).toEqual({
        value: "v",
        writable: true,
        enumerable: true,
        configurable: true,
      });
      expect("get" in (descriptor as object)).toBe(false);
      expect("set" in (descriptor as object)).toBe(false);
    });

    it("rejects inherited properties at leaf and intermediate positions on read", () => {
      let getterCalls = 0;
      const data = Object.create({
        get secret() {
          getterCalls++;
          return "leaked";
        },
      }) as Record<string, any>;

      expect(getValueBySplitter({}, "toString")).toBeUndefined();
      expect(getValueBySplitter({}, "toString.length")).toBeUndefined();
      expect(getValueBySplitter(data, "secret")).toBeUndefined();
      expect(getterCalls).toBe(0);
    });
  });
});
