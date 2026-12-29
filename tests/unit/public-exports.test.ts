import { it } from "@decaf-ts/for-testing";
import * as pkg from "../../src";
import type {
  BasicMetadata,
  Constructor,
  DecorationBuilderBuild,
  DecorationBuilderEnd,
  DecorationBuilderMid,
  DecorationBuilderStart,
  DecoratorData,
  DecoratorFactory,
  DecoratorFactoryArgs,
  DecoratorTypes,
  ExtendDecoratorData,
  FlavourResolver,
  IDecorationBuilder,
} from "../../src";

type ExistingTypeSurface = [
  BasicMetadata<any>,
  Constructor,
  DecorationBuilderBuild,
  DecorationBuilderEnd,
  DecorationBuilderMid,
  DecorationBuilderStart,
  DecoratorData,
  DecoratorFactory,
  DecoratorFactoryArgs,
  DecoratorTypes,
  ExtendDecoratorData,
  FlavourResolver,
  IDecorationBuilder,
];

const expectedRuntimeExports = [
  "Decoration",
  "DecorationKeys",
  "DecorationState",
  "DecoratorCategories",
  "DefaultFlavour",
  "DefaultMetadata",
  "Metadata",
  "ObjectKeySplitter",
  "PACKAGE_NAME",
  "VERSION",
  "FULL_VERSION",
  "COMMIT",
  "apply",
  "assignFlavour",
  "description",
  "getValueBySplitter",
  "metadata",
  "metadataArray",
  "method",
  "methodMetadata",
  "param",
  "paramMetadata",
  "prop",
  "propMetadata",
  "registerFlavourResolver",
  "registerPendingResolver",
  "resolveFlavour",
  "resolvePendingDecorators",
  "setValueBySplitter",
  "uses",
] as const;

describe("public export surface", () => {
  it("keeps all existing runtime and type exports from src/index.ts", () => {
    const existingTypeSurface: ExistingTypeSurface | undefined = undefined;
    expect(existingTypeSurface).toBeUndefined();

    expectedRuntimeExports.forEach((name) => {
      expect(pkg).toHaveProperty(name);
      expect((pkg as any)[name]).toBeDefined();
    });

    expect(typeof pkg.Decoration).toBe("function");
    expect(typeof pkg.Metadata).toBe("function");
    expect(typeof pkg.Decoration.for).toBe("function");
    expect(typeof pkg.Decoration.flavouredAs).toBe("function");
    expect(typeof pkg.Decoration.finalize).toBe("function");
    expect(typeof pkg.uses).toBe("function");
    expect(typeof pkg.description).toBe("function");
    expect(typeof pkg.resolvePendingDecorators).toBe("function");
    expect(pkg.DefaultFlavour).toBe("decaf");
    expect(pkg.ObjectKeySplitter).toBe(".");
  });

  it("exposes DecoratorCategories and the DECORATORS decoration key", () => {
    expect(pkg.DecorationKeys.DECORATORS).toBe("decorators");
    expect(pkg.DecoratorCategories.DECORATORS).toBe("decorators");
    expect(pkg.DecoratorCategories.DECORATORS).toBe(
      pkg.DecorationKeys.DECORATORS
    );
    expect(pkg.DecoratorCategories.MODEL_BUILDER).toBe("modelBuilder");
    expect(pkg.DecoratorCategories.ATTRIBUTE_BUILDER).toBe("attributeBuilder");
    expect(Object.values(pkg.DecoratorCategories)).toEqual([
      "decorators",
      "modelBuilder",
      "attributeBuilder",
    ]);
  });

  it("exposes the Metadata decorator-category API", () => {
    expect(typeof pkg.Metadata.registerDecorator).toBe("function");
    expect(typeof pkg.Metadata.decorators).toBe("function");
    expect(typeof pkg.Metadata.categories).toBe("function");
  });

  it("does not export the removed extension-registry API", () => {
    const removedExtensionExports = [
      "ExtensionPack",
      "registerExtensionPack",
      "resolveExtension",
      "defineExtension",
      "registerExtensionTarget",
      "ExtensionInstallation",
      "ExtensionError",
      "ExtensionConflictError",
      "ExtensionRegistration",
    ];

    removedExtensionExports.forEach((name) => {
      expect(pkg).not.toHaveProperty(name);
      expect((pkg as any)[name]).toBeUndefined();
    });
  });
});
