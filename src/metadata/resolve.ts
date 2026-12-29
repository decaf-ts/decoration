import { Constructor } from "./types";
import { DecorationState } from "../constants";
import { resolvePendingDecorators } from "../decoration/metadataLink";
import { cloneMetadataValue, isPlainObject } from "./value";

function deepFreezeResolvedValue<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  if (!Array.isArray(value) && !isPlainObject(value)) return value;
  Reflect.ownKeys(value as Record<string | symbol, any>).forEach((key) => {
    deepFreezeResolvedValue((value as Record<string | symbol, any>)[key as any]);
  });
  return Object.freeze(value) as T;
}

function chainSignature(
  constructors: Constructor[]
): Array<{ name: string; parent: unknown }> {
  return constructors.map((ctor) => ({
    name: ctor.name,
    parent: Object.getPrototypeOf(ctor),
  }));
}

function chainMatches(
  constructors: Constructor[],
  chain: Array<{ name: string; parent: unknown }> | undefined
): boolean {
  if (!chain || chain.length !== constructors.length) return false;
  for (let i = 0; i < constructors.length; i++) {
    const ctor = constructors[i];
    const signature = chain[i];
    if (
      ctor.name !== signature.name ||
      Object.getPrototypeOf(ctor) !== signature.parent
    )
      return false;
  }
  return true;
}

/**
 * @description Cached resolved metadata entry for a constructor.
 * @summary Stores the identity checks and merged per-key values computed by the resolved metadata cache so repeated reads avoid re-walking the inheritance chain.
 * @interface ResolvedMetadataEntry
 * @memberOf module:decoration
 */
export interface ResolvedMetadataEntry {
  /**
   * @description Constructor name captured when the entry was created.
   * @summary Used to detect renames that require invalidating the cache.
   * @type {string}
   */
  name: string;
  /**
   * @description Parent constructor observed when the entry was created.
   * @summary Used to detect prototype changes that require invalidating the cache.
   * @type {unknown}
   */
  parent: unknown;
  /**
   * @description Constructors contributing metadata, ordered from base to leaf.
   * @type {Constructor[]}
   */
  constructors: Constructor[];
  chain: Array<{ name: string; parent: unknown }>;
  /**
   * @description Resolved metadata values keyed by metadata key.
   * @summary Includes `undefined` for whole-bucket reads alongside string and symbol keys for specific metadata paths. Cached misses are stored as `undefined`.
   * @type {Map<string|symbol|undefined, any>}
   */
  values: Map<string | symbol | undefined, any>;
}

/**
 * @description Host abstraction exposing the operations required by metadata resolution.
 * @summary Implemented by the `Metadata` facade so the resolver can canonicalize constructors, synchronize and invalidate caches, read raw buckets, clone public values, and merge inheritance chains without coupling to static internals.
 * @interface ResolutionHost
 * @memberOf module:decoration
 */
export interface ResolutionHost {
  /**
   * @description Resolves the canonical constructor for a model.
   * @template M The model type described by the constructor.
   * @param {Constructor<M>} model Model constructor to canonicalize.
   * @returns {Constructor<M>} Canonical constructor or the provided model.
   */
  constr<M>(model: Constructor<M>): Constructor<M>;
  /**
   * @description Ensures the resolution cache matches the current backing store and splitter.
   * @summary Invalidates the cache when the metadata store identity or splitter changed since it was last synchronized.
   * @returns {void}
   */
  synchronizeCache(): void;
  /**
   * @description Invalidates resolved metadata lookups and advances the revision.
   * @returns {void}
   */
  invalidate(): void;
  /**
   * @description Reads raw metadata for a symbol and optional key.
   * @param {symbol} symbol Symbol identifying the metadata bucket.
   * @param {string|symbol} [key] Optional key path or symbol key.
   * @returns {any} Raw metadata value or `undefined` when absent.
   */
  innerGet(symbol: symbol, key?: string | symbol): any;
  /**
   * @description Produces a defensive copy for public metadata reads.
   * @param {any} value Metadata value to clone.
   * @returns {any} Cloned metadata value.
   */
  cloneMetadataValue(value: any): any;
  /**
   * @description Builds the inheritance chain for a constructor.
   * @param {Constructor} model Constructor whose chain should be collected.
   * @returns {Constructor[]} Constructors ordered from base to leaf.
   */
  collectConstructorChain(model: Constructor): Constructor[];
  /**
   * @description Reads the decoration state for a constructor.
   * @param {Constructor} model Constructor to inspect.
   * @returns {boolean|DecorationState} Recorded decoration state or `false` when undecorated.
   */
  isDecorated(model: Constructor): boolean | DecorationState;
  /**
   * @description Merges metadata values gathered along an inheritance chain.
   * @param {any[]} values Metadata values ordered from base to child.
   * @returns {any} Merged metadata value.
   */
  mergeMetadataChain(values: any[]): any;
  /**
   * @description Resolves the metadata symbol for a constructor.
   * @template M The model type described by the constructor.
   * @param {Constructor<M>} obj Constructor whose symbol is required.
   * @returns {symbol} Metadata bucket symbol.
   */
  Symbol<M>(obj: Constructor<M>): symbol;
  /**
   * @description Cache of resolved metadata entries keyed by constructor.
   * @type {WeakMap<Constructor, ResolvedMetadataEntry>}
   */
  _resolved: WeakMap<Constructor, ResolvedMetadataEntry>;
}

