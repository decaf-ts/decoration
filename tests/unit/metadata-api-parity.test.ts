import "reflect-metadata";
import {
  Decoration,
  DecorationKeys,
  DecorationState,
  Metadata,
  description,
  inheritConstructorStatics,
  method,
  prop,
  uses,
} from "../../src";
import * as metadataLink from "../../src/decoration/metadataLink";

function snapshotPublicApis(model: any) {
  return {
    description: Metadata.description(model),
    fieldDescription: Metadata.description(model, "field" as any),
    type: Metadata.type(model, "field"),
    properties: Metadata.properties(model),
    methods: Metadata.methods(model),
    params: Metadata.params(model, "run"),
    param: Metadata.param(model, "run", 0),
    returnType: Metadata.return(model, "run"),
    custom: Metadata.get(model, "custom.key"),
    missing: Metadata.get(model, "missing.key"),
  };
}

function wrapModel(original: any) {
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

describe("Metadata public API parity through the resolved cache", () => {
  afterEach(() => jest.restoreAllMocks());

  it("keeps every public getter identical cold and warm across three inheritance levels", () => {
    @uses("parity-root")
    class ParityBase {
      @prop()
      @description("base identifier")
      baseId!: string;

      @prop()
      baseOnly!: boolean;

      @method()
      run(input: string, count: number): Promise<string> {
        return Promise.resolve(`${input}:${count}`);
      }

      @method()
      baseExtra(): number {
        return 1;
      }
    }
    Metadata.set(ParityBase, "description.class", "Parity base");
    Metadata.set(ParityBase, "custom.nested", { base: true });

    class ParityMiddle extends ParityBase {
      @prop()
      middleFlag!: number;

      @method()
      middleRun(flag: boolean): string {
        return String(flag);
      }
    }
    Metadata.set(ParityMiddle, "description.class", "Parity middle");
    Metadata.set(ParityMiddle, "custom.nested", { middle: true });

    class ParityLeaf extends ParityMiddle {
      @method()
      leafRun(date: Date): Date {
        return date;
      }
    }
    Metadata.set(ParityLeaf, "description.class", "Parity leaf");
    Metadata.set(ParityLeaf, "custom.nested", { leaf: true });

    const cold = {
      ...snapshotPublicApis(ParityLeaf),
      baseDescription: Metadata.description(ParityLeaf, "baseId" as any),
      baseType: Metadata.type(ParityLeaf, "baseId"),
      middleType: Metadata.type(ParityLeaf, "middleFlag"),
      runParamOne: Metadata.param(ParityLeaf, "run", 1),
      runReturn: Metadata.return(ParityLeaf, "run"),
      middleReturn: Metadata.return(ParityLeaf, "middleRun"),
      leafReturn: Metadata.return(ParityLeaf, "leafRun"),
      nested: Metadata.get(ParityLeaf, "custom.nested"),
      whole: Metadata.get(ParityLeaf),
    };

    expect(cold.description).toBe("Parity leaf");
    expect(cold.baseDescription).toBe("base identifier");
    expect(cold.baseType).toBe(String);
    expect(cold.middleType).toBe(Number);
    expect(cold.type).toBe(undefined);
    expect(cold.properties).toEqual(
      expect.arrayContaining(["baseId", "baseOnly", "middleFlag"])
    );
    expect(cold.properties).toHaveLength(3);
    expect(cold.methods).toEqual(
      expect.arrayContaining(["run", "baseExtra", "middleRun", "leafRun"])
    );
    expect(cold.methods).toHaveLength(4);
    expect(cold.params).toEqual([String, Number]);
    expect(cold.param).toBe(String);
    expect(cold.runParamOne).toBe(Number);
    expect(cold.returnType).toBe(Promise);
    expect(cold.runReturn).toBe(Promise);
    expect(cold.middleReturn).toBe(String);
    expect(cold.leafReturn).toBe(Date);
    expect(cold.custom).toBeUndefined();
    expect(cold.missing).toBeUndefined();
    expect(cold.nested).toEqual({ base: true, middle: true, leaf: true });
    expect(cold.whole).toEqual(
      expect.objectContaining({
        description: {
          class: "Parity leaf",
          baseId: "base identifier",
        },
        properties: {
          baseId: String,
          baseOnly: Boolean,
          middleFlag: Number,
        },
        custom: {
          nested: { base: true, middle: true, leaf: true },
        },
      })
    );

    const warm = {
      ...snapshotPublicApis(ParityLeaf),
      baseDescription: Metadata.description(ParityLeaf, "baseId" as any),
      baseType: Metadata.type(ParityLeaf, "baseId"),
      middleType: Metadata.type(ParityLeaf, "middleFlag"),
      runParamOne: Metadata.param(ParityLeaf, "run", 1),
      runReturn: Metadata.return(ParityLeaf, "run"),
      middleReturn: Metadata.return(ParityLeaf, "middleRun"),
      leafReturn: Metadata.return(ParityLeaf, "leafRun"),
      nested: Metadata.get(ParityLeaf, "custom.nested"),
      whole: Metadata.get(ParityLeaf),
    };
    expect(warm).toEqual(cold);
    expect(() => Metadata.param(ParityLeaf, "run", 2)).toThrow(
      /Parameter index 2 out of range/
    );
  });

  it("keeps public getters identical through @uses flavour classes and mixin-style inheritance", () => {
    @uses("parity-fabric")
    class FlavourBase {
      @prop()
      @description("flavour field")
      field!: string;

      @method()
      run(value: string): Promise<string> {
        return Promise.resolve(value);
      }
    }
    Metadata.set(FlavourBase, "description.class", "Flavour base");
    Metadata.set(FlavourBase, "table", "flavour_base");
    Metadata.set(FlavourBase, "custom.key", { base: true });

    function tableMixin<T extends new (...args: any[]) => any>(Base: T) {
      class Mixed extends Base {}
      Metadata.set(Mixed, "table", "mixed_table");
      Metadata.set(Mixed, "description.class", "Mixed base");
      Metadata.set(Mixed, "properties.mixedField", Boolean);
      return Mixed;
    }

    class MixedModel extends tableMixin(FlavourBase) {
      @method()
      mixedRun(flag: boolean): boolean {
        return flag;
      }
    }
    Metadata.set(MixedModel, "description.class", "Mixed leaf");
    Metadata.set(MixedModel, "custom.key", { leaf: true });

    const cold = {
      ...snapshotPublicApis(MixedModel),
      table: Metadata.get(MixedModel, "table"),
      typeField: Metadata.type(MixedModel, "field"),
      typeMixed: Metadata.type(MixedModel, "mixedField"),
      mixedParams: Metadata.params(MixedModel, "mixedRun"),
      mixedReturn: Metadata.return(MixedModel, "mixedRun"),
      flavourOf: Metadata.flavourOf(MixedModel),
    };
    expect(cold.description).toBe("Mixed leaf");
    expect(cold.fieldDescription).toBe("flavour field");
    expect(cold.typeField).toBe(String);
    expect(cold.typeMixed).toBe(Boolean);
    expect(cold.type).toBe(String);
    expect(cold.properties).toEqual(
      expect.arrayContaining(["field", "mixedField"])
    );
    expect(cold.methods).toEqual(
      expect.arrayContaining(["run", "mixedRun"])
    );
    expect(cold.params).toEqual([String]);
    expect(cold.param).toBe(String);
    expect(cold.mixedParams).toEqual([Boolean]);
    expect(cold.mixedReturn).toBe(Boolean);
    expect(cold.returnType).toBe(Promise);
    expect(cold.table).toBe("mixed_table");
    expect(cold.custom).toEqual({ base: true, leaf: true });
    expect(cold.flavourOf).toBe("parity-fabric");

    const warm = {
      ...snapshotPublicApis(MixedModel),
      table: Metadata.get(MixedModel, "table"),
      typeField: Metadata.type(MixedModel, "field"),
      typeMixed: Metadata.type(MixedModel, "mixedField"),
      mixedParams: Metadata.params(MixedModel, "mixedRun"),
      mixedReturn: Metadata.return(MixedModel, "mixedRun"),
      flavourOf: Metadata.flavourOf(MixedModel),
    };
    expect(warm).toEqual(cold);
  });

  it("keeps public getters identical with overridden decorators", () => {
    const previousResolver = (Decoration as any).flavourResolver;
    const key = "parity-overridden-key";
    const customKey = "parityCustom";

    function baseDescription(desc: string) {
      return function baseDescriptionDecorator(
        original: any,
        property?: any
      ) {
        return Metadata.set(
          typeof original === "function"
            ? original
            : original.constructor,
          Metadata.key(customKey, property ? property.toString() : "class"),
          `${desc}:base`
        );
      };
    }

    function overrideDescription(desc: string) {
      return function overrideDescriptionDecorator(
        original: any,
        property?: any
      ) {
        return Metadata.set(
          typeof original === "function"
            ? original
            : original.constructor,
          Metadata.key(customKey, property ? property.toString() : "class"),
          `${desc}:override`
        );
      };
    }

    const baseDecorator = (desc: string) =>
      Decoration.for(key)
        .define({
          decorator: baseDescription,
          args: [desc],
        })
        .apply();

    Decoration.flavouredAs("parity-override")
      .for(key)
      .define({
        decorator: overrideDescription,
      } as any)
      .apply();

    try {
      Decoration.setResolver(() => "parity-override");

      @baseDecorator("value")
      class OverriddenModel {
        @baseDecorator("fieldValue")
        field!: string;
      }

      const cold = {
        classCustom: Metadata.get(OverriddenModel, `${customKey}.class`),
        fieldCustom: Metadata.get(OverriddenModel, `${customKey}.field`),
        whole: Metadata.get(OverriddenModel),
      };
      expect(cold.classCustom).toBe("value:override");
      expect(cold.fieldCustom).toBe("fieldValue:override");
      expect(cold.whole).toEqual(
        expect.objectContaining({
          parityCustom: {
            class: "value:override",
            field: "fieldValue:override",
          },
        })
      );

      const warm = {
        classCustom: Metadata.get(OverriddenModel, `${customKey}.class`),
        fieldCustom: Metadata.get(OverriddenModel, `${customKey}.field`),
        whole: Metadata.get(OverriddenModel),
      };
      expect(warm).toEqual(cold);
      expect(Metadata.get(OverriddenModel, `${customKey}.missing`)).toBeUndefined();
      expect(Metadata.get(OverriddenModel, `${customKey}.missing`)).toBeUndefined();
    } finally {
      Decoration.setResolver(previousResolver);
    }
  });

  it("keeps public getters identical through constructor wrappers and aliases", () => {
    class WrappedBase {
      @prop()
      @description("wrapped id")
      id!: string;

      @method()
      run(value: number): Promise<boolean> {
        return Promise.resolve(value > 0);
      }
    }
    Metadata.set(WrappedBase, "description.class", "Wrapped base");
    Metadata.set(WrappedBase, "properties.extra", Boolean);
    Metadata.set(WrappedBase, "custom.key", { base: true });

    const Wrapped = wrapModel(WrappedBase);
    class WrappedChild extends Wrapped {
      @prop()
      childField!: number;

      @method()
      childRun(label: string): string {
        return label;
      }
    }
    Metadata.set(WrappedChild, "description.class", "Wrapped child");
    Metadata.set(WrappedChild, "custom.key", { child: true });

    expect(Metadata.constr(Wrapped)).toBe(WrappedBase);
    const cold = {
      baseDescription: Metadata.description(Wrapped, "id" as any),
      baseType: Metadata.type(Wrapped, "id"),
      baseExtra: Metadata.type(Wrapped, "extra"),
      baseParams: Metadata.params(Wrapped, "run"),
      baseReturn: Metadata.return(Wrapped, "run"),
      childDescription: Metadata.description(WrappedChild),
      childIdDescription: Metadata.description(WrappedChild, "id" as any),
      childType: Metadata.type(WrappedChild, "id"),
      childFieldType: Metadata.type(WrappedChild, "childField"),
      childProperties: Metadata.properties(WrappedChild),
      childMethods: Metadata.methods(WrappedChild),
      childParams: Metadata.params(WrappedChild, "run"),
      childChildParams: Metadata.params(WrappedChild, "childRun"),
      childReturn: Metadata.return(WrappedChild, "run"),
      childChildReturn: Metadata.return(WrappedChild, "childRun"),
      custom: Metadata.get(WrappedChild, "custom.key"),
      whole: Metadata.get(WrappedChild),
    };

    expect(cold.baseDescription).toBe("wrapped id");
    expect(cold.baseType).toBe(String);
    expect(cold.baseExtra).toBe(Boolean);
    expect(cold.baseParams).toEqual([Number]);
    expect(cold.baseReturn).toBe(Promise);
    expect(cold.childDescription).toBe("Wrapped child");
    expect(cold.childIdDescription).toBe("wrapped id");
    expect(cold.childType).toBe(String);
    expect(cold.childFieldType).toBe(Number);
    expect(cold.childProperties).toEqual(["childField"]);
    expect(cold.childMethods).toEqual(
      expect.arrayContaining(["run", "childRun"])
    );
    expect(cold.childParams).toEqual([Number]);
    expect(cold.childChildParams).toEqual([String]);
    expect(cold.childReturn).toBe(Promise);
    expect(cold.childChildReturn).toBe(String);
    expect(cold.custom).toEqual({ base: true, child: true });

    const warm = {
      baseDescription: Metadata.description(Wrapped, "id" as any),
      baseType: Metadata.type(Wrapped, "id"),
      baseExtra: Metadata.type(Wrapped, "extra"),
      baseParams: Metadata.params(Wrapped, "run"),
      baseReturn: Metadata.return(Wrapped, "run"),
      childDescription: Metadata.description(WrappedChild),
      childIdDescription: Metadata.description(WrappedChild, "id" as any),
      childType: Metadata.type(WrappedChild, "id"),
      childFieldType: Metadata.type(WrappedChild, "childField"),
      childProperties: Metadata.properties(WrappedChild),
      childMethods: Metadata.methods(WrappedChild),
      childParams: Metadata.params(WrappedChild, "run"),
      childChildParams: Metadata.params(WrappedChild, "childRun"),
      childReturn: Metadata.return(WrappedChild, "run"),
      childChildReturn: Metadata.return(WrappedChild, "childRun"),
      custom: Metadata.get(WrappedChild, "custom.key"),
      whole: Metadata.get(WrappedChild),
    };
    expect(warm).toEqual(cold);
  });

  it("keeps public getters identical while decoration is pending and after it finalizes", () => {
    class PendingModel {
      field!: string;
      run(arg: string): Promise<string> {
        return Promise.resolve(arg);
      }
    }
    Metadata.set(PendingModel, "properties.field", String);
    Metadata.set(PendingModel, "methods.run.design:paramtypes", [String]);
    Metadata.set(PendingModel, "methods.run.design:returntype", Promise);
    Metadata.set(PendingModel, "description.class", "Pending model");
    Metadata.set(PendingModel, "description.field", "Pending field");
    Metadata.set(PendingModel, "custom.key", { state: "pending" });
    Metadata.set(
      PendingModel,
      DecorationKeys.DECORATION,
      DecorationState.PENDING
    );
    const resolver = jest
      .spyOn(metadataLink, "resolvePendingDecorators")
      .mockImplementation(() => {});

    const cold = snapshotPublicApis(PendingModel);
    expect(cold.description).toBe("Pending model");
    expect(cold.fieldDescription).toBe("Pending field");
    expect(cold.type).toBe(String);
    expect(cold.properties).toEqual(["field"]);
    expect(cold.methods).toEqual(["run"]);
    expect(cold.params).toEqual([String]);
    expect(cold.param).toBe(String);
    expect(cold.returnType).toBe(Promise);
    expect(cold.custom).toEqual({ state: "pending" });
    expect(cold.missing).toBeUndefined();

    const warmPending = snapshotPublicApis(PendingModel);
    expect(warmPending).toEqual(cold);
    expect((Metadata as any)._resolved.get(PendingModel)).toBeUndefined();
    expect(resolver).toHaveBeenCalled();

    resolver.mockImplementation((model) => {
      if (model === PendingModel)
        Metadata.set(model, DecorationKeys.DECORATION, true);
    });
    const finalized = snapshotPublicApis(PendingModel);
    expect(finalized).toEqual(cold);
    expect((Metadata as any)._resolved.get(PendingModel)).toBeDefined();
  });

  it("keeps public getters identical while decoration is ongoing and after it completes", () => {
    class OngoingModel {
      field!: string;
      run(arg: string): Promise<string> {
        return Promise.resolve(arg);
      }
    }
    Metadata.set(OngoingModel, "properties.field", String);
    Metadata.set(OngoingModel, "methods.run.design:paramtypes", [String]);
    Metadata.set(OngoingModel, "methods.run.design:returntype", Promise);
    Metadata.set(OngoingModel, "description.class", "Ongoing model");
    Metadata.set(OngoingModel, "description.field", "Ongoing field");
    Metadata.set(OngoingModel, "custom.key", { state: "ongoing" });
    Metadata.set(
      OngoingModel,
      DecorationKeys.DECORATION,
      DecorationState.ONGOING
    );

    const cold = snapshotPublicApis(OngoingModel);
    expect(cold.description).toBe("Ongoing model");
    expect(cold.fieldDescription).toBe("Ongoing field");
    expect(cold.type).toBe(String);
    expect(cold.properties).toEqual(["field"]);
    expect(cold.methods).toEqual(["run"]);
    expect(cold.params).toEqual([String]);
    expect(cold.param).toBe(String);
    expect(cold.returnType).toBe(Promise);
    expect(cold.custom).toEqual({ state: "ongoing" });
    expect(cold.missing).toBeUndefined();
    expect((Metadata as any)._resolved.get(OngoingModel)).toBeUndefined();

    const warmOngoing = snapshotPublicApis(OngoingModel);
    expect(warmOngoing).toEqual(cold);
    expect((Metadata as any)._resolved.get(OngoingModel)).toBeUndefined();

    Metadata.set(OngoingModel, DecorationKeys.DECORATION, true);
    const completed = snapshotPublicApis(OngoingModel);
    expect(completed).toEqual(cold);
    expect((Metadata as any)._resolved.get(OngoingModel)).toBeDefined();
  });

  it("keeps the remaining public static helpers working unchanged", () => {
    class HelperModel {}
    Metadata.set(HelperModel, "custom.key", "value");

    expect(Metadata.key("a", "b", "c")).toBe("a.b.c");
    expect(Metadata.Symbol(HelperModel)).toBe(Metadata.Symbol(HelperModel));
    expect(Metadata.Symbol(HelperModel)).not.toBe(
      Metadata.Symbol(class HelperOther {})
    );
    expect(Metadata.constr(HelperModel)).toBe(HelperModel);

    @uses("helper-flavour")
    class FlavouredHelperModel {}
    expect(Metadata.flavourOf(FlavouredHelperModel)).toBe("helper-flavour");
    expect(Metadata.flavouredAs("helper-flavour")).toContain(
      FlavouredHelperModel
    );
    expect(Metadata.registeredFlavour(FlavouredHelperModel)).toBe(
      "helper-flavour"
    );
    expect(Metadata.libraries()).toEqual(expect.any(Object));
    Metadata.allowReregistration(true);
    Metadata.allowReregistration(false);
    expect(Metadata.baseKey).toBe(DecorationKeys.REFLECT);
    expect(Metadata.splitter).toBe(".");
    expect(Metadata.mirror).toBe(true);
  });
});
