import { BasicMetadata, Constructor } from "./types";
import {
  DecorationKeys,
  DecorationState,
  DefaultFlavour,
  ObjectKeySplitter,
} from "../constants";
import "reflect-metadata";
import { PACKAGE_NAME, VERSION } from "../version";
import { resolveFlavour } from "../decoration/metadataLink";
import {
  clonePublicMetadataValue as cloneValue,
  isPlainObject as isPlainMetadataObject,
  mergeMetadataChain as mergeChain,
  mergePlainObjects as mergeObjects,
} from "./value";
import {
  getValueBySplitter,
  innerGet as innerGetValue,
  innerSet as innerSetValue,
  recordPropertyKeys,
  setValueBySplitter,
} from "./store";
import {
  collectConstructorChain as collectChain,
  describeModel,
  listMethods,
  listProperties,
  methodParam,
  methodParams,
  methodReturn,
  metadataSymbol,
  propertyType,
  ReflectionHost,
  resolveCanonicalConstructor,
} from "./reflection";
import {
  ResolvedMetadataEntry,
  ResolutionHost,
  resolveMetadataKey,
} from "./resolve";

export { getValueBySplitter, setValueBySplitter };

/**
 * @description Centralized runtime metadata store bound to constructors.
 * @summary Provides utilities to read and write structured metadata for classes and their members, with optional mirroring onto the constructor via a well-known symbol key. Supports nested key paths using a configurable splitter, decorator category registration via {@link Metadata.registerDecorator} and {@link Metadata.decorators}, and offers both instance and static APIs; storage, reflection, and resolution mechanics are delegated to internal metadata modules while this facade preserves the public API. Importing this module self-registers the package name and version through {@link Metadata.registerLibrary}.
 * @template M The model type the metadata belongs to.
 * @template META Extends BasicMetadata<M> representing the metadata structure.
 * @param {string} [flavour=DefaultFlavour] Optional flavour identifier applied when instantiating helper builders.
 * @class
 * @example
 * // Define and read metadata for a class
 * class User { name!: string }
 * Metadata.set(User, "description.class", "A user model");
 * Metadata.set(User, "properties.name", String);
 * const desc = Metadata.get(User, "description.class"); // "A user model"
 * const type = Metadata.type(User, "name"); // String
 * @mermaid
 * sequenceDiagram
 *   participant C as Constructor
 *   participant S as Metadata (static)
 *   C->>S: set(User, "properties.name", String)
 *   C->>S: get(User, "properties.name")
 *   S-->>C: String
 */
export class Metadata {
  private static _allowReRegistration = false;
  /**
   * @description Registered decorator category names recorded through {@link Metadata.registerDecorator}.
   * @summary Tracks category names so {@link Metadata.categories} can report those whose top-level symbol bucket still exists.
   * @private
   */
  private static _categories = new Set<string>();
  /**
   * @description In-memory storage of metadata by constructor symbol
   * @summary Maps a Symbol derived from the constructor to its metadata object, enabling efficient lookup.
   */
  private static _metadata: Record<symbol, any> = {};

  private static _revision = 0;
  private static _cacheStore = this._metadata;
  private static _cacheSplitter = ObjectKeySplitter;
  private static _resolved = new WeakMap<Constructor, ResolvedMetadataEntry>();

  /**
   * @description Metadata generation shared by consumers caching derived schema data.
   * @summary Synchronizes the cache first and returns the current revision, which increases whenever metadata is invalidated.
   * @private
   * @returns {number} Current metadata revision.
   */
  private static get revision(): number {
    this.synchronizeCache();
    return this._revision;
  }

  /**
   * @description Invalidates inherited lookups after metadata changes.
   * @summary Advances the revision, clears the resolved metadata cache, and re-binds the cache to the current metadata store and splitter. Call this after changing mirrored metadata, retained input objects, or constructor prototypes directly; ordinary Metadata.set() calls and decorator rollback invalidate automatically.
   * @private
   * @returns {void}
   */
  private static invalidate(): void {
    if (this._cacheStore !== this._metadata) this._categories.clear();
    this._revision++;
    this._resolved = new WeakMap();
    this._cacheStore = this._metadata;
    this._cacheSplitter = this.splitter;
  }

  /**
   * @description Ensures the resolution cache matches the current metadata store and splitter.
   * @summary Invalidates the cache when the backing metadata store identity or configured splitter changed since the last synchronization.
   * @returns {void}
   */
  private static synchronizeCache(): void {
    if (
      this._cacheStore !== this._metadata ||
      this._cacheSplitter !== this.splitter
    )
      this.invalidate();
  }

