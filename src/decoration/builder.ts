import {
  DecorationBuilderBuild,
  DecorationBuilderEnd,
  DecorationBuilderMid,
  DecorationBuilderStart,
  FlavourResolver,
  IDecorationBuilder,
} from "./types";
import { DecorationKeys, DefaultFlavour } from "../constants";
import { Metadata } from "../metadata/Metadata";
import {
  registerFlavourResolver,
  registerPendingResolver,
} from "./metadataLink";
import { method, prop } from "../shared/core";
import { cloneMetadataValue } from "../metadata/value";
import { createDefaultFlavourResolver } from "./flavour";
import * as pending from "./queue";

/**
 * @description Union type covering supported decorator kinds.
 * @summary Represents any of the standard TypeScript decorator signatures (class, property, or method), enabling flexible registration and application within the Decoration system.
 * @typedef DecoratorTypes
 * @memberOf module:decoration
 */
export type DecoratorTypes =
  | ClassDecorator
  | PropertyDecorator
  | MethodDecorator;

/**
 * @description Type definition for a decorator factory function.
 * @summary Represents a function that accepts arbitrary arguments and returns a concrete decorator function to be applied to a target.
 * @typedef DecoratorFactory
 * @memberOf module:decoration
 */
export type DecoratorFactory = (...args: any[]) => DecoratorTypes;

/**
 * @description Argument bundle for a decorator factory.
 * @summary Object form used to defer decorator creation, carrying both the factory function and its argument list to be invoked later during application.
 * @typedef DecoratorFactoryArgs
 * @property {DecoratorFactory} decorator Factory function that produces a decorator when invoked.
 * @property {any[]} args List of arguments to pass to the decorator factory.
 * @memberOf module:decoration
 */
export type DecoratorFactoryArgs = {
  decorator: DecoratorFactory;
  args: any[];
};

/**
 * @description Union that represents either a ready-to-apply decorator or a factory with arguments.
 * @summary Allows registering decorators in two forms: as direct decorator functions or as deferred factories paired with their argument lists for later instantiation.
 * @typedef DecoratorData
 * @memberOf module:decoration
 */
export type DecoratorData = DecoratorTypes | DecoratorFactoryArgs;
/**
 * @description Decorator data accepted by the builder's `extend` stage.
 * @summary Allows direct decorator functions or deferred decorator factories whose argument list is omitted so the extended decorator call's own arguments can be reused.
 * @typedef ExtendDecoratorData
 * @memberOf module:decoration
 */
export type ExtendDecoratorData =
  | DecoratorTypes
  | Omit<DecoratorFactoryArgs, "args">;
/**
 * @description Union of decorator data accepted by the static decorator registry.
 * @summary Covers both base and extension decorator forms stored in the host cache.
 * @private
 * @typedef StoredDecoratorData
 * @memberOf module:decoration
 */
type StoredDecoratorData = DecoratorData | ExtendDecoratorData;

/**
 * @description A decorator management class that handles flavoured decorators.
 * @summary The Decoration class provides a builder pattern for creating and managing decorators with different flavours. It supports registering, extending, and applying decorators with context-aware flavour resolution, allowing framework-specific implementations while maintaining a consistent API.
 * @param {string} [flavour=DefaultFlavour] Optional flavour parameter for the decorator context.
 * @class
 * @example
 * ```typescript
 * import { Decoration } from "@decaf-ts/decoration";
 *
 * // Create a new decoration for 'component' with the default flavour
 * const componentDecorator = Decoration.for("component")
 *   .define(((target: any) => target) as ClassDecorator)
 *   .apply();
 *
 * @componentDecorator
 * class MyComponent {}
 *
 * // Create a flavoured decoration for 'component'
 * const vueComponent = Decoration.flavouredAs("vue")
 *   .for("component")
 *   .define(((target: any) => target) as ClassDecorator)
 *   .apply();
 *
 * @vueComponent
 * class MyVueComponent {}
 * ```
 * @mermaid
 * sequenceDiagram
 *   participant C as Client
 *   participant D as Decoration
 *   participant R as FlavourResolver
 *   participant F as DecoratorFactory
 *
 *   C->>D: new Decoration(flavour)
 *   C->>D: for(key)
 *   C->>D: define(decorators)
 *   D->>D: register(key, flavour, decorators)
 *   D->>F: decoratorFactory(key, flavour)
 *   F->>R: resolve(target)
 *   R-->>F: resolved flavour
 *   F->>F: apply decorators
 *   F-->>C: decorated target
 */
