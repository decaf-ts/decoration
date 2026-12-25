import "reflect-metadata";
import {
  DecorationKeys,
  inheritConstructorStatics,
} from "../../src";

describe("inheritConstructorStatics", () => {
  it("copies own static primitives, symbol keys, methods, accessors, and non-enumerable descriptors", () => {
    const symbolKey = Symbol("static-symbol");
    class Source {
      static count = 7;
      static label = "source";
      static enabled = true;
      static [symbolKey] = { nested: true };
      static method() {
        return `${this.label}:${this.count}`;
      }
      static get computed() {
        return this.count * 2;
      }
      static set computed(value: number) {
        (this as any).assigned = value;
      }
    }
    Object.defineProperty(Source, "hidden", {
      value: 42,
      writable: false,
      enumerable: false,
      configurable: true,
    });
    const symbolDescriptor = Object.getOwnPropertyDescriptor(Source, symbolKey)!;
    const methodDescriptor = Object.getOwnPropertyDescriptor(Source, "method")!;
    const accessorDescriptor = Object.getOwnPropertyDescriptor(
      Source,
      "computed"
    )!;

    function Target() {}
    const result = inheritConstructorStatics(Target, Source);

    expect(result).toBe(Target);
    expect(Object.getPrototypeOf(Target)).toBe(Function.prototype);

    expect(Object.getOwnPropertyDescriptor(Target, "count")).toEqual({
      value: 7,
      writable: true,
      enumerable: true,
      configurable: true,
    });
    expect(Object.getOwnPropertyDescriptor(Target, "label")?.value).toBe(
      "source"
    );
    expect(Object.getOwnPropertyDescriptor(Target, "enabled")?.value).toBe(
      true
    );
    expect(Object.getOwnPropertyDescriptor(Target, "hidden")).toEqual({
      value: 42,
      writable: false,
      enumerable: false,
      configurable: true,
    });

    const copiedSymbolDescriptor = Object.getOwnPropertyDescriptor(
      Target,
      symbolKey
    );
    expect(copiedSymbolDescriptor).toEqual(symbolDescriptor);
    expect(copiedSymbolDescriptor?.value).toEqual({ nested: true });

    const copiedMethodDescriptor = Object.getOwnPropertyDescriptor(
      Target,
      "method"
    );
    expect(copiedMethodDescriptor).toEqual(methodDescriptor);
    expect(copiedMethodDescriptor?.value).toBe(Source.method);
    expect(copiedMethodDescriptor?.enumerable).toBe(false);

    const copiedAccessorDescriptor = Object.getOwnPropertyDescriptor(
      Target,
      "computed"
    );
    expect(copiedAccessorDescriptor).toEqual(accessorDescriptor);
    expect(copiedAccessorDescriptor?.get).toBe(accessorDescriptor.get);
    expect(copiedAccessorDescriptor?.set).toBe(accessorDescriptor.set);

    expect((Target as typeof Source).method()).toBe("source:7");
    expect((Target as typeof Source).computed).toBe(14);
    (Target as any).computed = 5;
    expect((Target as any).assigned).toBe(5);
    expect((Source as any).assigned).toBeUndefined();

    (Target as typeof Source).count = 11;
    expect((Target as typeof Source).count).toBe(11);
    expect(Source.count).toBe(7);
  });

  it("copies base statics through the constructor prototype chain as own keys", () => {
    class Base {
      static baseValue = "base";
      static baseMethod() {
        return this;
      }
    }
    class Derived extends Base {
      static derivedValue = "derived";
    }

    function Wrapper() {}
    inheritConstructorStatics(Wrapper, Derived);

    expect(Object.getPrototypeOf(Wrapper)).toBe(Function.prototype);
    expect(Object.getPrototypeOf(Derived)).toBe(Base);
    expect((Wrapper as typeof Derived).baseValue).toBe("base");
    expect((Wrapper as typeof Derived).baseMethod()).toBe(Wrapper);
    expect(
      Object.prototype.hasOwnProperty.call(Wrapper, "baseValue")
    ).toBe(true);
    expect(
      Object.prototype.hasOwnProperty.call(Wrapper, "baseMethod")
    ).toBe(true);
    expect(
      Object.getOwnPropertyDescriptor(Wrapper, "baseValue")?.value
    ).toBe("base");
    expect(
      Object.getOwnPropertyDescriptor(Wrapper, "derivedValue")?.value
    ).toBe("derived");
  });

  it("gives most-derived precedence when copying statics from a base chain", () => {
    class Base {
      static shared = "base";
      static baseOnly = "base-only";
    }
    class Derived extends Base {
      static shared = "derived";
    }

    function Wrapper() {}
    inheritConstructorStatics(Wrapper, Derived);

    expect((Wrapper as typeof Derived).shared).toBe("derived");
    expect((Wrapper as typeof Derived).baseOnly).toBe("base-only");
    expect(
      Object.getOwnPropertyDescriptor(Wrapper, "shared")?.value
    ).toBe("derived");
    expect(
      Object.getOwnPropertyDescriptor(Wrapper, "baseOnly")?.value
    ).toBe("base-only");
  });

  it("keeps reserved function keys and pre-existing own target properties untouched", () => {
    class Source {
      static shared = "source";
      static copied = "copied";
    }
    function Target() {}
    Object.defineProperty(Target, "shared", {
      value: "target",
      writable: true,
      enumerable: true,
      configurable: true,
    });

    inheritConstructorStatics(Target, Source);

    expect(Target.name).toBe("Target");
    expect(Target.length).toBe(0);
    expect(Object.prototype.hasOwnProperty.call(Target, "arguments")).toBe(
      false
    );
    expect(Object.prototype.hasOwnProperty.call(Target, "caller")).toBe(false);
    expect(Object.getOwnPropertyDescriptor(Target, "shared")?.value).toBe(
      "target"
    );
    expect(Object.getOwnPropertyDescriptor(Target, "copied")?.value).toBe(
      "copied"
    );
  });

  it("skips metadata-owned __original and __decaf keys so composed decorators can define their own", () => {
    class Source {}
    Object.defineProperty(Source, DecorationKeys.CONSTRUCTOR, {
      value: "source-original",
      enumerable: false,
      configurable: false,
      writable: false,
    });
    Object.defineProperty(Source, DecorationKeys.REFLECT, {
      value: { source: true },
      enumerable: false,
      configurable: false,
      writable: false,
    });

    function Wrapper() {}
    expect(() => inheritConstructorStatics(Wrapper, Source)).not.toThrow();

    expect(
      Object.prototype.hasOwnProperty.call(Wrapper, DecorationKeys.CONSTRUCTOR)
    ).toBe(false);
    expect(
      Object.prototype.hasOwnProperty.call(Wrapper, DecorationKeys.REFLECT)
    ).toBe(false);

    expect(() =>
      Object.defineProperty(Wrapper, DecorationKeys.CONSTRUCTOR, {
        value: "wrapper-original",
        enumerable: false,
        configurable: false,
        writable: false,
      })
    ).not.toThrow();
    expect(
      (Wrapper as any)[DecorationKeys.CONSTRUCTOR]
    ).toBe("wrapper-original");
  });

  it("skips an own static member named constructor and keeps the wrapper prototype chain unchanged", () => {
    class Source {
      static copied = "copied";
    }
    Object.defineProperty(Source, "constructor", {
      value: "source-static-constructor",
      writable: true,
      enumerable: true,
      configurable: true,
    });

    expect(
      Object.prototype.hasOwnProperty.call(Source, "constructor")
    ).toBe(true);
    expect(
      Object.getOwnPropertyDescriptor(Source, "constructor")?.value
    ).toBe("source-static-constructor");

    function Wrapper() {}
    inheritConstructorStatics(Wrapper, Source);

    expect(
      Object.prototype.hasOwnProperty.call(Wrapper, "constructor")
    ).toBe(false);
    expect((Wrapper as any).constructor).toBe(Function);
    expect(Object.getPrototypeOf(Wrapper)).toBe(Function.prototype);
    expect(
      Object.getOwnPropertyDescriptor(Wrapper, "copied")?.value
    ).toBe("copied");
  });

  it("can be applied repeatedly without duplicating or overwriting copied descriptors", () => {
    class Source {
      static value = 3;
    }
    class SecondSource {
      static value = 9;
      static extra = "extra";
    }
    function Wrapper() {}

    inheritConstructorStatics(Wrapper, Source);
    inheritConstructorStatics(Wrapper, Source);

    expect((Wrapper as typeof Source).value).toBe(3);
    expect(Object.getOwnPropertyDescriptor(Wrapper, "value")?.value).toBe(3);

    inheritConstructorStatics(Wrapper, SecondSource);
    expect((Wrapper as any).value).toBe(3);
    expect((Wrapper as any).extra).toBe("extra");
  });

  it("does not expose Reflect metadata owned by the source or base constructors", () => {
    class MetadataBase {
      static baseStatic = "base";
    }
    class MetadataSource extends MetadataBase {
      static sourceStatic = "source";
    }
    const sourceProperties = [{ key: "agents", type: "harness-agents" }];
    const baseProperties = [{ key: "baseDep", type: "base-token" }];
    Reflect.defineMetadata(
      "self:properties_metadata",
      sourceProperties,
      MetadataSource
    );
    Reflect.defineMetadata("design:paramtypes", [String], MetadataSource);
    Reflect.defineMetadata(
      "self:properties_metadata",
      baseProperties,
      MetadataBase
    );

    function Wrapper() {}
    inheritConstructorStatics(Wrapper, MetadataSource);

    expect(Object.getPrototypeOf(Wrapper)).toBe(Function.prototype);
    expect(
      Reflect.hasOwnMetadata("self:properties_metadata", Wrapper)
    ).toBe(false);
    expect(Reflect.hasMetadata("self:properties_metadata", Wrapper)).toBe(false);
    expect(
      Reflect.getMetadata("self:properties_metadata", Wrapper)
    ).toBeUndefined();
    expect(Reflect.hasOwnMetadata("design:paramtypes", Wrapper)).toBe(false);
    expect(Reflect.hasMetadata("design:paramtypes", Wrapper)).toBe(false);
    expect(Reflect.getMetadata("design:paramtypes", Wrapper)).toBeUndefined();

    expect((Wrapper as typeof MetadataSource).sourceStatic).toBe("source");
    expect((Wrapper as typeof MetadataSource).baseStatic).toBe("base");
    expect(
      Object.prototype.hasOwnProperty.call(Wrapper, "sourceStatic")
    ).toBe(true);
    expect(
      Object.getOwnPropertyDescriptor(Wrapper, "sourceStatic")?.value
    ).toBe("source");
    expect(
      Object.getOwnPropertyDescriptor(Wrapper, "baseStatic")?.value
    ).toBe("base");

    const ownProperties = [{ key: "own", type: "own-token" }];
    Reflect.defineMetadata(
      "self:properties_metadata",
      ownProperties,
      Wrapper
    );
    expect(
      Reflect.getMetadata("self:properties_metadata", Wrapper)
    ).toEqual(ownProperties);
    expect(
      Reflect.getMetadata("self:properties_metadata", MetadataSource)
    ).toEqual(sourceProperties);
    expect(
      Reflect.getMetadata("self:properties_metadata", MetadataBase)
    ).toEqual(baseProperties);
  });
});