  /**
   * @description Property index store keyed by constructor symbol
   * @summary Tracks property keys that have been decorated, independent of metadata bucket mutations.
   */
  private static _propertiesIndex: Record<symbol, Set<string>> = {};

  /**
   * @description Path delimiter for nested metadata keys
   * @summary Used by get/set operations to navigate nested structures, defaults to ObjectKeySplitter.
   */
  static splitter = ObjectKeySplitter;
  /**
   * @description Symbol key used to mirror metadata on the constructor
   * @summary When mirroring is enabled, the metadata object is defined on the constructor under the non-enumerable baseKey.
   */
  static baseKey = DecorationKeys.REFLECT;
  /**
   * @description Controls whether metadata is mirrored onto the constructor
   * @summary When true, the metadata object is defined on the constructor under the non-enumerable baseKey.
   */
  static mirror: boolean = true;

  private constructor() {}

  /**
   * @description Resolves the interned metadata symbol for a constructor.
   * @summary Delegates to {@link metadataSymbol}, which caches symbols per constructor and recomputes them when a class is renamed.
   * @template M The model type described by the constructor.
   * @param {Constructor<M>} obj Constructor, or non-function object, whose metadata symbol should be resolved.
   * @returns {symbol} Interned symbol identifying the metadata bucket for the target.
   */
  static Symbol<M>(obj: Constructor<M>) {
    return metadataSymbol(obj);
  }

  // No scheduling or readiness tracking here; callers should only
  // use Reflect.getOwnMetadata to read design:type when needed.

  /**
   * @description Lists known property keys for a model.
   * @summary Reads the metadata entry and returns the names of properties that have recorded type information.
   * @param {Constructor} model Target constructor whose property metadata should be inspected.
   * @return {string[]|undefined} Array of property names or `undefined` if no metadata exists.
   */
  static properties(model: Constructor): string[] | undefined {
    return listProperties(this.reflectionHost(), model);
  }

  /**
   * @description Controls whether libraries may re-register their metadata.
   * @summary Updates the flag consulted by {@link Metadata.registerLibrary}; when enabled, a previously registered library may be registered again instead of throwing.
   * @param {boolean} [value=true] Whether to allow library re-registration.
   * @returns {void}
   */
  static allowReregistration(value = true) {
    this._allowReRegistration = value;
  }

  /**
   * @description Lists known methods for a model.
   * @summary Reads the metadata entry and returns the method names that have recorded signature metadata for the provided constructor.
   * @param {Constructor} model Target constructor whose method metadata should be inspected.
   * @return {string[]|undefined} Array of method names or `undefined` if no metadata exists.
   */
  static methods(model: Constructor): string[] | undefined {
    return listMethods(this.reflectionHost(), model);
  }

  /**
   * @description Retrieves a human-readable description for a class or a property.
   * @summary Looks up the description stored under the metadata "description" map. If a property key is provided, returns the property's description; otherwise returns the class description.
   * @template M
   * @param {Constructor<M>} model Target constructor whose description is being retrieved.
   * @param {string} [prop] Optional property key (typed as `keyof M`) for which to fetch the description.
   * @return {string|undefined} Description text if present, otherwise `undefined`.
   */
  static description<M>(
    model: Constructor<M>,
    prop?: keyof M
  ): string | undefined {
    return describeModel(this.reflectionHost(), model, prop);
  }

  /**
   * @description Resolves the flavour associated with a model.
   * @summary Queries the globally registered flavour resolver and falls back to the library default when no resolver is registered.
   * @param {Constructor} model Model constructor whose flavour should be resolved.
   * @returns {string} Resolved flavour identifier.
   */
  static flavourOf(model: Constructor): string {
    return resolveFlavour(model);
  }

  /**
   * @description Lists constructors registered under a flavour.
   * @summary Reads the shared flavour registration bucket and returns the constructors associated with the provided flavour identifier.
   * @param {string} flavour Flavour identifier to look up.
   * @returns {Constructor[]} Constructors registered for the flavour, or an empty array when none exist.
   */
  static flavouredAs(flavour: string): Constructor[] {
    return this.innerGet(Symbol.for(DecorationKeys.FLAVOUR), flavour) || [];
  }