export class Decoration implements IDecorationBuilder {
  /**
   * @description Default flavour identifier used when none is specified.
   * @summary Mirrors the package `DefaultFlavour` constant and is used to detect default-flavour behaviour during resolution.
   * @type {string}
   */
  static defaultFlavour = DefaultFlavour;

  /**
   * @description Static map of registered decorators.
   * @summary Stores all registered decorators organised by key and flavour.
   */
  private static decorators: Record<
    string,
    Record<
      string,
      {
        decorators?: Set<DecoratorData>;
        extras?: Set<StoredDecoratorData>;
      }
    >
  > = {};

  /**
   * @description Built-in resolver that reads target metadata to choose a flavour.
   * @summary Uses the package default flavour when no flavour metadata is declared.
   */
  private static readonly defaultResolver: FlavourResolver =
    createDefaultFlavourResolver(() => Decoration.defaultFlavour);

  /**
   * @description Function to resolve flavour from a target.
   * @summary Resolver function that determines the appropriate flavour for a given target.
   */
  private static flavourResolver: FlavourResolver = Decoration.defaultResolver;

  static {
    registerFlavourResolver((model) => this.flavourResolver(model));
    registerPendingResolver((target, flavour) =>
      this.resolvePendingDecorators(target, flavour)
    );
  }

  /**
   * @description Set of decorators for the current context.
   */
  private decorators?: Set<DecoratorData>;

  /**
   * @description Set of additional decorators.
   */
  private extras?: Set<StoredDecoratorData>;

  /**
   * @description Current decorator key.
   */
  private key?: string;

  constructor(private flavour: string = Decoration.defaultFlavour) {}

  /**
   * @description Casts this class to the decoration host contract.
   * @summary Exposes static registries and resolvers to pending queue helpers without importing this class there.
   * @returns {pending.DecorationHost} Host view of this class.
   */
  private static host(): pending.DecorationHost {
    return this as unknown as pending.DecorationHost;
  }

  /**
   * @description Returns the pending decoration state for an owner.
   * @summary Delegates to the queue state tracker, creating a state record on first access and throwing when the owner is falsy.
   * @param {any} owner Target owner whose state should be returned.
   * @returns {pending.TargetDecorationState} Decoration state for the owner.
   */
  private static getTargetState(owner: any): pending.TargetDecorationState {
    return pending.getTargetState(owner);
  }

  /**
   * @description Applies one pending decorator entry for a resolved flavour.
   * @summary Delegates to the queue helper, binding the host view of this class.
   * @param {pending.PendingDecorator} entry Pending decorator entry to apply.
   * @param {string} flavour Resolved flavour passed to the entry callback.
   * @returns {void}
   */
  private static applyPendingEntry(
    entry: pending.PendingDecorator,
    flavour: string
  ): void {
    pending.applyPendingEntry(this.host(), entry, flavour);
  }

  /**
   * @description Marks an owner as having pending decoration.
   * @summary Delegates to the queue helper to record pending state metadata and reset resolution tracking.
   * @param {any} owner Target owner to mark; ignored when falsy.
   * @returns {void}
   */
  protected static markPending(owner: any): void {
    pending.markPending(this.host(), owner);
  }

  /**
   * @description Assigns and resolves the default flavour for an owner.
   * @summary Delegates to the queue helper, applying pending decorators eagerly when a non-default flavour resolves and marking pending otherwise.
   * @param {any} owner Target owner to initialize; ignored when falsy.
   * @returns {void}
   */
  private static ensureDefaultFlavour(owner: any): void {
    pending.ensureDefaultFlavour(this.host(), owner);
  }

  /**
   * @description Schedules a microtask to resolve pending decorators with the default flavour.
   * @summary Delegates to the queue helper, avoiding duplicate scheduling for owners already resolved, applying, or queued for resolution.
   * @param {any} owner Target owner requiring deferred resolution; ignored when falsy.
   * @returns {void}
   */
  private static scheduleDefaultResolve(owner: any): void {
    pending.scheduleDefaultResolve(this.host(), owner);
  }

