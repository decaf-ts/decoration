import { it } from "@decaf-ts/for-testing";
import {
  Decoration,
  DefaultFlavour,
  Metadata,
  uses,
} from "../../src/index";

describe("@uses flavour inheritance and dynamic resolver", () => {
  it("resolves ancestor flavour for an undeclared leaf, own flavour precedence, and independent branches", () => {
    @uses("inherit-root")
    class InheritRoot {}

    class InheritLeaf extends InheritRoot {}
    class InheritGrandLeaf extends InheritLeaf {}

    @uses("inherit-own")
    class InheritOwnLeaf extends InheritRoot {}

    @uses("branch-alpha")
    class BranchAlphaBase {}

    @uses("branch-beta")
    class BranchBetaBase {}

    class BranchAlphaLeaf extends BranchAlphaBase {}
    class BranchBetaLeaf extends BranchBetaBase {}

    expect(Metadata.flavourOf(InheritRoot as any)).toBe("inherit-root");
    expect(Metadata.flavourOf(InheritLeaf as any)).toBe("inherit-root");
    expect(Metadata.flavourOf(InheritGrandLeaf as any)).toBe("inherit-root");
    expect(Metadata.flavourOf(InheritOwnLeaf as any)).toBe("inherit-own");
    expect(Metadata.flavourOf(BranchAlphaLeaf as any)).toBe("branch-alpha");
    expect(Metadata.flavourOf(BranchBetaLeaf as any)).toBe("branch-beta");
    expect(Metadata.flavourOf(BranchAlphaLeaf as any)).not.toBe("branch-beta");
    expect(Metadata.flavourOf(BranchBetaLeaf as any)).not.toBe("branch-alpha");
  });

  it("uses the closest declared ancestor flavour in a multi-level chain", () => {
    @uses("chain-outer")
    class ChainOuter {}

    class ChainMiddle extends ChainOuter {}

    @uses("chain-inner")
    class ChainInner extends ChainMiddle {}

    class ChainLeaf extends ChainInner {}

    expect(Metadata.flavourOf(ChainMiddle as any)).toBe("chain-outer");
    expect(Metadata.flavourOf(ChainInner as any)).toBe("chain-inner");
    expect(Metadata.flavourOf(ChainLeaf as any)).toBe("chain-inner");
  });

  it("supports a dynamic flavour resolver and restores it in finally", () => {
    const previousResolver = (Decoration as any).flavourResolver;
    const applied: string[] = [];

    const baseDecorator = Decoration.for("dynamic-resolver-key")
      .define((target: any, propertyKey?: any) => {
        if (typeof propertyKey === "undefined") return;
        applied.push(`default:${String(propertyKey)}`);
        Metadata.set(
          target.constructor ?? target,
          Metadata.key("resolver", "field"),
          "default"
        );
      })
      .apply();

    Decoration.flavouredAs("dynamic-flavour")
      .for("dynamic-resolver-key")
      .define((target: any, propertyKey?: any) => {
        if (typeof propertyKey === "undefined") return;
        applied.push(`dynamic:${String(propertyKey)}`);
        Metadata.set(
          target.constructor ?? target,
          Metadata.key("resolver", "field"),
          "dynamic"
        );
      })
      .apply();

    try {
      Decoration.setResolver((target: object) => {
        const name =
          typeof target === "function"
            ? (target as any).name
            : (target as any)?.constructor?.name;
        return name === "DynamicResolvedModel"
          ? "dynamic-flavour"
          : DefaultFlavour;
      });

      class DynamicResolvedModel {
        @baseDecorator
        field!: string;
      }

      expect(Metadata.flavourOf(DynamicResolvedModel as any)).toBe(
        "dynamic-flavour"
      );
      expect(
        Metadata.get(DynamicResolvedModel, Metadata.key("resolver", "field"))
      ).toBe("dynamic");
      expect(applied).toEqual(["dynamic:field"]);
    } finally {
      Decoration.setResolver(previousResolver);
    }

    class AfterResolverRestore {}
    expect(Metadata.flavourOf(AfterResolverRestore as any)).toBe(DefaultFlavour);
  });
});