  /**
   * @description Finds the flavour registered for a model.
   * @summary Searches the flavour registration bucket for the canonical constructor and returns its flavour, preferring non-default flavours over the default fallback.
   * @param {Constructor} model Model constructor whose registered flavour should be found.
   * @returns {string|undefined} Registered flavour identifier or `undefined` when the model is not registered.
   */
  static registeredFlavour(model: Constructor): string | undefined {
    const registry = this.innerGet(Symbol.for(DecorationKeys.FLAVOUR));
    if (!registry) return undefined;
    const constr = this.constr(model);
    let fallback: string | undefined;
    for (const [flavour, constructors] of Object.entries(
      registry as Record<string, Constructor[]>
    )) {
      if (Array.isArray(constructors)) {
        const resolved = constructors.some(
          (registered) => this.constr(registered) === constr
        );
        if (resolved) {
          if (flavour === DefaultFlavour) {
            fallback = fallback || flavour;
            continue;
          }
          return flavour;
        }
      }
    }
    return fallback;
  }

  /**
   * @description Retrieves the recorded params for a method.
   * @summary Reads the metadata entry under `methods.<prop>.design:paramtypes` to return the parameter constructors for the given method.
   * @template M
   * @param {Constructor<M>} model Target constructor owning the method metadata.
   * @param {string} prop Method name whose parameters should be fetched.
   * @return {any[]|undefined} Array of constructor references describing each parameter or `undefined` when not available.
   */
  static params<M>(model: Constructor<M>, prop: string): any[] | undefined {
    return methodParams(this.reflectionHost(), model, prop);
  }

  /**
   * @description Retrieves a single recorded parameter type for a method.
   * @summary Looks up the parameter metadata for the provided index, enforcing bounds and returning the constructor reference for that argument.
   * @template M
   * @param {Constructor<M>} model Target constructor owning the method metadata.
   * @param {string} prop Method name whose parameter should be returned.
   * @param {number} index Zero-based index of the desired parameter metadata.
   * @return {any|undefined} Constructor reference for the parameter or `undefined` if not recorded.
   */
  static param<M>(
    model: Constructor<M>,
    prop: string,
    index: number
  ): any | undefined {
    return methodParam(this.reflectionHost(), model, prop, index);
  }

  /**
   * @description Retrieves the recorded return type for a method.
   * @summary Reads the metadata entry under `methods.<prop>.design:returntype` to return the return type for the given method.
   * @template M
   * @param {Constructor<M>} model Target constructor whose method metadata should be inspected.
   * @param {string} prop Method name whose return type should be fetched.
   * @return {any|undefined} Constructor reference for the return type or `undefined` when not available.
   */
  static return<M>(model: Constructor<M>, prop: string): any | undefined {
    return methodReturn(this.reflectionHost(), model, prop);
  }

  /**
   * @description Retrieves the recorded design type for a property.
   * @summary Reads the metadata entry under `properties.<prop>` to return the constructor recorded for the given property name.
   * @param {Constructor} model Target constructor whose property metadata should be inspected.
   * @param {string} prop Property name whose type metadata should be returned.
   * @return {Constructor|undefined} Constructor reference for the property type or `undefined` if not available.
   */
  static type(model: Constructor, prop: string) {
    return propertyType(this.reflectionHost(), model, prop);
  }

  /**
   * @description Resolves the canonical constructor for the given model by following its own `__original` static property (DecorationKeys.CONSTRUCTOR). Inherited `__original` values from base classes are not considered.
   * @summary While the current constructor defines its own function-valued `__original` property, follows it recursively (unwrapping nested wrappers) until a constructor without its own `__original` is reached, stopping on cycles or non-function values; returns the provided model when no own `__original` exists.
   * @template M
   * @param {Constructor<M>} model Model used when recording metadata.
   * @return {Constructor<M>} Canonical constructor if stored, otherwise the provided one`.
   */
  static constr<M>(model: Constructor<M>): Constructor<M> {
    return resolveCanonicalConstructor(model);
  }