  /**
   * @description Registers a pending decorator entry for an owner.
   * @summary Delegates to the queue helper, which creates a uniquely keyed entry with cloned argument overrides and decides whether to apply it immediately, eagerly, or after a microtask.
   * @param {any} owner Owner model whose pending state tracks the decorator.
   * @param {any} target Decorator target (class or prototype).
   * @param {function(string, Record<number, any[]>): PropertyDecorator|MethodDecorator} callback Factory receiving the resolved flavour and optional argument overrides and returning the decorator to apply.
   * @param {string|symbol} [propertyKey] Optional member key for property or method decorators.
   * @param {TypedPropertyDescriptor<any>|number} [descriptor] Optional property descriptor or parameter index.
   * @param {Record<number, any[]>} [argsOverride] Optional decorator argument overrides keyed by decorator index.
   * @param {string} [definitionKey] Optional decoration key used for flavour override cache lookups.
   * @returns {string} Unique registration key for the pending entry.
   */
  protected static registerPendingDecorator(
    owner: any,
    target: any,
    callback: (
      flavour: string,
      overrides?: Record<number, any[]>
    ) => PropertyDecorator | MethodDecorator,
    propertyKey?: string | symbol,
    descriptor?: TypedPropertyDescriptor<any> | number,
    argsOverride?: Record<number, any[]>,
    definitionKey?: string
  ): string {
    return pending.registerPendingDecorator(
      this.host(),
      owner,
      target,
      callback,
      propertyKey,
      descriptor,
      argsOverride,
      definitionKey
    );
  }

  /**
   * @description Resolves and applies pending decorators for a target.
   * @summary Delegates to the queue resolution engine, using the optional flavour to force finalization when non-default.
   * @param {any} target Target class, instance, or owner whose pending decorators should be resolved.
   * @param {string} [flavour] Optional explicit flavour that forces finalization when non-default.
   * @returns {void}
   */
  protected static resolvePendingDecorators(
    target: any,
    flavour?: string
  ): void {
    pending.resolvePendingDecoratorsFor(this.host(), target, flavour);
  }

  /**
   * @description Finalizes pending decorators for a target.
   * @summary Flushes any queued decorators registered for the target, resolving them with the provided flavour when given or with the target's resolved/default flavour otherwise. A non-default flavour forces entries whose flavour-specific definitions override the default to be re-applied, reverting prior metadata and restoring descriptors first. Decorator application errors are logged rather than thrown.
   * @param {any} target Target class, instance, or owner whose pending decorators should be finalized.
   * @param {string} [flavour] Optional flavour forcing finalization for the target.
   * @returns {void}
   */
  static finalize(target: any, flavour?: string): void {
    pending.finalizePendingDecorators(this.host(), target, flavour);
  }

  /**
   * @description Sets the key for the decoration builder.
   * @summary Initialises a new decoration chain with the specified key.
   * @param {string} key Identifier for the decorator.
   * @return {DecorationBuilderMid} Builder instance for method chaining.
   */
  for(key: string): DecorationBuilderMid {
    this.key = key;
    return this;
  }

  /**
   * @description Adds decorators to the current context.
   * @summary Internal method to add decorators with addon support.
   * @param {boolean} [addon=false] Indicates whether the decorators are additive extras.
   * @param {...DecoratorData} decorators Decorators to register for the configured key.
   * @return {this} Current instance for chaining.
   */
  private decorate(
    addon: boolean = false,
    ...decorators: StoredDecoratorData[]
  ): this {
    if (!this.key)
      throw new Error("key must be provided before decorators can be added");
    if (
      (!decorators || !decorators.length) &&
      !addon &&
      this.flavour !== Decoration.defaultFlavour
    )
      throw new Error(
        "Must provide overrides or addons to override or extend decaf's decorators"
      );
    // For addon (extend) we merge with existing extras; for base (define) we replace
    if (addon) {
      (this as any).extras = new Set([
        ...(this.extras || new Set()).values(),
        ...decorators,
      ]);
    } else {
      // replace any previously configured base decorators on this builder
      (this as any).decorators = new Set([...decorators]);
    }

    return this;
  }

