import "reflect-metadata";
import * as vm from "node:vm";
import { getValueBySplitter, Metadata } from "../../src";

const FORBIDDEN_KEYS = ["__proto__", "prototype", "constructor"];

function hasOwn(target: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

function defineOwnProto(target: object, value: unknown): void {
  Object.defineProperty(target, "__proto__", {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

function resetPollution(): void {
  delete (Object.prototype as any).polluted;
  delete (Function.prototype as any).polluted;
}

describe("metadata value and whole-properties hardening (N1-N3)", () => {
  afterEach(() => {
    resetPollution();
  });

  describe("N1: non-plain whole-object properties listing filters forbidden keys", () => {
    it("lists only safe keys from a class instance with own enumerable __proto__", () => {
      class ClassInstanceProperties {}
      const value = new ClassInstanceProperties() as Record<string, any>;
      value.name = "String";
      defineOwnProto(value, { polluted: "x" });

      Metadata.set(ClassInstanceProperties as any, "properties", value);

      expect(Metadata.properties(ClassInstanceProperties as any)).toEqual([
        "name",
      ]);
      for (const key of FORBIDDEN_KEYS) {
        expect(Metadata.properties(ClassInstanceProperties as any)).not.toContain(
          key
        );
      }
    });

    it("lists only safe keys from an array with own enumerable __proto__", () => {
      class ArrayProperties {}
      const value: any[] = [String, Number];
      defineOwnProto(value, { polluted: "x" });

      Metadata.set(ArrayProperties as any, "properties", value);

      expect(Metadata.properties(ArrayProperties as any)).toEqual(["0", "1"]);
      expect(Metadata.properties(ArrayProperties as any)).not.toContain(
        "__proto__"
      );
    });

    it("lists only safe keys from a cross-realm object with own enumerable __proto__", () => {
      class CrossRealmProperties {}
      const value = vm.runInNewContext(
        `(() => {
          const value = { name: "String" };
          Object.defineProperty(value, "__proto__", {
            value: { polluted: "x" },
            writable: true,
            enumerable: true,
            configurable: true,
          });
          return value;
        })()`
      ) as Record<string, any>;

      expect(Object.getPrototypeOf(value)).not.toBe(Object.prototype);

      Metadata.set(CrossRealmProperties as any, "properties", value);

      expect(Metadata.properties(CrossRealmProperties as any)).toEqual([
        "name",
      ]);
      expect(Metadata.properties(CrossRealmProperties as any)).not.toContain(
        "__proto__"
      );
    });

    it("lists only safe keys from a function with own enumerable __proto__", () => {
      class FunctionProperties {}
      const value = function propertiesValue() {} as unknown as Record<
        string,
        any
      >;
      value.title = "String";
      defineOwnProto(value, { polluted: "x" });

      Metadata.set(FunctionProperties as any, "properties", value);

      expect(Metadata.properties(FunctionProperties as any)).toEqual([
        "title",
      ]);
      expect(Metadata.properties(FunctionProperties as any)).not.toContain(
        "__proto__"
      );
    });

    it("yields an empty list when a non-plain properties value only has forbidden keys", () => {
      class OnlyForbiddenClassProperties {}
      class OnlyForbiddenValue {}
      const value = new OnlyForbiddenValue() as Record<string, any>;
      defineOwnProto(value, { polluted: "x" });

      Metadata.set(OnlyForbiddenClassProperties as any, "properties", value);

      expect(Metadata.properties(OnlyForbiddenClassProperties as any)).toEqual(
        []
      );
    });

    it("filters forbidden keys from the raw properties fallback when no index entry exists for the queried model", () => {
      class RawFallbackBase {}
      class RawFallbackChild extends RawFallbackBase {}
      class RawFallbackValue {}
      const value = new RawFallbackValue() as Record<string, any>;
      value.safe = "ok";
      defineOwnProto(value, { polluted: "x" });
      Object.defineProperty(value, "prototype", {
        value: { polluted: "x" },
        enumerable: true,
        writable: true,
        configurable: true,
      });
      Object.defineProperty(value, "constructor", {
        value: { polluted: "x" },
        enumerable: true,
        writable: true,
        configurable: true,
      });

      Metadata.set(RawFallbackBase as any, "properties", value);

      const baseSymbol = Metadata.Symbol(RawFallbackBase as any);
      const childSymbol = Metadata.Symbol(RawFallbackChild as any);
      expect(baseSymbol).not.toBe(childSymbol);
      expect((Metadata as any)._propertiesIndex[childSymbol]).toBeUndefined();
      expect(Object.keys(Metadata.get(RawFallbackChild as any).properties)).toEqual(
        expect.arrayContaining(FORBIDDEN_KEYS)
      );

      const listed = Metadata.properties(RawFallbackChild as any);
      expect(listed).toEqual(["safe"]);
      for (const key of FORBIDDEN_KEYS) {
        expect(listed).not.toContain(key);
      }
      expect(hasOwn(Object.prototype, "polluted")).toBe(false);
      expect(({} as any).polluted).toBeUndefined();
    });
  });

  describe("N2: whole-object properties clone and merge sanitize prototypes", () => {
    it("sanitizes a JSON.parse __proto__ payload when reading properties", () => {
      class JsonProtoProperties {}
      const parsed = JSON.parse(
        '{"__proto__":{"polluted":"x"},"safe":"ok"}'
      );

      Metadata.set(JsonProtoProperties as any, "properties", parsed);

      const result = Metadata.get(JsonProtoProperties as any, "properties");
      expect(result).toBeDefined();
      expect(result.safe).toBe("ok");
      expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
      expect(result.polluted).toBeUndefined();
      expect(hasOwn(result, "__proto__")).toBe(false);
      expect(hasOwn(Object.prototype, "polluted")).toBe(false);
    });

    it("sanitizes nested properties when reading the whole metadata bucket", () => {
      class JsonProtoBucket {}
      const parsed = JSON.parse(
        '{"__proto__":{"polluted":"x"},"safe":"ok"}'
      );

      Metadata.set(JsonProtoBucket as any, "properties", parsed);

      const bucket = Metadata.get(JsonProtoBucket as any);
      expect(Object.getPrototypeOf(bucket)).toBe(Object.prototype);
      expect(bucket.properties).toBeDefined();
      expect(bucket.properties.safe).toBe("ok");
      expect(Object.getPrototypeOf(bucket.properties)).toBe(Object.prototype);
      expect(bucket.properties.polluted).toBeUndefined();
      expect(hasOwn(bucket.properties, "__proto__")).toBe(false);
      expect(hasOwn(Object.prototype, "polluted")).toBe(false);
    });

    it("lists only safe property keys and leaves Object.prototype untouched", () => {
      class JsonProtoListing {}
      const parsed = JSON.parse(
        '{"__proto__":{"polluted":"x"},"safe":"ok"}'
      );

      Metadata.set(JsonProtoListing as any, "properties", parsed);

      expect(Metadata.properties(JsonProtoListing as any)).toEqual(["safe"]);
      expect(hasOwn(Object.prototype, "polluted")).toBe(false);
      expect(({} as any).polluted).toBeUndefined();
    });

    it("sanitizes nested plain objects with own enumerable __proto__ on read", () => {
      class NestedJsonProto {}
      const inner = JSON.parse(
        '{"__proto__":{"polluted":"x"},"safe":"ok"}'
      );
      const value = { outer: inner, flag: true };

      Metadata.set(NestedJsonProto as any, "custom", value);

      const result = Metadata.get(NestedJsonProto as any, "custom");
      expect(result.flag).toBe(true);
      expect(result.outer.safe).toBe("ok");
      expect(Object.getPrototypeOf(result.outer)).toBe(Object.prototype);
      expect(result.outer.polluted).toBeUndefined();
      expect(hasOwn(result.outer, "__proto__")).toBe(false);
      expect(hasOwn(Object.prototype, "polluted")).toBe(false);
    });

    it("skips forbidden keys when merging inherited metadata", () => {
      class MergeBase {}
      class MergeChild extends MergeBase {}
      Metadata.set(MergeBase as any, "custom", { base: "kept" });
      const childValue = JSON.parse(
        '{"__proto__":{"polluted":"x"},"child":"kept"}'
      );
      Metadata.set(MergeChild as any, "custom", childValue);

      const result = Metadata.get(MergeChild as any, "custom");

      expect(result.base).toBe("kept");
      expect(result.child).toBe("kept");
      expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
      expect(result.polluted).toBeUndefined();
      expect(hasOwn(result, "__proto__")).toBe(false);
      expect(hasOwn(Object.prototype, "polluted")).toBe(false);
    });

    it("does not invoke own accessors when cloning metadata through Metadata.get", () => {
      class CloneAccessorMetadata {}
      let calls = 0;
      const value: Record<string, any> = { safe: "ok" };
      Object.defineProperty(value, "secret", {
        get() {
          calls++;
          return "leaked";
        },
        enumerable: true,
        configurable: true,
      });

      Metadata.set(CloneAccessorMetadata as any, "custom", value);

      const result = Metadata.get(CloneAccessorMetadata as any, "custom");
      expect(calls).toBe(0);
      expect(result.safe).toBe("ok");
      expect(result.secret).toBeUndefined();
      expect(hasOwn(result, "secret")).toBe(false);
    });
  });

  describe("N3: own accessor getters are never invoked on splitter reads", () => {
    it("returns undefined without invoking an own accessor at the leaf", () => {
      let calls = 0;
      const obj: Record<string, any> = {};
      Object.defineProperty(obj, "secret", {
        get() {
          calls++;
          return "leaked";
        },
        enumerable: true,
        configurable: true,
      });

      expect(getValueBySplitter(obj, "secret")).toBeUndefined();
      expect(calls).toBe(0);
    });

    it("returns undefined without invoking an own accessor at an intermediate", () => {
      let calls = 0;
      const obj: Record<string, any> = {};
      Object.defineProperty(obj, "nested", {
        get() {
          calls++;
          return { secret: "leaked" };
        },
        enumerable: true,
        configurable: true,
      });

      expect(getValueBySplitter(obj, "nested.secret")).toBeUndefined();
      expect(calls).toBe(0);
    });

    it("still returns undefined for inherited getters without invoking them", () => {
      let calls = 0;
      const obj = Object.create({
        get inherited() {
          calls++;
          return "leaked";
        },
      }) as Record<string, any>;

      expect(getValueBySplitter(obj, "inherited")).toBeUndefined();
      expect(getValueBySplitter(obj, "inherited.length")).toBeUndefined();
      expect(calls).toBe(0);
    });

    it("resolves own data properties at leaf and intermediate positions", () => {
      const obj: Record<string, any> = {
        outer: { inner: "ok" },
        leaf: "value",
      };

      expect(getValueBySplitter(obj, "leaf")).toBe("value");
      expect(getValueBySplitter(obj, "outer")).toBe(obj.outer);
      expect(getValueBySplitter(obj, "outer.inner")).toBe("ok");
    });

    it("returns undefined for forbidden segments even when own data exists", () => {
      const obj: Record<string, any> = {
        safe: { value: "ok" },
        constructor: { prototype: { polluted: "leaked" } },
      };
      defineOwnProto(obj, { polluted: "leaked" });

      expect(getValueBySplitter(obj, "__proto__.polluted")).toBeUndefined();
      expect(
        getValueBySplitter(obj, "constructor.prototype.polluted")
      ).toBeUndefined();
      expect(getValueBySplitter(obj, "safe.value")).toBe("ok");
      expect(getValueBySplitter(obj, "safe.__proto__.polluted")).toBeUndefined();
    });
  });
});
