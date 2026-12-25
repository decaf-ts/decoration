import { it } from "@decaf-ts/for-testing";
import {
  Decoration,
  DecorationKeys,
  DefaultFlavour,
  Metadata,
  uses,
} from "../../src/index";

describe("integration: decoration decomposition pipeline", () => {
  it("applies property decorators before @uses, re-applies under flavour override, and reverts default-only metadata", () => {
    const events: string[] = [];
    const decorate = (
      label: string,
      writeDefaultOnly: boolean
    ): PropertyDecorator =>
      ((target: any, propertyKey?: any) => {
        if (typeof propertyKey === "undefined") return;
        events.push(`${label}:${String(propertyKey)}`);
        const owner = target.constructor ?? target;
        Metadata.set(
          owner,
          Metadata.key("pipeline", String(propertyKey)),
          label
        );
        if (writeDefaultOnly) {
          Metadata.set(
            owner,
            Metadata.key("pipelineDefaultOnly", String(propertyKey)),
            label
          );
        }
      }) as PropertyDecorator;

    const baseDecorator = Decoration.for("pipeline-key")
      .define(decorate("default", true))
      .apply();
    Decoration.flavouredAs("pipeline-flavour")
      .for("pipeline-key")
      .define(decorate("override", false))
      .apply();

    @uses("pipeline-flavour")
    class PipelineModel {
      @baseDecorator
      field!: string;
    }

    expect(events).toEqual(["default:field", "override:field"]);
    expect(
      Metadata.get(PipelineModel, Metadata.key("pipeline", "field"))
    ).toBe("override");
    expect(
      Metadata.get(PipelineModel, Metadata.key("pipelineDefaultOnly", "field"))
    ).toBeUndefined();
    expect(Metadata.properties(PipelineModel)).toContain("field");
    expect(Metadata.flavourOf(PipelineModel as any)).toBe("pipeline-flavour");
  });

  it("supports inherited flavour resolution and explicit finalize on a pending default entry", () => {
    const events: string[] = [];
    const decorate = (label: string): PropertyDecorator =>
      ((target: any, propertyKey?: any) => {
        if (typeof propertyKey === "undefined") return;
        events.push(`${label}:${String(propertyKey)}`);
        const owner = target.constructor ?? target;
        Metadata.set(
          owner,
          Metadata.key("finalizePipeline", String(propertyKey)),
          label
        );
        if (label === "default") {
          Metadata.set(
            owner,
            Metadata.key("finalizePipelineDefaultOnly", String(propertyKey)),
            label
          );
        }
      }) as PropertyDecorator;

    const baseDecorator = Decoration.for("finalize-pipeline-key")
      .define(decorate("default"))
      .apply();
    Decoration.flavouredAs("finalize-pipeline-flavour")
      .for("finalize-pipeline-key")
      .define(decorate("override"))
      .apply();

    class FinalizePipelineModel {
      @baseDecorator
      field!: string;
    }

    expect(events).toEqual(["default:field"]);

    uses(DefaultFlavour)(FinalizePipelineModel);
    expect(
      (Metadata as any).innerGet(
        Metadata.Symbol(FinalizePipelineModel),
        DecorationKeys.DECORATION
      )
    ).toBe("pending");

    Decoration.finalize(FinalizePipelineModel, "finalize-pipeline-flavour");

    expect(events).toEqual(["default:field", "override:field"]);
    expect(
      Metadata.get(
        FinalizePipelineModel,
        Metadata.key("finalizePipeline", "field")
      )
    ).toBe("override");
    expect(
      Metadata.get(
        FinalizePipelineModel,
        Metadata.key("finalizePipelineDefaultOnly", "field")
      )
    ).toBeUndefined();

    @uses("finalize-pipeline-inherited")
    class FinalizePipelineBase {}

    class FinalizePipelineLeaf extends FinalizePipelineBase {}

    expect(Metadata.flavourOf(FinalizePipelineLeaf as any)).toBe(
      "finalize-pipeline-inherited"
    );
  });
});