  /**
   * @description Snapshots configured decorator factory arguments.
   * @summary Produces deep-cloned argument lists for object-form decorators configured on this builder, keyed by decorator index, or `undefined` when no arguments are present.
   * @returns {Record<number, any[]>|undefined} Cloned argument overrides or `undefined`.
   */
  private snapshotDecoratorArgs(): Record<number, any[]> | undefined {
    if (!this.decorators || !this.decorators.size) return undefined;
    const overrides: Record<number, any[]> = {};
    Array.from(this.decorators.values()).forEach((entry, index) => {
      if (
        typeof entry === "object" &&
        "args" in entry &&
        Array.isArray(entry.args)
      ) {
        overrides[index] = entry.args.map((arg) =>
          typeof arg === "object" && arg !== null
            ? cloneMetadataValue(arg, true)
            : arg
        );
      }
    });
    return Object.keys(overrides).length ? overrides : undefined;
  }

  /**
   * @description Defines the base decorators.
   * @summary Sets the primary decorators for the current context.
   * @param {...DecoratorData} decorators Decorators to define.
   * @return {DecorationBuilderEnd} Builder instance for finishing the chain (also implements DecorationBuilderBuild).
   */
  define(
    ...decorators: DecoratorData[]
  ): DecorationBuilderEnd & DecorationBuilderBuild {
    if (
      decorators.find((d) => typeof d === "object") &&
      decorators.length !== 1
    )
      throw new Error(
        `When using an overridable decorator, only one is allowed`
      );
    return this.decorate(false, ...decorators);
  }

  /**
   * @description Extends existing decorators.
   * @summary Adds additional decorators to the current context.
   * @param {...DecoratorData} decorators Additional decorators to register as addons.
   * @return {DecorationBuilderBuild} Builder instance for building the decorator.
   */
  extend(...decorators: ExtendDecoratorData[]): DecorationBuilderBuild {
    if (
      decorators.find((d) => typeof d === "object") &&
      decorators.length !== 1
    )
      throw new Error(
        `When extending using an overridable decorator, only one is allowed`
      );
    return this.decorate(true, ...decorators);
  }