  /**
   * @description Retrieves metadata for a model or a specific key within it.
   * @summary When called with a constructor only, returns the entire metadata object associated with the model. When a key path is provided, returns the value stored at that nested key.
   * @template M
   * @template META
   * @param {Constructor<M>} model Target constructor used to locate the metadata record.
   * @return {META|undefined} Metadata object, the value at the key path, or `undefined` if nothing exists.
   */
  static get<M, META extends BasicMetadata<M> = BasicMetadata<M>>(
    model: Constructor<M>
  ): META | undefined;
  /**
   * @description Retrieves metadata for a model or a specific key within it.
   * @summary When called with a constructor only, returns the entire metadata object associated with the model. When a key path is provided, returns the value stored at that nested key.
   * @template M
   * @template META
   * @param {Constructor<M>} model Target constructor used to locate the metadata record.
   * @param {string} key Nested key path to fetch a specific value.
   * @return {META|*|undefined} Metadata object, the value at the key path, or `undefined` if nothing exists.
   */
  static get(model: Constructor, key: string): any;
  /**
   * @description Retrieves metadata for a model or a specific key within it.
   * @summary When called with a constructor only, returns the entire metadata object associated with the model. When a key path is provided, returns the value stored at that nested key.
   * @template M
   * @template META
   * @param {Constructor<M>|string} model Target constructor used to locate the metadata record or a pre-resolved symbol identifier.
   * @param {string} [key] Optional nested key path to fetch a specific value.
   * @return {META|*|undefined} Metadata object, the value at the key path, or `undefined` if nothing exists.
   */
  static get(model: Constructor, key?: string) {
    if (key === DecorationKeys.CONSTRUCTOR) return this.constr(model);
    return resolveMetadataKey(
      this.resolutionHost(),
      model,
      key as string | symbol | undefined
    );
  }

  /**
   * @description Reads the recorded decoration state for a constructor.
   * @summary Canonicalizes the model and returns the decoration metadata value or `false` when none is recorded.
   * @param {Constructor} model Constructor to inspect.
   * @returns {boolean|DecorationState} Recorded decoration state or `false` when undecorated.
   */
  private static isDecorated(model: Constructor): boolean | DecorationState {
    const resolvedModel = this.constr(model);
    const meta = this.innerGet(
      this.Symbol(resolvedModel),
      DecorationKeys.DECORATION
    );
    return meta || false;
  }

  /**
   * @description Retrieves metadata stored under a symbol key.
   * @summary Internal helper that resolves and optionally drills into the in-memory metadata map for the provided symbol and key path.
   * @param {symbol} symbol Symbol representing the metadata bucket.
   * @param {string|symbol} [key] Optional nested key referencing a specific metadata entry.
   * @return {any} Stored metadata object or value for the provided key, or `undefined` when absent.
   */
  private static innerGet(symbol: symbol, key?: string | symbol) {
    return innerGetValue(this._metadata, symbol, key, this.splitter);
  }

  /**
   * @description Builds the canonical inheritance chain for a constructor, ordered from base to most-specific class.
   * @summary Walks the constructor prototype chain while resolving each constructor through its canonical `__original` alias and returns the collected canonical constructors in base-to-leaf order.
   * @param {Constructor} model Constructor whose chain should be collected.
   * @return {Constructor[]} Array of constructors ordered from base to leaf.
   */
  private static collectConstructorChain(model: Constructor): Constructor[] {
    return collectChain(model);
  }

  /**
   * @description Merges metadata values collected across the inheritance chain.
   * @summary Performs a deep merge for plain objects while letting non-object values override earlier ones to preserve child metadata precedence.
   * @param {any[]} values Metadata values gathered from base to child.
   * @return {any} Aggregated metadata value respecting inheritance precedence.
   */
  private static mergeMetadataChain(values: any[]) {
    return mergeChain(values);
  }

  /**
   * @description Produces a defensive copy of a metadata value using the public metadata read contract.
   * @summary Arrays are shallow-cloned, plain objects are deep-cloned, and all other values retain their identity.
   * @param {any} value Metadata value to clone.
   * @returns {any} Cloned metadata value preventing mutation of the backing store.
   */
  private static cloneMetadataValue(value: any) {
    return cloneValue(value);
  }

  /**
   * @description Deeply merges two plain metadata objects.
   * @summary Recursively merges nested plain objects while cloning arrays; values from `source` override those from `target` when conflicts occur.
   * @param {Record<string, any>} target Base object to merge into.
   * @param {Record<string, any>} source Object providing overriding metadata.
   * @return {Record<string, any>} Newly merged metadata object.
   */
  private static mergePlainObjects(
    target: Record<string, any>,
    source: Record<string, any>
  ): Record<string, any> {
    return mergeObjects(target, source);
  }

  /**
   * @description Checks if a value is a plain object suitable for deep merging.
   * @summary Ensures arrays, null, and class instances are excluded while accepting objects created via literal or null-prototype syntax.
   * @param {any} value Value to inspect.
   * @returns {boolean} True when the value is a plain object.
   */
  private static isPlainObject(value: any): value is Record<string, any> {
    return isPlainMetadataObject(value);
  }

