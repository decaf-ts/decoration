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

function expectNoPollution(): void {
  expect(hasOwn(Object.prototype, POLLUTION_MARKER)).toBe(false);
  expect(({} as any)[POLLUTION_MARKER]).toBeUndefined();
  expect(hasOwn(Function.prototype, POLLUTION_MARKER)).toBe(false);
}

describe("metadata prototype pollution hardening", () => {
  afterEach(() => {
    delete (Object.prototype as any)[POLLUTION_MARKER];
    delete (Function.prototype as any)[POLLUTION_MARKER];
  });

  describe("Metadata.set and Metadata.get", () => {
    it("ignores __proto__ paths without polluting Object.prototype", () => {
      class Target {}

      Metadata.set(Target as any, "__proto__.polluted", "x");

      expectNoPollution();
      expect(hasOwn(Target.prototype, POLLUTION_MARKER)).toBe(false);
      expect((Target.prototype as any)[POLLUTION_MARKER]).toBeUndefined();
      expect(
        Metadata.get(Target as any, "__proto__.polluted")
      ).toBeUndefined();
    });

    it("ignores constructor.prototype and prototype paths without mutating prototypes", () => {
      class Target {}
      const targetPrototype = Target.prototype;
      const targetPrototypeParent = Object.getPrototypeOf(targetPrototype);

      Metadata.set(Target as any, "constructor.prototype.polluted", "x");
      Metadata.set(Target as any, "prototype.polluted", "x");

      expectNoPollution();
      expect(hasOwn(targetPrototype, POLLUTION_MARKER)).toBe(false);
      expect((Target as any)[POLLUTION_MARKER]).toBeUndefined();
      expect((targetPrototype as any)[POLLUTION_MARKER]).toBeUndefined();
      expect(Object.getPrototypeOf(targetPrototype)).toBe(
        targetPrototypeParent
      );
      expect(
        Metadata.get(Target as any, "constructor.prototype.polluted")
      ).toBeUndefined();
      expect(
        Metadata.get(Target as any, "prototype.polluted")
      ).toBeUndefined();
    });

    it("returns undefined for dangerous segments without traversing constructor or prototype", () => {
      class Target {}

      Metadata.set(Target as any, "properties.name", String);

      expect(Metadata.get(Target as any, "properties.name")).toBe(String);
      expect(Metadata.get(Target as any, "__proto__")).toBeUndefined();
      expect(Metadata.get(Target as any, "constructor")).toBeUndefined();
      expect(Metadata.get(Target as any, "prototype")).toBeUndefined();
      expect(
        Metadata.get(Target as any, "__proto__.polluted")
      ).toBeUndefined();
      expect(
        Metadata.get(Target as any, "constructor.prototype.polluted")
      ).toBeUndefined();
      expect(Metadata.get(Target as any, "prototype.polluted")).toBeUndefined();
      expect(
        Metadata.get(Target as any, "properties.__proto__")
      ).toBeUndefined();
      expect(
        Metadata.get(Target as any, "properties.constructor")
      ).toBeUndefined();
      expect(
        Metadata.get(Target as any, "properties.prototype")
      ).toBeUndefined();
      expectNoPollution();
    });
  });

  describe("setValueBySplitter", () => {
    const dangerousPaths = [
      "__proto__",
      "constructor",
      "prototype",
      "__proto__.polluted",
      "constructor.polluted",
      "prototype.polluted",
      "__proto__.polluted.polluted",
      "constructor.prototype.polluted",
      "prototype.constructor.polluted",
      "safe.__proto__.polluted",
      "safe.constructor.polluted",
      "safe.prototype.polluted",
    ];

    it.each(dangerousPaths)(
      "%s is rejected at leaf and intermediate positions as a no-op",
      (path) => {
        const target: Record<string, any> = {};
        const ownKeysBefore = Reflect.ownKeys(target);
        const targetPrototypeBefore = Object.getPrototypeOf(target);
        class Target {}

        setValueBySplitter(target, path, "x");

        expect(Reflect.ownKeys(target)).toEqual(ownKeysBefore);
        expect(Object.getPrototypeOf(target)).toBe(targetPrototypeBefore);
        expectNoPollution();

        Metadata.set(Target as any, path, "x");

        expectNoPollution();
        expect(hasOwn(Target.prototype, POLLUTION_MARKER)).toBe(false);
        expect(Metadata.get(Target as any, path)).toBeUndefined();
      }
    );

    it("does not retarget an object prototype when assigning a dangerous leaf", () => {
      const target: Record<string, any> = {};
      const marker = { polluted: true };

      setValueBySplitter(target, "__proto__", marker);
      expect(Object.getPrototypeOf(target)).toBe(Object.prototype);
      expectNoPollution();

      class Constructed {}

      const constructedTarget: Record<string, any> = {};
      setValueBySplitter(constructedTarget, "prototype", "x");
      expect(hasOwn(constructedTarget, "prototype")).toBe(false);
      setValueBySplitter(constructedTarget, "constructor", "x");
      expect(hasOwn(constructedTarget, "constructor")).toBe(false);
      expect(hasOwn(Constructed, "prototype")).toBe(true);
      expectNoPollution();
    });
  });

  describe("getValueBySplitter", () => {
    const dangerousPaths = [
      "__proto__",
      "__proto__.polluted",
      "constructor",
      "constructor.prototype.polluted",
      "prototype",
      "prototype.polluted",
      "safe.__proto__.polluted",
      "safe.constructor.polluted",
      "safe.prototype.polluted",
    ];

    it.each(dangerousPaths)(
      "%s returns undefined even when matching own segments exist",
      (path) => {
        const data: Record<string, any> = {
          constructor: { prototype: { polluted: "leaked" }, polluted: "leaked" },
          prototype: { polluted: "leaked" },
          safe: {
            constructor: { polluted: "leaked" },
            prototype: { polluted: "leaked" },
          },
        };
        Object.defineProperty(data, "__proto__", {
          value: { polluted: "leaked", nested: { polluted: "leaked" } },
          writable: true,
          enumerable: true,
          configurable: true,
        });
        Object.defineProperty(data.safe, "__proto__", {
          value: { polluted: "leaked" },
          writable: true,
          enumerable: true,
          configurable: true,
        });

        expect(getValueBySplitter(data, path)).toBeUndefined();
      }
    );

    it("does not traverse inherited intermediate properties", () => {
      const inherited = { secret: "inherited" };
      const data = Object.create({ inherited }) as Record<string, any>;

      expect(getValueBySplitter(data, "inherited.secret")).toBeUndefined();
    });
  });

  describe("safe nested metadata paths", () => {
    it("sets and gets properties.<name>, description.class, and methods paths", () => {
      class User {}

      Metadata.set(User as any, `${DecorationKeys.PROPERTIES}.name`, String);
      Metadata.set(
        User as any,
        `${DecorationKeys.DESCRIPTION}.${DecorationKeys.CLASS}`,
        "A user"
      );
      Metadata.set(
        User as any,
        `${DecorationKeys.METHODS}.run.${DecorationKeys.DESIGN_PARAMS}`,
        [Number]
      );
      Metadata.set(
        User as any,
        `${DecorationKeys.METHODS}.run.${DecorationKeys.DESIGN_RETURN}`,
        String
      );

      expect(Metadata.get(User as any, "properties.name")).toBe(String);
      expect(Metadata.get(User as any, "properties.missing")).toBeUndefined();
      expect(Metadata.description(User as any)).toBe("A user");
      expect(Metadata.properties(User as any)).toEqual(["name"]);
      expect(
        Metadata.get(User as any, "methods.run.design:paramtypes")
      ).toEqual([Number]);
      expect(Metadata.get(User as any, "methods.run.design:returntype")).toBe(
        String
      );
      expect(Metadata.methods(User as any)).toEqual(["run"]);
      expect(
        Metadata.get(User as any, "__proto__.polluted")
      ).toBeUndefined();
      expectNoPollution();
    });

    it("creates null-prototype intermediates and own data properties for splitter writes", () => {
      const target: Record<string, any> = {};

      setValueBySplitter(target, "properties.name.first", String);

      const propertiesDescriptor = Object.getOwnPropertyDescriptor(
        target,
        "properties"
      );
      expect(propertiesDescriptor).toBeDefined();
      expect(propertiesDescriptor?.writable).toBe(true);
      expect(propertiesDescriptor?.enumerable).toBe(true);
      expect(propertiesDescriptor?.configurable).toBe(true);
      expect("get" in (propertiesDescriptor as object)).toBe(false);
      expect("set" in (propertiesDescriptor as object)).toBe(false);

      const properties = propertiesDescriptor?.value;
      expect(Object.getPrototypeOf(properties)).toBeNull();

      const nameDescriptor = Object.getOwnPropertyDescriptor(
        properties,
        "name"
      );
      expect(nameDescriptor).toBeDefined();
      expect(nameDescriptor?.writable).toBe(true);
      expect(nameDescriptor?.enumerable).toBe(true);
      expect(nameDescriptor?.configurable).toBe(true);

      const nameContainer = nameDescriptor?.value;
      expect(Object.getPrototypeOf(nameContainer)).toBeNull();

      expect(
        Object.getOwnPropertyDescriptor(nameContainer, "first")
      ).toEqual({
        value: String,
        writable: true,
        enumerable: true,
        configurable: true,
      });
      expect(getValueBySplitter(target, "properties.name.first")).toBe(String);
    });

    it("reuses own null-prototype intermediates without overwriting them", () => {
      const target: Record<string, any> = {};

      setValueBySplitter(target, "properties.first", String);
      const container = target.properties;
      setValueBySplitter(target, "properties.second", Number);

      expect(target.properties).toBe(container);
      expect(Object.getPrototypeOf(container)).toBeNull();
      expect(Object.keys(container)).toEqual(["first", "second"]);
      expect(container.first).toBe(String);
      expect(container.second).toBe(Number);
    });

    it("does not mutate inherited intermediate objects when writing a path", () => {
      const inherited = { value: "proto" };
      const target = Object.create({ nested: inherited }) as Record<
        string,
        any
      >;
      const inheritedDescriptorBefore = Object.getOwnPropertyDescriptor(
        inherited,
        "value"
      );

      setValueBySplitter(target, "nested.value", "own");

      expect(hasOwn(target, "nested")).toBe(true);
      expect(target.nested).not.toBe(inherited);
      expect(Object.getPrototypeOf(target.nested)).toBeNull();
      expect(target.nested.value).toBe("own");
      expect(inherited.value).toBe("proto");
      expect(Object.getOwnPropertyDescriptor(inherited, "value")).toEqual(
        inheritedDescriptorBefore
      );
    });

    it("exposes null-prototype metadata intermediates and data properties through Metadata", () => {
      class User {}

      Metadata.set(User as any, "properties.name", String);

      const descriptor = Object.getOwnPropertyDescriptor(
        User,
        DecorationKeys.REFLECT
      );
      expect(descriptor).toBeDefined();
      const mirror = descriptor?.value as Record<string, any>;
      expect(Object.getPrototypeOf(mirror.properties)).toBeNull();
      expect(Object.getOwnPropertyDescriptor(mirror.properties, "name")).toEqual(
        {
          value: String,
          writable: true,
          enumerable: true,
          configurable: true,
        }
      );
    });
  });

  describe("custom splitter", () => {
    it("rejects dangerous segments with a custom splitter", () => {
      const target: Record<string, any> = {};

      setValueBySplitter(target, "safe|__proto__|polluted", "x", "|");
      setValueBySplitter(target, "constructor|prototype|polluted", "x", "|");

      expect(Reflect.ownKeys(target)).toEqual([]);
      expectNoPollution();
      expect(
        getValueBySplitter(
          { constructor: { prototype: { polluted: "leaked" } } },
          "constructor|prototype|polluted",
          "|"
        )
      ).toBeUndefined();
    });

    it("preserves safe nested writes and reads with a custom splitter", () => {
      const target: Record<string, any> = {};

      setValueBySplitter(target, "description|class", "custom-split", "|");

      expect(getValueBySplitter(target, "description|class", "|")).toBe(
        "custom-split"
      );
      expect(Object.getPrototypeOf(target.description)).toBeNull();
      expect(Object.getOwnPropertyDescriptor(target.description, "class")).toEqual(
        {
          value: "custom-split",
          writable: true,
          enumerable: true,
          configurable: true,
        }
      );
    });

    it("preserves Metadata custom splitter behavior", () => {
      const previousSplitter = Metadata.splitter;

      try {
        Metadata.splitter = "|";
        class SplitTarget {}

        Metadata.set(SplitTarget as any, "properties|email", String);
        Metadata.set(SplitTarget as any, "description|class", "Split target");

        expect(Metadata.get(SplitTarget as any, "properties|email")).toBe(
          String
        );
        expect(Metadata.get(SplitTarget as any, "description|class")).toBe(
          "Split target"
        );
        expect(Metadata.properties(SplitTarget as any)).toEqual(["email"]);
        expect(Metadata.description(SplitTarget as any)).toBe("Split target");
        expectNoPollution();
      } finally {
        Metadata.splitter = previousSplitter;
      }
    });
  });
});
