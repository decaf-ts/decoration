import { it } from "@decaf-ts/for-testing";
import {
  Decoration,
  Metadata,
  uses,
} from "../../src/index";

describe("decoration ordering and override rollback", () => {
  it("applies property decorators before the class decorator and re-applies them on flavour override", () => {
    const events: string[] = [];

    const decorate = (label: string, writeDefaultOnly: boolean): PropertyDecorator =>
      ((target: any, propertyKey?: any) => {
        if (typeof propertyKey === "undefined") return;
        events.push(`${label}:${String(propertyKey)}`);
        const owner = target.constructor ?? target;
        Metadata.set(owner, Metadata.key("ordering", String(propertyKey)), label);
        if (writeDefaultOnly) {
          Metadata.set(
            owner,
            Metadata.key("orderingDefaultOnly", String(propertyKey)),
            label
          );
        }
      }) as PropertyDecorator;

    const classObserver: ClassDecorator = (target: any) => {
      events.push(`class:${target.name}`);
    };

    const deco = Decoration.for("ordering-key")
      .define(decorate("default", true))
      .apply();

    Decoration.flavouredAs("ordering-flavour")
      .for("ordering-key")
      .define(decorate("override", false))
      .apply();

    @uses("ordering-flavour")
    @classObserver
    class OrderedModel {
      @deco
      field!: string;
    }

    expect(events).toEqual([
      "default:field",
      "class:OrderedModel",
      "override:field",
    ]);
    expect(
      Metadata.get(OrderedModel, Metadata.key("ordering", "field"))
    ).toBe("override");
    expect(
      Metadata.get(OrderedModel, Metadata.key("orderingDefaultOnly", "field"))
    ).toBeUndefined();
  });

  it("restores the original property descriptor and reverts metadata when re-applying under a flavour override", () => {
    class RollbackMethodModel {
      compute() {
        return "core";
      }
    }

    const originalDescriptor = Object.getOwnPropertyDescriptor(
      RollbackMethodModel.prototype,
      "compute"
    ) as PropertyDescriptor;
    const originalMethod = originalDescriptor.value;
    const observedDescriptors: PropertyDescriptor[] = [];

    const decorate = (
      label: string,
      observeCurrent: boolean
    ): MethodDecorator =>
      ((target: any, propertyKey: string | symbol, descriptor?: PropertyDescriptor) => {
        if (observeCurrent) {
          observedDescriptors.push(
            Object.getOwnPropertyDescriptor(
              target,
              propertyKey
            ) as PropertyDescriptor
          );
        }
        const original = descriptor?.value;
        const owner = target.constructor ?? target;
        Metadata.set(owner, Metadata.key("rollback", String(propertyKey)), label);
        if (label === "default") {
          Metadata.set(
            owner,
            Metadata.key("rollbackDefaultOnly", String(propertyKey)),
            "present"
          );
        }
        return {
          ...descriptor,
          value: function (...args: any[]) {
            return `${label}(${original.apply(this, args)})`;
          },
        } as PropertyDescriptor;
      }) as MethodDecorator;

    const defaultDeco = Decoration.for("rollback-method")
      .define(decorate("default", false))
      .apply();
    Decoration.flavouredAs("rollback-flavour")
      .for("rollback-method")
      .define(decorate("override", true))
      .apply();

    defaultDeco(
      RollbackMethodModel.prototype,
      "compute",
      originalDescriptor
    );

    expect(RollbackMethodModel.prototype.compute()).toBe("default(core)");
    expect(
      Metadata.get(RollbackMethodModel, Metadata.key("rollback", "compute"))
    ).toBe("default");
    expect(
      Metadata.get(
        RollbackMethodModel,
        Metadata.key("rollbackDefaultOnly", "compute")
      )
    ).toBe("present");

    uses("rollback-flavour")(RollbackMethodModel);

    expect(observedDescriptors).toHaveLength(1);
    expect(observedDescriptors[0].value).toBe(originalMethod);
    expect(RollbackMethodModel.prototype.compute()).toBe("override(core)");
    expect(
      Metadata.get(RollbackMethodModel, Metadata.key("rollback", "compute"))
    ).toBe("override");
    expect(
      Metadata.get(
        RollbackMethodModel,
        Metadata.key("rollbackDefaultOnly", "compute")
      )
    ).toBeUndefined();
  });
});