  /**
   * @description Writes metadata under a symbol key.
   * @summary Invalidates derived lookups, then ensures the metadata bucket exists for the provided symbol and persists the given value, drilling into nested structures when the key is a string path.
   * @param {symbol} symbol Symbol representing the metadata bucket.
   * @param {string|symbol} key Nested key path or direct symbol under which to store the metadata value.
   * @param {any} value Value persisted in the metadata store.
   * @returns {void}
   */
  private static innerSet(symbol: symbol, key: string | symbol, value: any) {
    this.invalidate();
    innerSetValue(this._metadata, symbol, key, value, this.splitter);
  }

  /**
   * @description Writes a metadata value at a given nested key path.
   * @summary Ensures the metadata record exists for the constructor, mirrors it on the constructor when enabled, and sets the provided value on the nested key path using the configured splitter.
   * @template M
   * @param {Constructor<M>|string} model Target constructor to which the metadata belongs or a direct identifier string.
   * @param {string} key Nested key path at which to store the value.
   * @param {any} value Value to store in the metadata.
   * @return {void}
   */
  static set(model: Constructor | string, key: string, value: any): void {
    if (key === DecorationKeys.CONSTRUCTOR) {
      Object.defineProperty(model, DecorationKeys.CONSTRUCTOR, {
        enumerable: false,
        configurable: false,
        writable: false,
        value: value,
      });
      this.invalidate();
      return;
    }
    if (typeof model !== "string") model = this.constr(model) || model;
    const symbol =
      typeof model === "string" ? Symbol.for(model) : this.Symbol(model);
    if (typeof key === "string") {
      recordPropertyKeys(
        this._propertiesIndex,
        symbol,
        key,
        value,
        this.splitter
      );
    }
    this.innerSet(symbol, key, value);
    if (
      typeof model !== "string" &&
      Metadata.mirror &&
      !Object.prototype.hasOwnProperty.call(model, this.baseKey)
    ) {
      Object.defineProperty(model, this.baseKey, {
        enumerable: false,
        configurable: false,
        writable: false,
        value: this._metadata[symbol],
      });
    }
  }

  /**
   * @description Registers a decoration-aware library and its version.
   * @summary Stores the version string for an integrating library under the shared libraries metadata symbol, preventing duplicate registrations for the same library identifier. Importing `@decaf-ts/decoration` invokes this method at module load to self-register the package name and version, so consumers do not need to register it explicitly.
   * @param {string} library Package name or identifier to register.
   * @param {string} version Semantic version string associated with the library.
   * @return {void}
   * @throws {Error} If the library has already been registered.
   */
  static registerLibrary(library: string, version: string) {
    const symbol = Symbol.for(DecorationKeys.LIBRARIES);
    const lib = this.innerGet(symbol, library);
    if (lib && !this._allowReRegistration)
      throw new Error(
        `Library already ${library} registered with version ${version}`
      );
    this.innerSet(symbol, library, version);
  }

  /**
   * @description Lists registered decoration-aware libraries.
   * @summary Returns the in-memory map of library identifiers to semantic versions that have been registered with the Decoration metadata store.
   * @return {Record<string, string>} Map of registered library identifiers to their version strings.
   */
  static libraries(): Record<string, string> {
    const symbol = Symbol.for(DecorationKeys.LIBRARIES);
    return this.innerGet(symbol) || {};
  }

  /**
   * @description Registers a decorator value under a category and key.
   * @summary Stores the decorator in the top-level metadata bucket identified by `Symbol.for(category)`, using the configured {@link Metadata.splitter} to resolve nested key paths within that bucket. Category names identify symbol buckets rather than nested paths; {@link DecorationKeys.DECORATORS} (`"decorators"`) coordinates with the existing validation decorator storage under `validation.<key>`. Both category and key must be non-empty, non-whitespace strings, and repeated registration of the same category and key is last-write-wins. This is the intended import-time registration mechanism for ModelBuilder discovery; extension packs and explicit install facades are not used.
   * @template T Type of the registered decorator value.
   * @param {string} category Category name whose `Symbol.for(category)` bucket receives the decorator.
   * @param {string} key Key or splitter-delimited nested key path identifying the decorator within the category.
   * @param {T} decorator Decorator value to store.
   * @returns {void}
   * @throws {Error} When `category` or `key` is not a non-empty string.
   * @example
   * const factory = (value: string) => value;
   * Metadata.registerDecorator(DecoratorCategories.DECORATORS, "validation.custom", factory);
   * const registered = Metadata.decorators(DecoratorCategories.DECORATORS, "validation.custom"); // factory
   */
  static registerDecorator<T = any>(
    category: string,
    key: string,
    decorator: T
  ): void {
    if (typeof category !== "string" || !category.trim())
      throw new Error("Metadata category must be a non-empty string");
    if (typeof key !== "string" || !key.trim())
      throw new Error("Metadata category key must be a non-empty string");
    this.innerSet(Symbol.for(category), key, decorator);
    this._categories.add(category);
  }

