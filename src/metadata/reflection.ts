import { Constructor } from "./types";
import { DecorationKeys } from "../constants";
import { isForbiddenKeySegment } from "./store";

/**
 * @description Weak cache of interned metadata symbols keyed by constructor.
 * @summary Stores each computed {@link metadataSymbol} alongside the constructor name it was derived from so renamed classes recompute their symbol while unchanged constructors reuse the same interned symbol.
 * @private
 * @constant
 * @memberOf module:decoration
 */
const symbols = new WeakMap<object, { name: string; symbol: symbol }>();

/**
 * @description Computes and caches the interned metadata symbol for a constructor.
 * @summary Builds a `Symbol.for` key from the target's string representation and name, caching the result in a WeakMap for function constructors and recomputing it when the class name changes. Non-function objects use the same key format without caching.
 * @template M The model type described by the constructor.
 * @param {Constructor<M>} obj Constructor, or non-function object, whose metadata symbol should be resolved.
 * @returns {symbol} Interned symbol identifying the metadata bucket for the provided target.
 * @function metadataSymbol
 * @memberOf module:decoration
 */
export function metadataSymbol<M>(obj: Constructor<M>): symbol {
  // `obj.toString()` serialises the whole class source, and this runs on
  // every uncached metadata read: cache the symbol per constructor. Resolved
  // values use the separately invalidated lookup cache in resolve.ts. The
  // symbol is the one the expression yields (a function's source does not
  // change; a static `toString()` must be stable per constructor, as every
  // metadata key depends on it), recomputed if the class is renamed.
  if (typeof obj !== "function")
    return Symbol.for(
      [(obj as any).toString(), (obj as any).name].join(" - ")
    );
  const cached = symbols.get(obj);
  if (cached && cached.name === obj.name) return cached.symbol;
  const symbol = Symbol.for([obj.toString(), obj.name].join(" - "));
  symbols.set(obj, { name: obj.name, symbol });
  return symbol;
}

/**
 * @description Resolves the canonical constructor for the given model by following its own `__original` static property (DecorationKeys.CONSTRUCTOR). Inherited `__original` values from base classes are not considered.
 * @summary While the current constructor defines its own function-valued `__original` property, follows it recursively (nested wrappers are unwrapped) until a constructor without its own `__original` is reached. Stops on cycles or non-function values and returns the resolved constructor, or the provided model when no own `__original` exists.
 * @template M The model type described by the constructor.
 * @param {Constructor<M>} model Model used when recording metadata.
 * @returns {Constructor<M>} Canonical constructor if stored, otherwise the provided model.
 * @function resolveCanonicalConstructor
 * @memberOf module:decoration
 */
export function resolveCanonicalConstructor<M>(
  model: Constructor<M>
): Constructor<M> {
  if (typeof model !== "function") return model;
  const seen = new Set<Constructor>();
  let current: any = model;
  while (
    typeof current === "function" &&
    Object.prototype.hasOwnProperty.call(current, DecorationKeys.CONSTRUCTOR) &&
    !seen.has(current)
  ) {
    seen.add(current);
    const original = current[DecorationKeys.CONSTRUCTOR];
    if (typeof original !== "function" || seen.has(original)) break;
    current = original;
  }
  return current;
}

/**
 * @description Builds the canonical inheritance chain for a constructor, ordered from base to most-specific class.
 * @summary Walks the constructor prototype chain until reaching Function/Object, resolving each constructor through {@link resolveCanonicalConstructor} first so wrapper aliases collapse to their canonical constructor (following nested `__original` aliases) and following the canonical constructor's parent. Cycle-guarded and returned in base-to-leaf order.
 * @param {Constructor} model Constructor whose chain should be collected.
 * @returns {Constructor[]} Array of constructors ordered from base to leaf.
 * @function collectConstructorChain
 * @memberOf module:decoration
 */
export function collectConstructorChain(
  model: Constructor
): Constructor[] {
  const chain: Constructor[] = [];
  const visited = new Set<Constructor>();
  let current: any = model;

  while (
    typeof current === "function" &&
    current !== Function &&
    current !== Function.prototype
  ) {
    if (visited.has(current)) break;
    visited.add(current);

    const canonical = resolveCanonicalConstructor(
      current as Constructor
    ) as any;
    if (canonical !== current) {
      if (visited.has(canonical)) break;
      current = canonical;
      continue;
    }

    chain.push(canonical as Constructor);

    const parent = Object.getPrototypeOf(canonical);
    if (
      !parent ||
      parent === Function ||
      parent === Function.prototype ||
      parent === Object ||
      parent === Object.prototype
    )
      break;
    current = parent;
  }

  return chain.reverse();
}