  /**
   * @description Factory that creates a context-aware decorator for a key/flavour.
   * @summary Produces a decorator function bound to the provided key and flavour. The resulting decorator resolves the actual decorators to apply at invocation time based on the target's resolved flavour and the registered base and extra decorators.
   * @param {string} key Decoration key used to look up registered decorators.
   * @param {string} [f=DefaultFlavour] Explicit flavour to bind the factory to.
   * @param {Record<number, any[]>} [overrides] Optional argument overrides keyed by decorator index.
   * @returns {ClassDecorator|MethodDecorator|PropertyDecorator|ParameterDecorator} Decorator function that applies the resolved decorators.
   * @mermaid
   * sequenceDiagram
   *   participant U as User Code
   *   participant B as Decoration (builder)
   *   participant F as decoratorFactory(key, f)
   *   participant R as flavourResolver
   *   participant A as Applied Decorators
   *   U->>B: define()/extend() and apply()
   *   B->>F: create context decorator
   *   F->>R: resolve(target)
   *   R-->>F: flavour
   *   F->>A: collect base + extras
   *   loop each decorator
   *     A->>U: invoke decorator(target, key?, desc?)
   *   end
   */
  protected decoratorFactory(
    key: string,
    f?: string,
    overrides?: Record<number, any[]>
  ) {
    function contextDecorator(
      target: object,
      propertyKey?: any,
      descriptor?: TypedPropertyDescriptor<any>
    ) {
      const flavour = f ?? Decoration.flavourResolver(target);
      const cache = Decoration.decorators[key];
      let decorators;
      const extras = cache[flavour]
        ? cache[flavour].extras
        : cache[Decoration.defaultFlavour].extras;

      if (
        cache &&
        cache[flavour] &&
        cache[flavour].decorators &&
        cache[flavour].decorators.size
      ) {
        decorators = cache[flavour].decorators;
      } else {
        decorators = cache[Decoration.defaultFlavour].decorators;
      }

      const baseDecoratorsList = [...(decorators ? decorators.values() : [])];

      const defaultDecoratorsList = [
        ...(cache[Decoration.defaultFlavour]?.decorators || new Set()).values(),
      ];

      const baseArgsByIndex = baseDecoratorsList.reduce(
        (accum, entry, index) => {
          if (
            typeof entry === "object" &&
            "args" in (entry as any) &&
            Array.isArray((entry as any).args)
          ) {
            accum[index] = (entry as any).args;
          }
          return accum;
        },
        {} as Record<number, any[]>
      );

      const defaultArgsByIndex = defaultDecoratorsList.reduce(
        (accum, entry, index) => {
          if (
            typeof entry === "object" &&
            "args" in (entry as any) &&
            Array.isArray((entry as any).args)
          ) {
            accum[index] = (entry as any).args;
          }
          return accum;
        },
        {} as Record<number, any[]>
      );

      const toApply = [
        ...baseDecoratorsList,
        ...(extras ? extras.values() : []),
      ];

      const baseLength = baseDecoratorsList.length;
      const argsOverrides = overrides || {};

      let currentTarget = target;
      let currentDescriptor = descriptor;

      toApply.forEach((d, index) => {
        let decoratorFn: DecoratorTypes;
        if (typeof d === "object") {
          const entry = d as any;
          const candidateIndex = index < baseLength ? index : 0;
          const isExtra = index >= baseLength;
          const hasOwnArgs = "args" in entry && Array.isArray(entry.args);
          // An extension (`extend`) without its own args receives the
          // arguments of the decorator CALL it extends (the base's call
          // args). The registered args (`baseArgsByIndex`) are only the last
          // `define()`'s — for decorators like `@index(...)` that re-define
          // on every call, those belong to whichever call ran last.
          const overrideArgs = isExtra
            ? hasOwnArgs
              ? undefined
              : argsOverrides[0]
            : argsOverrides[candidateIndex];
          const args =
            overrideArgs ||
            (hasOwnArgs
              ? entry.args
              : (baseArgsByIndex[candidateIndex] ??
                defaultArgsByIndex[candidateIndex] ??
                defaultArgsByIndex[0] ??
                []));
          const invocationArgs = args.map((arg: unknown) =>
            typeof arg === "object" && arg !== null
              ? cloneMetadataValue(arg, true)
              : arg
          );
          decoratorFn = entry.decorator(...invocationArgs) as DecoratorTypes;
        } else if (typeof d === "function") {
          decoratorFn = d as DecoratorTypes;
        } else {
          throw new Error(`Unexpected decorator type: ${typeof d}`);
        }

        const result = (decoratorFn as any)(
          typeof propertyKey === "undefined" ? currentTarget : target,
          propertyKey,
          currentDescriptor
        );

        if (typeof propertyKey === "undefined") {
          if (typeof result === "function") {
            currentTarget = result;
          }
        } else if (typeof result !== "undefined") {
          currentDescriptor = result;
        }
      });

      return typeof propertyKey === "undefined"
        ? currentTarget
        : currentDescriptor;
    }
    Object.defineProperty(contextDecorator, "name", {
      value: [f || "dynamic", key].join("_decorator_for_"),
      writable: false,
    });
    return contextDecorator;
  }

