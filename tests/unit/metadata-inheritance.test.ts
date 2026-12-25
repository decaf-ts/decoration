import "reflect-metadata";
import {
  DecorationKeys,
  Metadata,
  inheritConstructorStatics,
} from "../../src";

function applyModelDecorator(original: any) {
  const Wrapped: any = function (...args: any[]) {
    return Reflect.construct(original, args, new.target || Wrapped);
  };
  Wrapped.prototype = original.prototype;
  inheritConstructorStatics(Wrapped, original);
  Object.defineProperty(Wrapped, "name", {
    writable: false,
    enumerable: true,
    configurable: true,
    value: original.prototype.constructor.name,
  });
  Metadata.set(Wrapped, DecorationKeys.CONSTRUCTOR, original);
  return Wrapped;
}

function model() {
  return applyModelDecorator;
}

describe("metadata inheritance through model wrappers", () => {
  it("inherits properties, table and id metadata from a model-wrapped base", () => {
    class WrapperInheritBase {}
    Metadata.set(WrapperInheritBase, "properties.name", String);
    Metadata.set(WrapperInheritBase, "properties.id", Number);
    Metadata.set(WrapperInheritBase, "table", "base_table");
    Metadata.set(WrapperInheritBase, "id.id", { generated: true });
    Metadata.set(WrapperInheritBase, "sequence.id", {
      type: "number",
      generated: true,
    });
    Reflect.defineMetadata(
      "self:properties_metadata",
      [{ key: "name" }],
      WrapperInheritBase
    );
    Reflect.defineMetadata("design:paramtypes", [String], WrapperInheritBase);

    const Wrapped = model()(WrapperInheritBase);
    class WrapperInheritChild extends Wrapped {}

    expect(Wrapped.prototype).toBe(WrapperInheritBase.prototype);
    expect(Object.getPrototypeOf(Wrapped)).toBe(Function.prototype);
    expect(Object.getPrototypeOf(Wrapped)).not.toBe(WrapperInheritBase);
    expect(Object.getPrototypeOf(WrapperInheritChild)).toBe(Wrapped);
    expect(
      Object.prototype.hasOwnProperty.call(Wrapped, DecorationKeys.CONSTRUCTOR)
    ).toBe(true);
    expect((Wrapped as any)[DecorationKeys.CONSTRUCTOR]).toBe(
      WrapperInheritBase
    );

    expect(Metadata.constr(Wrapped)).toBe(WrapperInheritBase);
    expect(Metadata.get(WrapperInheritChild, "properties.name")).toBe(String);
    expect(Metadata.get(WrapperInheritChild, "properties.id")).toBe(Number);
    expect(Metadata.type(WrapperInheritChild, "name")).toBe(String);
    expect(Metadata.properties(WrapperInheritChild)).toEqual(
      expect.arrayContaining(["name", "id"])
    );
    expect(Metadata.get(WrapperInheritChild, "table")).toBe("base_table");
    expect(Metadata.get(WrapperInheritChild, "id.id")).toEqual({
      generated: true,
    });
    expect(Metadata.get(WrapperInheritChild, "sequence.id")).toEqual({
      type: "number",
      generated: true,
    });

    expect(
      Reflect.getMetadata("self:properties_metadata", Wrapped)
    ).toBeUndefined();
    expect(Reflect.getMetadata("design:paramtypes", Wrapped)).toBeUndefined();
    expect(
      Reflect.getMetadata("self:properties_metadata", WrapperInheritBase)
    ).toEqual([{ key: "name" }]);
    expect(
      Reflect.getMetadata("design:paramtypes", WrapperInheritBase)
    ).toEqual([String]);
  });

  it("merges metadata across model-wrapped decorated subclass bases", () => {
    class MultiLevelBase {}
    Metadata.set(MultiLevelBase, "properties.id", String);
    Metadata.set(MultiLevelBase, "properties.name", String);
    Metadata.set(MultiLevelBase, "table", "base_table");
    Metadata.set(MultiLevelBase, "id.id", { generated: true });
    const WrappedBase = model()(MultiLevelBase);

    class MultiLevelMiddle extends WrappedBase {}
    Metadata.set(MultiLevelMiddle, "properties.email", String);
    Metadata.set(MultiLevelMiddle, "table", "middle_table");
    const WrappedMiddle = model()(MultiLevelMiddle);

    class MultiLevelLeaf extends WrappedMiddle {}
    Metadata.set(MultiLevelLeaf, "properties.leaf", Boolean);

    expect(Object.getPrototypeOf(WrappedBase)).toBe(Function.prototype);
    expect(Object.getPrototypeOf(WrappedMiddle)).toBe(Function.prototype);
    expect(Object.getPrototypeOf(WrappedMiddle)).not.toBe(MultiLevelMiddle);

    expect(Metadata.get(MultiLevelLeaf, "table")).toBe("middle_table");
    expect(Metadata.get(MultiLevelBase, "table")).toBe("base_table");
    expect(Metadata.get(WrappedBase, "table")).toBe("base_table");
    expect(Metadata.get(MultiLevelLeaf, "properties.id")).toBe(String);
    expect(Metadata.get(MultiLevelLeaf, "properties.name")).toBe(String);
    expect(Metadata.get(MultiLevelLeaf, "properties.email")).toBe(String);
    expect(Metadata.get(MultiLevelLeaf, "properties.leaf")).toBe(Boolean);
    expect(Metadata.get(MultiLevelLeaf, "id.id")).toEqual({
      generated: true,
    });
    expect(Metadata.get(MultiLevelLeaf, "properties")).toEqual(
      expect.objectContaining({
        id: String,
        name: String,
        email: String,
        leaf: Boolean,
      })
    );
  });

  it("follows nested __original wrappers recursively", () => {
    class NestedWrapperBase {}
    Metadata.set(NestedWrapperBase, "properties.id", String);
    Metadata.set(NestedWrapperBase, "table", "nested_table");
    const WrappedOnce = model()(NestedWrapperBase);
    const WrappedTwice = model()(WrappedOnce);
    class NestedWrapperChild extends WrappedTwice {}

    expect(Metadata.constr(WrappedTwice)).toBe(NestedWrapperBase);
    expect(Metadata.get(NestedWrapperChild, "properties.id")).toBe(String);
    expect(Metadata.get(NestedWrapperChild, "table")).toBe("nested_table");
    expect(Object.getPrototypeOf(WrappedTwice)).toBe(Function.prototype);
    expect((WrappedTwice as any)[DecorationKeys.CONSTRUCTOR]).toBe(
      WrappedOnce
    );
  });

  it("invalidates cached wrapper inheritance when base metadata changes", () => {
    class CacheInvalidationBase {}
    const Wrapped = model()(CacheInvalidationBase);
    class CacheInvalidationChild extends Wrapped {}

    expect(Metadata.get(CacheInvalidationChild, "table")).toBeUndefined();
    expect(
      Metadata.get(CacheInvalidationChild, "properties.name")
    ).toBeUndefined();
    const revision = (Metadata as any)._revision;
    Metadata.set(CacheInvalidationBase, "table", "late_table");
    expect((Metadata as any)._revision).toBeGreaterThan(revision);
    expect(Metadata.get(CacheInvalidationChild, "table")).toBe("late_table");
    Metadata.set(CacheInvalidationBase, "properties.name", String);
    expect(Metadata.get(CacheInvalidationChild, "properties.name")).toBe(
      String
    );
    Metadata.set(CacheInvalidationBase, "table", "updated_table");
    expect(Metadata.get(CacheInvalidationChild, "table")).toBe(
      "updated_table"
    );
    expect(Metadata.get(Wrapped, "table")).toBe("updated_table");
    Metadata.set(CacheInvalidationChild, "table", "child_table");
    expect(Metadata.get(CacheInvalidationChild, "table")).toBe("child_table");
    expect(Metadata.get(CacheInvalidationBase, "table")).toBe(
      "updated_table"
    );
  });

  it("invalidates cached reads and resolves aliases registered later", () => {
    class AliasBase {}
    class AliasWrapper {}
    Metadata.set(AliasBase, "value", "base");
    Metadata.set(AliasWrapper, "value", "wrapper");

    expect(Metadata.get(AliasWrapper, "value")).toBe("wrapper");
    Metadata.set(AliasWrapper, DecorationKeys.CONSTRUCTOR, AliasBase);
    expect(Metadata.constr(AliasWrapper)).toBe(AliasBase);
    expect(Metadata.get(AliasWrapper, "value")).toBe("base");

    class AliasIntermediate {}
    class AliasTop {}
    Metadata.set(AliasIntermediate, "value", "intermediate");
    Metadata.set(AliasTop, "value", "top");
    expect(Metadata.get(AliasTop, "value")).toBe("top");
    Metadata.set(
      AliasTop,
      DecorationKeys.CONSTRUCTOR,
      AliasIntermediate
    );
    Metadata.set(
      AliasIntermediate,
      DecorationKeys.CONSTRUCTOR,
      AliasBase
    );
    expect(Metadata.constr(AliasTop)).toBe(AliasBase);
    expect(Metadata.get(AliasTop, "value")).toBe("base");
    expect(Metadata.get(AliasIntermediate, "value")).toBe("base");
  });

  it("terminates when __original links form a cycle", () => {
    function CycleFirst() {}
    function CycleSecond() {}
    Metadata.set(CycleFirst as any, DecorationKeys.CONSTRUCTOR, CycleSecond);
    Metadata.set(CycleSecond as any, DecorationKeys.CONSTRUCTOR, CycleFirst);

    expect(() => Metadata.constr(CycleFirst as any)).not.toThrow();
    expect([CycleFirst, CycleSecond]).toContain(
      Metadata.constr(CycleFirst as any)
    );
    expect(() =>
      Metadata.get(CycleFirst as any, "properties.name")
    ).not.toThrow();
    expect(Metadata.get(CycleFirst as any, "properties.name")).toBeUndefined();
  });
});