  /**
   * @description Reads all decorators registered under a category.
   * @summary Returns a defensive clone of the category's top-level metadata bucket (`Symbol.for(category)`) so callers cannot mutate stored registrations. Returns an empty object when the category bucket is absent, and also when `category` is not a non-empty string.
   * @param {string} category Category name whose bucket should be read.
   * @returns {Record<string, any>} Defensive clone of the category's decorator map, or `{}` when absent.
   */
  static decorators(category: string): Record<string, any>;
  /**
   * @description Reads a single decorator registered under a category and key.
   * @summary Resolves the key within the category's top-level metadata bucket (`Symbol.for(category)`) using the configured {@link Metadata.splitter} and returns a defensive clone of the stored value. Returns `undefined` when the category or key is absent, and when `category` is not a non-empty string.
   * @template T Expected decorator type.
   * @param {string} category Category name whose bucket should be read.
   * @param {string} key Key or splitter-delimited nested key path identifying the decorator within the category.
   * @returns {T|undefined} Defensive clone of the registered decorator, or `undefined` when absent.
   */
  static decorators<T = any>(category: string, key: string): T | undefined;
  /**
   * @description Reads registered decorators for a category, optionally narrowed to a single key.
   * @summary Dispatches to the whole-category or single-key read contract, returning defensive clones so callers cannot mutate the backing metadata store.
   * @template T Expected decorator type when a key is provided.
   * @param {string} category Category name whose bucket should be read.
   * @param {string} [key] Optional key or splitter-delimited nested key path identifying a single decorator.
   * @returns {T|Record<string, any>|undefined} Defensive clone of the whole category (`{}` when absent) or of the requested decorator (`undefined` when absent).
   */
  static decorators<T = any>(
    category: string,
    key?: string
  ): T | Record<string, any> | undefined {
    if (typeof category !== "string" || !category.trim())
      return key === undefined ? {} : undefined;
    if (key !== undefined && (typeof key !== "string" || !key.trim()))
      return undefined;
    const symbol = Symbol.for(category);
    if (key === undefined) {
      const value = this.innerGet(symbol);
      return value === undefined
        ? {}
        : (this.cloneMetadataValue(value) as T & Record<string, any>);
    }
    const value = this.innerGet(symbol, key);
    return value === undefined
      ? undefined
      : (this.cloneMetadataValue(value) as T);
  }

  /**
   * @description Lists registered decorator category names.
   * @summary Returns the category names recorded by {@link Metadata.registerDecorator} whose top-level metadata bucket (`Symbol.for(category)`) currently exists, preserving registration order. Categories whose bucket is absent are omitted.
   * @returns {string[]} Array of registered category names that have an existing metadata bucket.
   */
  static categories(): string[] {
    this.synchronizeCache();
    return [...this._categories].filter(
      (category) => this.innerGet(Symbol.for(category)) !== undefined
    );
  }

  /**
   * @description Joins path segments using the current splitter.
   * @summary Constructs a nested metadata key by concatenating string segments with the configured splitter for use with the metadata store.
   * @param {...string} strs Key segments to join into a full metadata path.
   * @return {string} Splitter-joined metadata key.
   */
  static key(...strs: string[]) {
    return strs.join(this.splitter);
  }

  /**
   * @description Provides a reflection host view of this class.
   * @summary Casts the facade to {@link ReflectionHost} for reflection helper delegation.
   * @returns {ReflectionHost} Host view exposing metadata reflection primitives.
   */
  private static reflectionHost(): ReflectionHost {
    return this as unknown as ReflectionHost;
  }

  /**
   * @description Provides a resolution host view of this class.
   * @summary Casts the facade to {@link ResolutionHost} for metadata resolution helper delegation.
   * @returns {ResolutionHost} Host view exposing resolution and cache primitives.
   */
  private static resolutionHost(): ResolutionHost {
    return this as unknown as ResolutionHost;
  }
}

Metadata.registerLibrary(PACKAGE_NAME, VERSION);