  /**
   * @description Creates the final decorator function.
   * @summary Registers the configured base and extra decorators under the builder's key and flavour and returns a decorator wrapper. The wrapper queues member decorators as pending entries and resolves them against the target's flavour, while class decorators are applied directly through the generated context decorator.
   * @returns {function(any, any, TypedPropertyDescriptor<any>): any} Generated decorator function ready for application.
   * @throws {Error} When the builder has no key configured.
   */
  apply(): (
    target: any,
    propertyKey?: any,
    descriptor?: TypedPropertyDescriptor<any>
  ) => any {
    if (!this.key)
      throw new Error("No key provided for the decoration builder");

    const key = this.key;

    const existingDecorators =
      Decoration.decorators[this.key]?.[this.flavour]?.decorators;
    const decoratorsToRegister =
      this.decorators || existingDecorators || new Set<DecoratorData>();

    const extrasToRegister =
      typeof this.extras !== "undefined" ? this.extras : undefined;

    Decoration.register(
      this.key,
      this.flavour,
      decoratorsToRegister,
      extrasToRegister
    );

    const wrapper = (target: any, propertyKey?: any, descriptor?: any) => {
      const isMember = typeof propertyKey !== "undefined";
      const owner =
        typeof target === "function" ? target : target?.constructor || target;
      if (owner && isMember) {
        const currentFlavour = Metadata["innerGet"](
          Metadata.Symbol(owner),
          DecorationKeys.FLAVOUR
        );
        if (!currentFlavour) Decoration.ensureDefaultFlavour(owner);
        const argsOverride = this.snapshotDecoratorArgs();
        Decoration.registerPendingDecorator(
          owner,
          target,
          (resolvedFlavour: string) => {
            return this.decoratorFactory(key, resolvedFlavour, argsOverride);
          },
          propertyKey,
          descriptor,
          argsOverride,
          key
        );
        Decoration.resolvePendingDecorators(owner);
        if (propertyKey && !descriptor) {
          prop()(owner, propertyKey); // auto tag as a property
        }
        if (propertyKey && descriptor) {
          // TODO this probably needs refining. under some compilation processes, the descriptor can exit on a prop
          method()(owner, propertyKey, descriptor); // auto tag as a method
        }
        return descriptor;
      }

      const flavourHint =
        this.flavour === Decoration.defaultFlavour ? undefined : this.flavour;
      return this.decoratorFactory(key as string, flavourHint)(
        target,
        propertyKey,
        descriptor
      );
    };

    try {
      Object.defineProperty(wrapper, "name", {
        value: [this.flavour, key].join("_decorator_for_"),
        writable: false,
      });
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
    } catch (e: unknown) {
      // Ignore environments that forbid redefining function name
    }

    return wrapper;
  }

  /**
   * @description Registers decorators for a specific key and flavour.
   * @summary Internal method to store decorators in the static registry.
   * @param {string} key Decorator key.
   * @param {string} flavour Decorator flavour.
   * @param {Set<DecoratorData>} [decorators] Primary decorators registered for the key.
   * @param {Set<DecoratorData>} [extras] Additional decorators registered as flavour-specific addons.
   * @return {void}
   */
  private static register(
    key: string,
    flavour: string,
    decorators?: Set<DecoratorData>,
    extras?: Set<StoredDecoratorData>
  ) {
    if (!key) {
      throw new Error("No key provided for the decoration builder");
    }
    if (!decorators)
      throw new Error("No decorators provided for the decoration builder");
    if (!flavour)
      throw new Error("No flavour provided for the decoration builder");

    if (!Decoration.decorators[key]) Decoration.decorators[key] = {};
    if (!Decoration.decorators[key][flavour])
      Decoration.decorators[key][flavour] = {};
    Decoration.decorators[key][flavour].decorators = decorators;
    if (typeof extras !== "undefined") {
      Decoration.decorators[key][flavour].extras = extras;
    }
  }

  /**
   * @description Sets the global flavour resolver used by the decoration system.
   * @summary Replaces the static resolver consulted during decorator application and pending resolution.
   * @param {FlavourResolver} resolver Function resolving a target's flavour.
   * @returns {void}
   */
  static setResolver(resolver: FlavourResolver) {
    Decoration.flavourResolver = resolver;
  }

  /**
   * @description Determines whether a pending entry's flavour definition overrides the default.
   * @summary Delegates to the queue helper using the host's decorator cache.
   * @param {pending.PendingDecorator} entry Pending decorator entry to inspect.
   * @param {string} flavour Flavour being resolved.
   * @returns {boolean} True when the flavour-specific definition should override the default.
   */
  private static shouldOverrideEntry(
    entry: pending.PendingDecorator,
    flavour: string
  ): boolean {
    return pending.shouldOverrideEntry(this.host(), entry, flavour);
  }

  /**
   * @description Convenience static entry to start a decoration builder.
   * @summary Creates a new Decoration instance and initiates the builder chain with the provided key.
   * @param {string} key Decoration key to configure.
   * @return {DecorationBuilderMid} Builder instance for chaining definitions.
   */
  static for(key: string): DecorationBuilderMid {
    return new Decoration().for(key);
  }

  /**
   * @description Starts a builder for a specific flavour.
   * @summary Convenience method to begin a Decoration builder chain bound to the given flavour identifier, allowing registration of flavour-specific decorators.
   * @param {string} flavour Flavour name to bind to the builder.
   * @return {DecorationBuilderStart} Builder start interface to continue configuration.
   */
  static flavouredAs(flavour: string): DecorationBuilderStart {
    return new Decoration(flavour);
  }
}