/**
 * @description Host abstraction exposing the metadata operations required by reflection helpers.
 * @summary Implemented by the `Metadata` facade so reflection functions can resolve canonical constructors, compute symbols, read metadata, join keys, and consult the property index without coupling to static internals.
 * @interface ReflectionHost
 * @memberOf module:decoration
 */
export interface ReflectionHost {
  /**
   * @description Resolves the canonical constructor for a model.
   * @summary Delegates to the host's own constructor canonicalization.
   * @template M The model type described by the constructor.
   * @param {Constructor<M>} model Model constructor to canonicalize.
   * @returns {Constructor<M>} Canonical constructor or the provided model.
   */
  constr<M>(model: Constructor<M>): Constructor<M>;
  /**
   * @description Resolves the metadata symbol for a constructor.
   * @summary Returns the interned symbol bucket under which the model's metadata is stored.
   * @template M The model type described by the constructor.
   * @param {Constructor<M>} obj Constructor whose metadata symbol is required.
   * @returns {symbol} Symbol identifying the metadata bucket.
   */
  Symbol<M>(obj: Constructor<M>): symbol;
  /**
   * @description Reads metadata for a model at an optional key.
   * @summary Returns the whole metadata object when no key is provided, otherwise the value stored at the key path.
   * @param {Constructor} model Target constructor.
   * @param {string} [key] Optional key path to read.
   * @returns {any} Metadata value or `undefined` when absent.
   */
  get(model: Constructor, key?: string): any;
  /**
   * @description Joins path segments using the host's configured splitter.
   * @summary Constructs a metadata key path from the provided string segments.
   * @param {...string} strs Key segments to join.
   * @returns {string} Splitter-joined metadata key.
   */
  key(...strs: string[]): string;
  /**
   * @description Property index map keyed by metadata symbol.
   * @summary Tracks known property names per constructor symbol for quick property listing.
   * @type {Record<symbol, Set<string>>}
   */
  _propertiesIndex: Record<symbol, Set<string>>;
}

/**
 * @description Lists known property keys for a model.
 * @summary Returns the indexed property names when the host has a `_propertiesIndex` entry for the resolved model symbol. An existing entry is authoritative even when its Set is empty, so an explicitly recorded empty index yields an empty array rather than falling back to raw metadata. Only when no index entry exists does it read the raw metadata `properties` bucket and return its own enumerable keys filtered to exclude forbidden keys (`__proto__`, `prototype`, `constructor`), or `undefined` when no metadata or no `properties` bucket exists.
 * @param {ReflectionHost} host Metadata host providing symbol/get and property index access.
 * @param {Constructor} model Target constructor whose property metadata should be inspected.
 * @returns {string[]|undefined} Array of property names (possibly empty when the authoritative index entry is empty or the raw `properties` bucket only has forbidden keys), or `undefined` when no index entry exists and no raw property metadata is available.
 * @function listProperties
 * @memberOf module:decoration
 */
export function listProperties(
  host: ReflectionHost,
  model: Constructor
): string[] | undefined {
  const resolvedModel = host.constr(model);
  const symbol = host.Symbol(resolvedModel);
  const indexed = host._propertiesIndex[symbol];
  if (indexed) return [...indexed];
  const meta = host.get(resolvedModel);
  if (!meta || !meta.properties) return undefined;
  return Object.keys(meta.properties).filter(
    (prop) => !isForbiddenKeySegment(prop)
  );
}

/**
 * @description Lists known methods for a model.
 * @summary Reads the metadata entry and returns the method names that have recorded signature metadata for the provided constructor.
 * @param {ReflectionHost} host Metadata host providing key/get access.
 * @param {Constructor} model Target constructor whose method metadata should be inspected.
 * @returns {string[]|undefined} Array of method names or `undefined` if no metadata exists.
 * @function listMethods
 * @memberOf module:decoration
 */
export function listMethods(
  host: ReflectionHost,
  model: Constructor
): string[] | undefined {
  const meta = host.get(model, DecorationKeys.METHODS);
  if (!meta) return undefined;
  return Object.keys(meta);
}