/**
 * @description Resolves metadata for a model and optional key using an invalidation-aware cache.
 * @summary Canonicalizes the model, synchronizes the resolution cache, and reuses cached values for the model name and prototype identity. Pending decorators are resolved before merging constructor-chain values; results are cached only when no constructor is still pending or ongoing. Public reads return defensive clones, and cached entries are invalidated automatically when the model name, parent constructor, metadata store, or splitter changes.
 * @param {ResolutionHost} host Host providing metadata access and cache primitives.
 * @param {Constructor} model Model constructor to resolve metadata for.
 * @param {string|symbol} [key] Optional metadata key path or symbol to resolve.
 * @returns {any} Resolved metadata value, or `undefined` when no values were recorded.
 * @function resolveMetadataKey
 * @mermaid
 * sequenceDiagram
 *   autonumber
 *   participant C as Caller
 *   participant R as resolveMetadataKey
 *   participant H as ResolutionHost
 *   participant D as resolvePendingDecorators
 *   C->>+R: (host, model, key)
 *   R->>+H: constr(model) and synchronizeCache()
 *   H-->>-R: canonical model
 *   alt non-function model
 *     R->>+H: innerGet(fallbackSymbol, key)
 *     H-->>-R: value
 *     R-->>-C: value
 *   end
 *   R->>+H: read _resolved cache entry
 *   H-->>-R: cached entry or undefined
 *   alt cached entry stale
 *     R->>+H: invalidate()
 *     H-->>-R: cache cleared
 *   end
 *   alt cached value for key
 *     R->>+H: cloneMetadataValue(cached value)
 *     H-->>-R: cloned value
 *     R-->>-C: cloned value
 *   end
 *   R->>+H: collectConstructorChain(model)
 *   H-->>-R: constructors
 *   loop each constructor
 *     R->>+H: isDecorated(constructor)
 *     H-->>-R: state
 *     alt state is PENDING
 *       R->>+D: resolvePendingDecorators(constructor)
 *       D-->>-R: resolved
 *     end
 *   end
 *   R->>+H: innerGet(Symbol(ctor), key) per constructor
 *   H-->>-R: collected values
 *   R->>+H: mergeMetadataChain(collected values)
 *   H-->>-R: merged value
 *   opt result is cacheable
 *     R->>+H: store merged value and cloneMetadataValue(value)
 *     H-->>-R: cloned value
 *     R-->>-C: cloned value
 *   end
 *   R-->>-C: merged value
 * @memberOf module:decoration
 */
export function resolveMetadataKey(
  host: ResolutionHost,
  model: Constructor,
  key?: string | symbol
): any {
  const resolvedModel = host.constr(model);
  host.synchronizeCache();
  if (typeof resolvedModel !== "function") {
    const fallbackSymbol = Symbol.for(
      (resolvedModel as unknown as { toString(): string }).toString()
    );
    return host.innerGet(fallbackSymbol, key);
  }

  let cached = host._resolved.get(resolvedModel);
  const parent = Object.getPrototypeOf(resolvedModel);
  if (
    cached &&
    (cached.name !== resolvedModel.name ||
      cached.parent !== parent ||
      !chainMatches(cached.constructors, cached.chain))
  ) {
    host.invalidate();
    cached = undefined;
  }
  if (cached?.values.has(key))
    return cloneMetadataValue(cached.values.get(key));

  const constructors =
    cached?.constructors ?? host.collectConstructorChain(resolvedModel);
  if (!constructors.length)
    return host.innerGet(Symbol.for(resolvedModel.toString()), key);
  if (!cached) {
    for (const constructor of constructors) {
      if (host.isDecorated(constructor) === DecorationState.PENDING)
        resolvePendingDecorators(constructor);
    }
    // A resolver can itself read/write metadata. Never cache partially
    // resolved values, and use the generation after its writes complete.
    if (
      !constructors.some((c) => {
        const state = host.isDecorated(c);
        return (
          state === DecorationState.PENDING ||
          state === DecorationState.ONGOING
        );
      })
    ) {
      cached = host._resolved.get(resolvedModel) ?? {
        name: resolvedModel.name,
        parent,
        constructors,
        chain: chainSignature(constructors),
        values: new Map(),
      };
      host._resolved.set(resolvedModel, cached);
    }
  }
  const collectedValues = constructors
    .map((ctor) => host.innerGet(host.Symbol(ctor), key))
    .filter((value) => value !== undefined);

  const value = collectedValues.length
    ? host.mergeMetadataChain(collectedValues)
    : undefined;
  if (cached) {
    const frozen = deepFreezeResolvedValue(cloneMetadataValue(value));
    cached.values.set(key, frozen);
    // Public reads retain the existing defensive-copy contract.
    return cloneMetadataValue(frozen);
  }
  return cloneMetadataValue(value);
}
