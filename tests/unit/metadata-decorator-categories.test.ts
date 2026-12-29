import "reflect-metadata";
import { Metadata } from "../../src";
import { DecorationKeys, DecoratorCategories } from "../../src/constants";

describe("Metadata decorator categories", () => {
  const resetStore = () => {
    (Metadata as any)._metadata = {};
  };
  const reset = () => {
    resetStore();
    (Metadata as any)._categories = new Set();
  };

  beforeEach(() => {
    reset();
  });

  afterEach(() => {
    reset();
  });

  it("stores and reads a decorator under a whole category and a single key", () => {
    const decorator = jest.fn();

    expect(Metadata.decorators(DecoratorCategories.MODEL_BUILDER)).toEqual({});
    expect(
      Metadata.decorators(DecoratorCategories.MODEL_BUILDER, "entity")
    ).toBeUndefined();

    Metadata.registerDecorator(
      DecoratorCategories.MODEL_BUILDER,
      "entity",
      decorator
    );

    expect(Metadata.decorators(DecoratorCategories.MODEL_BUILDER)).toEqual({
      entity: decorator,
    });
    expect(
      Metadata.decorators(DecoratorCategories.MODEL_BUILDER, "entity")
    ).toBe(decorator);
    expect(Metadata.categories()).toEqual([DecoratorCategories.MODEL_BUILDER]);
  });

  it("supports nested key paths within a category", () => {
    const required = jest.fn();

    Metadata.registerDecorator(
      DecoratorCategories.DECORATORS,
      "validation.required",
      required
    );

    expect(
      Metadata.decorators(
        DecoratorCategories.DECORATORS,
        "validation.required"
      )
    ).toBe(required);
    expect(Metadata.decorators(DecoratorCategories.DECORATORS)).toEqual({
      validation: { required },
    });
    expect(
      Metadata.decorators(DecoratorCategories.DECORATORS, "validation")
    ).toEqual({ required });
  });

  it("shares the existing Symbol.for(decorators) bucket with Metadata.set", () => {
    const fromSet = jest.fn();
    const fromRegister = jest.fn();

    Metadata.set(DecorationKeys.DECORATORS, "validation.required", fromSet);

    expect(
      Metadata.decorators(
        DecoratorCategories.DECORATORS,
        "validation.required"
      )
    ).toBe(fromSet);
    expect(Metadata.decorators(DecoratorCategories.DECORATORS)).toEqual({
      validation: { required: fromSet },
    });

    Metadata.registerDecorator(
      DecoratorCategories.DECORATORS,
      "validation.minLength",
      fromRegister
    );

    expect(
      (Metadata as any).innerGet(
        Symbol.for("decorators"),
        "validation.minLength"
      )
    ).toBe(fromRegister);
    expect(
      Metadata.decorators(DecoratorCategories.DECORATORS, "validation")
    ).toEqual({ required: fromSet, minLength: fromRegister });
  });

  it("does not list categories populated only through Metadata.set", () => {
    Metadata.set(DecorationKeys.DECORATORS, "validation.required", jest.fn());

    expect(Metadata.decorators(DecoratorCategories.DECORATORS)).toEqual({
      validation: { required: expect.any(Function) },
    });
    expect(Metadata.categories()).toEqual([]);
  });

  it("returns defensive clones of whole maps and keyed values", () => {
    const decorator = jest.fn();
    const value = { apply: decorator, options: { strict: true } };

    Metadata.registerDecorator(
      DecoratorCategories.DECORATORS,
      "validation.required",
      decorator
    );
    Metadata.registerDecorator(
      DecoratorCategories.MODEL_BUILDER,
      "entity.options",
      value
    );

    const wholeCategory = Metadata.decorators(
      DecoratorCategories.DECORATORS
    ) as any;
    wholeCategory.validation.required = "mutated";
    wholeCategory.injected = true;
    expect(
      Metadata.decorators(
        DecoratorCategories.DECORATORS,
        "validation.required"
      )
    ).toBe(decorator);
    expect(Metadata.decorators(DecoratorCategories.DECORATORS)).toEqual({
      validation: { required: decorator },
    });

    const nestedBranch = Metadata.decorators(
      DecoratorCategories.DECORATORS,
      "validation"
    ) as any;
    nestedBranch.required = "mutated";
    expect(
      Metadata.decorators(
        DecoratorCategories.DECORATORS,
        "validation.required"
      )
    ).toBe(decorator);

    const keyedValue = Metadata.decorators(
      DecoratorCategories.MODEL_BUILDER,
      "entity.options"
    ) as typeof value;
    keyedValue.options.strict = false;
    keyedValue.apply = jest.fn();
    expect(
      Metadata.decorators(
        DecoratorCategories.MODEL_BUILDER,
        "entity.options"
      )
    ).toEqual(value);
    expect(
      Metadata.decorators(
        DecoratorCategories.MODEL_BUILDER,
        "entity.options"
      )
    ).not.toBe(value);
  });

  it("returns empty defaults for missing categories and keys", () => {
    expect(Metadata.decorators("missing-category")).toEqual({});
    expect(Metadata.decorators("missing-category", "key")).toBeUndefined();

    Metadata.registerDecorator(DecoratorCategories.ATTRIBUTE_BUILDER, "a", 1);

    expect(
      Metadata.decorators(DecoratorCategories.ATTRIBUTE_BUILDER, "missing")
    ).toBeUndefined();
    expect(
      Metadata.decorators(DecoratorCategories.ATTRIBUTE_BUILDER, "a.b")
    ).toBeUndefined();
  });

  it("throws on empty or invalid categories and keys", () => {
    const invalidCalls: Array<[any, any]> = [
      ["", "key"],
      ["   ", "key"],
      [null, "key"],
      [undefined, "key"],
      [123, "key"],
      ["category", ""],
      ["category", "   "],
      ["category", null],
      ["category", undefined],
      ["category", 123],
    ];

    invalidCalls.forEach(([category, key]) => {
      expect(() =>
        Metadata.registerDecorator(category as string, key as string, jest.fn())
      ).toThrow(/non-empty string/);
    });

    expect(Metadata.decorators("category")).toEqual({});
    expect(Metadata.categories()).toEqual([]);
  });

  it("is last-write-wins when re-registering a category key", () => {
    const first = jest.fn();
    const second = jest.fn();
    const third = jest.fn();

    Metadata.registerDecorator(
      DecoratorCategories.MODEL_BUILDER,
      "entity",
      first
    );
    Metadata.registerDecorator(
      DecoratorCategories.MODEL_BUILDER,
      "entity",
      second
    );
    expect(
      Metadata.decorators(DecoratorCategories.MODEL_BUILDER, "entity")
    ).toBe(second);
    expect(Metadata.decorators(DecoratorCategories.MODEL_BUILDER)).toEqual({
      entity: second,
    });

    Metadata.registerDecorator(
      DecoratorCategories.DECORATORS,
      "validation.required",
      first
    );
    Metadata.registerDecorator(
      DecoratorCategories.DECORATORS,
      "validation.required",
      third
    );
    expect(
      Metadata.decorators(
        DecoratorCategories.DECORATORS,
        "validation.required"
      )
    ).toBe(third);
    expect(Metadata.decorators(DecoratorCategories.DECORATORS)).toEqual({
      validation: { required: third },
    });
  });

  it("reports only categories whose bucket still exists after a store reset", () => {
    Metadata.registerDecorator(
      DecoratorCategories.MODEL_BUILDER,
      "entity",
      jest.fn()
    );
    Metadata.registerDecorator(
      DecoratorCategories.ATTRIBUTE_BUILDER,
      "column",
      jest.fn()
    );

    expect(Metadata.categories()).toEqual(
      expect.arrayContaining([
        DecoratorCategories.MODEL_BUILDER,
        DecoratorCategories.ATTRIBUTE_BUILDER,
      ])
    );
    expect(Metadata.categories()).toHaveLength(2);

    resetStore();

    expect(Metadata.categories()).toEqual([]);
    expect(Metadata.decorators(DecoratorCategories.MODEL_BUILDER)).toEqual({});

    Metadata.registerDecorator(
      DecoratorCategories.MODEL_BUILDER,
      "entity",
      jest.fn()
    );

    expect(Metadata.categories()).toEqual([DecoratorCategories.MODEL_BUILDER]);
  });

  it("returns undefined for empty, whitespace, and non-string keys while whole-category reads still clone", () => {
    const decorator = jest.fn();
    const value = { apply: decorator, options: { strict: true } };

    Metadata.registerDecorator(
      DecoratorCategories.MODEL_BUILDER,
      "entity.options",
      value
    );
    Metadata.set(DecorationKeys.DECORATORS, "validation.required", decorator);

    const invalidKeys: any[] = ["", "   ", null, 123];
    invalidKeys.forEach((key) => {
      expect(
        Metadata.decorators(DecoratorCategories.MODEL_BUILDER, key as string)
      ).toBeUndefined();
      expect(
        Metadata.decorators(DecoratorCategories.DECORATORS, key as string)
      ).toBeUndefined();
      expect(Metadata.decorators("missing-category", key as string)).toBeUndefined();
    });

    const modelBuilder = Metadata.decorators(
      DecoratorCategories.MODEL_BUILDER
    ) as any;
    expect(modelBuilder).toEqual({ entity: { options: value } });
    expect(modelBuilder).not.toBe(
      (Metadata as any).innerGet(
        Symbol.for(DecoratorCategories.MODEL_BUILDER)
      )
    );

    modelBuilder.entity.options.strict = false;
    modelBuilder.injected = true;
    expect(
      Metadata.decorators(
        DecoratorCategories.MODEL_BUILDER,
        "entity.options"
      )
    ).toEqual(value);

    const decorators = Metadata.decorators(
      DecoratorCategories.DECORATORS
    ) as any;
    expect(decorators).toEqual({ validation: { required: decorator } });
    decorators.validation.required = "mutated";
    expect(
      Metadata.decorators(
        DecoratorCategories.DECORATORS,
        "validation.required"
      )
    ).toBe(decorator);
  });

  it("does not resurrect categories when Metadata.set repopulates a previously registered bucket after a store reset", () => {
    const registered = jest.fn();
    const plainValue = { apply: jest.fn() };
    const newlyRegistered = jest.fn();

    Metadata.registerDecorator(
      DecoratorCategories.MODEL_BUILDER,
      "entity",
      registered
    );
    Metadata.registerDecorator(
      DecoratorCategories.ATTRIBUTE_BUILDER,
      "column",
      jest.fn()
    );

    expect(Metadata.categories()).toHaveLength(2);

    resetStore();

    Metadata.set(
      DecoratorCategories.MODEL_BUILDER,
      "entity",
      plainValue
    );

    expect(
      Metadata.decorators(DecoratorCategories.MODEL_BUILDER, "entity")
    ).toEqual(plainValue);
    expect(Metadata.categories()).toEqual([]);

    Metadata.registerDecorator(
      DecoratorCategories.ATTRIBUTE_BUILDER,
      "column",
      newlyRegistered
    );

    expect(Metadata.categories()).toEqual([
      DecoratorCategories.ATTRIBUTE_BUILDER,
    ]);
    expect(
      Metadata.decorators(
        DecoratorCategories.ATTRIBUTE_BUILDER,
        "column"
      )
    ).toBe(newlyRegistered);
  });

  it("works without extension packs or installation", () => {
    expect((Metadata as any).registerExtensionPack).toBeUndefined();
    expect((Metadata as any).resolveExtension).toBeUndefined();

    const decorator = jest.fn();
    Metadata.registerDecorator(
      DecoratorCategories.ATTRIBUTE_BUILDER,
      "column.primary",
      decorator
    );

    expect(
      Metadata.decorators(
        DecoratorCategories.ATTRIBUTE_BUILDER,
        "column.primary"
      )
    ).toBe(decorator);
    expect(Metadata.categories()).toEqual([
      DecoratorCategories.ATTRIBUTE_BUILDER,
    ]);
  });
});