/**
 * @description Retrieves a human-readable description for a class or a property.
 * @summary Looks up the description stored under the metadata "description" map. If a property key is provided, returns the property's description; otherwise returns the class description.
 * @template M The model type described by the constructor.
 * @param {ReflectionHost} host Metadata host providing key/get access.
 * @param {Constructor<M>} model Target constructor whose description is being retrieved.
 * @param {string} [prop] Optional property key (typed as `keyof M`) for which to fetch the description.
 * @returns {string|undefined} Description text if present, otherwise `undefined`.
 * @function describeModel
 * @memberOf module:decoration
 */
export function describeModel<M>(
  host: ReflectionHost,
  model: Constructor<M>,
  prop?: keyof M
): string | undefined {
  return host.get(
    model,
    host.key(
      DecorationKeys.DESCRIPTION,
      (prop ? prop : DecorationKeys.CLASS) as string
    )
  );
}

/**
 * @description Retrieves the recorded params for a method.
 * @summary Reads the metadata entry under `methods.<prop>.design:paramtypes` to return the parameter constructors for the given method.
 * @template M The model type described by the constructor.
 * @param {ReflectionHost} host Metadata host providing key/get access.
 * @param {Constructor<M>} model Target constructor owning the method metadata.
 * @param {string} prop Method name whose parameters should be fetched.
 * @returns {any[]|undefined} Array of constructor references describing each parameter or `undefined` when not available.
 * @function methodParams
 * @memberOf module:decoration
 */
export function methodParams<M>(
  host: ReflectionHost,
  model: Constructor<M>,
  prop: string
): any[] | undefined {
  return host.get(
    model,
    host.key(DecorationKeys.METHODS, prop, DecorationKeys.DESIGN_PARAMS)
  );
}

/**
 * @description Retrieves a single recorded parameter type for a method.
 * @summary Looks up the parameter metadata for the provided index, enforcing bounds and returning the constructor reference for that argument.
 * @template M The model type described by the constructor.
 * @param {ReflectionHost} host Metadata host providing key/get access.
 * @param {Constructor<M>} model Target constructor owning the method metadata.
 * @param {string} prop Method name whose parameter should be returned.
 * @param {number} index Zero-based index of the desired parameter metadata.
 * @returns {any|undefined} Constructor reference for the parameter or `undefined` if not recorded.
 * @throws {Error} When the requested index exceeds the recorded parameter list.
 * @function methodParam
 * @memberOf module:decoration
 */
export function methodParam<M>(
  host: ReflectionHost,
  model: Constructor<M>,
  prop: string,
  index: number
): any | undefined {
  const params = methodParams(host, model, prop);
  if (!params) return undefined;
  if (index > params.length - 1)
    throw new Error(
      `Parameter index ${index} out of range for ${String(prop)}`
    );
  return params[index];
}

/**
 * @description Retrieves the recorded return type for a method.
 * @summary Reads the metadata entry under `methods.<prop>.design:returntype` to return the return type for the given method.
 * @template M The model type described by the constructor.
 * @param {ReflectionHost} host Metadata host providing key/get access.
 * @param {Constructor<M>} model Target constructor whose method metadata should be inspected.
 * @param {string} prop Method name whose return type should be fetched.
 * @returns {any|undefined} Constructor reference for the return type or `undefined` when not available.
 * @function methodReturn
 * @memberOf module:decoration
 */
export function methodReturn<M>(
  host: ReflectionHost,
  model: Constructor<M>,
  prop: string
): any | undefined {
  return host.get(
    model,
    host.key(DecorationKeys.METHODS, prop, DecorationKeys.DESIGN_RETURN)
  );
}

/**
 * @description Retrieves the recorded design type for a property.
 * @summary Reads the metadata entry under `properties.<prop>` to return the constructor recorded for the given property name.
 * @param {ReflectionHost} host Metadata host providing key/get access.
 * @param {Constructor} model Target constructor whose property metadata should be inspected.
 * @param {string} prop Property name whose type metadata should be returned.
 * @returns {Constructor|undefined} Constructor reference for the property type or `undefined` if not available.
 * @function propertyType
 * @memberOf module:decoration
 */
export function propertyType(
  host: ReflectionHost,
  model: Constructor,
  prop: string
) {
  return host.get(
    model,
    host.key(DecorationKeys.PROPERTIES, prop)
  );
}
