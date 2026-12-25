import { DecorationKeys, ObjectKeySplitter } from "../constants";
import { isPlainObject } from "./value";

/**
 * @description Symbol-keyed map of in-memory metadata buckets.
 * @summary Associates each interned constructor symbol with its mutable metadata record, supporting both splitter-delimited string paths and direct symbol keys.
 * @typedef {Record<symbol, any>} MetadataStore
 * @memberOf module:decoration
 */
export type MetadataStore = Record<symbol, any>;

/**
 * @description Path segments rejected by splitter-based metadata reads and writes.
 * @summary Holds the prototype-pollution-sensitive keys `__proto__`, `prototype`, and `constructor`. `getValueBySplitter` returns `undefined` when any segment matches this set, `setValueBySplitter` treats the entire write as a no-op, and `recordPropertyKeys` refuses to record the path. Path segments and existing own intermediates are never traversed into or written on prototype objects; a caller that directly passes a prototype object as the root target is outside that guarantee.
 * @private
 * @constant
 * @memberOf module:decoration
 */
const FORBIDDEN_KEY_SEGMENTS = new Set([
  "__proto__",
  "prototype",
  "constructor",
]);

/**
 * @description Tracks null-prototype containers created by metadata writes.
 * @summary WeakSet identity registry populated by {@link createMetadataContainer}. `setValueBySplitter` reuses an own intermediate only when it belongs to this set, ensuring caller-created plain objects, prototype objects, class instances, and accessor values are replaced with fresh metadata containers instead of being mutated or traversed.
 * @private
 * @constant
 * @memberOf module:decoration
 */
const METADATA_CONTAINERS = new WeakSet<object>();

/**
 * @description Splits a splitter-delimited metadata path into normalized segments.
 * @summary Splits the path using the configured splitter and drops empty segments so leading, trailing, repeated, or separator-only paths behave consistently across metadata readers and writers.
 * @param {string} path Splitter-delimited path to normalize.
 * @param {string} splitter Delimiter used to separate path segments.
 * @returns {string[]} Non-empty path segments in order; empty when the path has no non-empty segments.
 * @function splitMetadataPath
 * @private
 * @memberOf module:decoration
 */
function splitMetadataPath(path: string, splitter: string): string[] {
  return path.split(splitter).filter((segment) => segment.length > 0);
}

/**
 * @description Creates a null-prototype metadata container, optionally seeded from a plain object.
 * @summary Allocates a null-prototype object and registers it in {@link METADATA_CONTAINERS} so later writes can safely reuse it as an own intermediate. When `source` is a plain object, its enumerable own data properties are shallow-copied onto the new container using own property descriptors: forbidden keys are skipped and accessors are never invoked. Non-plain values produce an empty container.
 * @param {unknown} [source] Optional plain object whose enumerable own data properties seed the container.
 * @returns {Record<string, any>} New metadata container with a null prototype.
 * @function createMetadataContainer
 * @private
 * @memberOf module:decoration
 */
function createMetadataContainer(source?: unknown): Record<string, any> {
  const container = Object.create(null);
  METADATA_CONTAINERS.add(container);
  if (!isPlainObject(source)) return container;
  Object.keys(source as Record<string, any>).forEach((key) => {
    if (isForbiddenKeySegment(key)) return;
    const descriptor = Object.getOwnPropertyDescriptor(source, key);
    if (
      !descriptor ||
      !Object.prototype.hasOwnProperty.call(descriptor, "value")
    )
      return;
    defineMetadataProperty(container, key, descriptor.value);
  });
  return container;
}

/**
 * @description Checks whether a metadata path segment targets a prototype-related key.
 * @summary Returns `true` when `key` is one of `__proto__`, `prototype`, or `constructor` (members of {@link FORBIDDEN_KEY_SEGMENTS}), allowing splitter-based accessors and metadata writers to reject unsafe paths before traversal or mutation and container copying to skip forbidden property names. Exported as an internal helper for sibling modules (such as the raw property-list fallback in `reflection.ts`); it is not part of the public API.
 * @param {string} key Path segment to validate.
 * @returns {boolean} `true` when the segment is forbidden, otherwise `false`.
 * @function isForbiddenKeySegment
 * @private
 * @memberOf module:decoration
 */
export function isForbiddenKeySegment(key: string): boolean {
  return FORBIDDEN_KEY_SEGMENTS.has(key);
}

/**
 * @description Defines an own metadata property using an explicit data descriptor.
 * @summary Creates a writable, enumerable, and configurable own data property on `target` via `Object.defineProperty` instead of assignment. Used for both intermediate metadata containers and final metadata values, it avoids inherited setters and guarantees the value is stored as an own property of the target container.
 * @param {Record<string, any>} target Object on which to define the metadata property.
 * @param {string} key Property name to define on `target`.
 * @param {any} value Value to store in the defined property.
 * @returns {void}
 * @function defineMetadataProperty
 * @private
 * @memberOf module:decoration
 */
function defineMetadataProperty(
  target: Record<string, any>,
  key: string,
  value: any
): void {
  Object.defineProperty(target, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

/**
 * @description Retrieves a nested value from an object given a path.
 * @summary Splits the path with the configured splitter and drops empty segments, then rejects any path containing a forbidden key segment (`__proto__`, `prototype`, or `constructor`), returning `undefined` as a safe miss. A normalized path with no non-empty segments (such as an empty string or a separator-only string) also returns `undefined`. Otherwise walks the object using own property descriptors only and returns the data-property value at the destination, returning `undefined` when any segment is missing, inherited, an accessor, or nullish.
 *
 * Edge cases and security notes:
 * - Empty path segments are dropped before validation and traversal, matching `setValueBySplitter`. If no non-empty segments remain, the lookup returns `undefined`.
 * - Forbidden segments (`__proto__`, `prototype`, `constructor`) make the whole lookup a safe miss: the function returns `undefined` without traversing the object.
 * - Traversal calls `Object.getOwnPropertyDescriptor` at every step and accepts only descriptors with an own `value` data property. Inherited properties on the prototype chain are never returned.
 * - Own accessor properties (getters/setters) are not data descriptors, so getters are never invoked and such a segment yields `undefined`.
 * - A nullish intermediate object also causes an immediate `undefined` return instead of throwing.
 * @param {Record<string, any>} obj Object to traverse for the lookup.
 * @param {string} path Splitter-delimited path to the desired value (e.g., "a.b.c").
 * @param {string} [splitter=ObjectKeySplitter] Delimiter used to separate the path segments.
 * @returns {any|undefined} Value resolved at the given path, or `undefined` when the normalized path is empty, contains a forbidden segment, or any segment is missing, inherited, an accessor, or nullish.
 * @function getValueBySplitter
 * @mermaid
 * sequenceDiagram
 *   autonumber
 *   participant C as Caller
 *   participant F as getValueBySplitter
 *   participant O as Object
 *   C->>+F: (obj, path, splitter)
 *   F->>F: split path into keys, drop empty segments
 *   alt no keys or any segment is forbidden (__proto__, prototype, constructor)
 *     F-->>-C: return undefined
 *   else path allowed
 *     loop for each key
 *       alt current is nullish
 *         F-->>-C: return undefined
 *       else current defined
 *         F->>+O: getOwnPropertyDescriptor(current, key)
 *         O-->>-F: descriptor or undefined (getter never invoked)
 *         alt no descriptor, inherited only, or accessor (no own value)
 *           F-->>-C: return undefined
 *         else own data descriptor found
 *           F->>F: current = descriptor.value
 *         end
 *       end
 *     end
 *     F-->>-C: return final value
 *   end
 * @memberOf module:decoration
 */
export function getValueBySplitter(
  obj: Record<string, any>,
  path: string,
  splitter: string = ObjectKeySplitter
): any {
  const keys = splitMetadataPath(path, splitter);
  if (keys.length === 0 || keys.some(isForbiddenKeySegment)) return undefined;
  let current = obj;

  for (const key of keys) {
    if (current === null || current === undefined) return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(current, key);
    if (
      !descriptor ||
      !Object.prototype.hasOwnProperty.call(descriptor, "value")
    )
      return undefined;
    current = descriptor.value;
  }

  return current;
}

/**
 * @description Sets a nested value on an object given a path.
 * @summary Splits the path into non-empty segments, drops empty segments, and rejects forbidden key segments (`__proto__`, `prototype`, `constructor`) as a no-op before any mutation. For allowed paths, inspects each intermediate through its own property descriptor instead of reading properties directly, reusing an own intermediate only when it is a data property whose value is a metadata-created null-prototype container. Any other own intermediate is replaced by a fresh metadata-created null-prototype container; when the prior value is a plain object, its enumerable own data properties are safely shallow-copied into the replacement while skipping forbidden keys and never invoking accessors. Both intermediate containers and the final value are written with `Object.defineProperty` (writable, enumerable, configurable) instead of plain assignment.
 *
 * Edge cases and security notes:
 * - Forbidden segments (`__proto__`, `prototype`, `constructor`) abort the entire write silently: nothing is created or assigned.
 * - A path with no non-empty segments is also a no-op.
 * - Intermediate traversal uses `Object.getOwnPropertyDescriptor` and only accepts own data descriptors, so inherited properties and inherited or own accessor getters are never read or invoked.
 * - An own intermediate is reused only when it is a metadata-created null-prototype container registered in {@link METADATA_CONTAINERS}. Any other own intermediate (including prototype objects, class instances, accessors, or caller-created plain objects) is replaced with a fresh metadata-created null-prototype container.
 * - Missing, nullish, or non-object intermediates are replaced with a fresh metadata-created null-prototype container (`Object.create(null)`) that has no `Object.prototype` to pollute.
 * - Replacement containers shallow-copy only the enumerable own data properties of a prior plain object, skipping forbidden property names and never invoking accessors.
 * - Both intermediate containers and the final property are defined with `Object.defineProperty` as writable, enumerable, and configurable own data properties, avoiding inherited setters.
 * - Path segments and existing own intermediates are never written into prototype objects; a caller that directly passes a prototype object as the root target is outside that guarantee.
 * @param {Record<string, any>} obj Object to mutate while drilling into nested keys.
 * @param {string} path Splitter-delimited destination path (e.g., "a.b.c").
 * @param {any} value Value to set at the destination node.
 * @param {string} [splitter=ObjectKeySplitter] Delimiter used to separate the path segments.
 * @returns {void}
 * @function setValueBySplitter
 * @mermaid
 * sequenceDiagram
 *   autonumber
 *   participant C as Caller
 *   participant F as setValueBySplitter
 *   participant O as Object
 *   C->>+F: (obj, path, value, splitter)
 *   F->>F: split path into keys, drop empty segments
 *   alt no keys or any segment is forbidden
 *     F-->>-C: no-op (return)
 *   else path allowed
 *     loop for each intermediate key
 *       F->>+O: own property descriptor lookup current[key]
 *       O-->>-F: descriptor or undefined (no getter invoked)
 *       alt own data value is a metadata-created null-prototype container
 *         F->>F: reuse existing container
 *       else missing, nullish, non-object, or foreign object
 *         F->>F: create fresh metadata container (shallow-copy plain-object own data properties, skipping forbidden keys and accessors)
 *         F->>+O: defineProperty(current, key, container)
 *         O-->>-F: container defined
 *       end
 *       F->>F: descend into container
 *     end
 *     F->>+O: defineProperty(current, lastKey, value)
 *     O-->>-F: void
 *     F-->>-C: void
 *   end
 * @memberOf module:decoration
 */
export function setValueBySplitter(
  obj: Record<string, any>,
  path: string,
  value: any,
  splitter = ObjectKeySplitter
): void {
  const keys = splitMetadataPath(path, splitter);
  if (keys.length === 0) return;
  if (keys.some(isForbiddenKeySegment)) return;

  let current: Record<any, any> = obj;

  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i];
    const descriptor = Object.getOwnPropertyDescriptor(current, key);
    const next =
      descriptor &&
      Object.prototype.hasOwnProperty.call(descriptor, "value")
        ? descriptor.value
        : undefined;
    if (
      !descriptor ||
      next === undefined ||
      next === null ||
      typeof next !== "object" ||
      !METADATA_CONTAINERS.has(next)
    ) {
      const container = createMetadataContainer(next);
      defineMetadataProperty(current, key, container);
      current = container;
    } else {
      current = next;
    }
  }

  const lastKey = keys[keys.length - 1];
  defineMetadataProperty(current, lastKey, value);
}

/**
 * @description Reads metadata stored under a symbol key.
 * @summary Internal helper that resolves and optionally drills into the in-memory metadata map for the provided symbol and key path. Returns the entire bucket when no key is provided, uses path lookup for string keys, and direct lookup for symbol keys.
 * @param {MetadataStore} store Backing metadata map.
 * @param {symbol} symbol Symbol representing the metadata bucket.
 * @param {string|symbol} [key] Optional nested key referencing a specific metadata entry.
 * @param {string} [splitter=ObjectKeySplitter] Delimiter used for nested string keys.
 * @returns {any} Stored metadata object or value for the provided key, or `undefined` when absent.
 * @function innerGet
 * @memberOf module:decoration
 */
export function innerGet(
  store: MetadataStore,
  symbol: symbol,
  key?: string | symbol,
  splitter: string = ObjectKeySplitter
): any {
  if (!store[symbol]) return undefined;
  if (!key) return store[symbol];
  if (typeof key === "string")
    return getValueBySplitter(store[symbol], key, splitter);
  return store[symbol][key];
}

/**
 * @description Writes metadata under a symbol key.
 * @summary Internal helper that ensures the metadata bucket exists for the provided symbol and persists the given value, drilling into nested structures when the key is a string path and using a direct lookup when the key is a symbol.
 * @param {MetadataStore} store Backing metadata map.
 * @param {symbol} symbol Symbol representing the metadata bucket.
 * @param {string|symbol} key Nested key path or direct symbol under which to store the metadata value.
 * @param {any} value Value persisted in the metadata store.
 * @param {string} [splitter=ObjectKeySplitter] Delimiter used for nested string keys.
 * @returns {void}
 * @function innerSet
 * @memberOf module:decoration
 */
export function innerSet(
  store: MetadataStore,
  symbol: symbol,
  key: string | symbol,
  value: any,
  splitter: string = ObjectKeySplitter
): void {
  if (!store[symbol]) store[symbol] = {} as any;
  if (typeof key === "string")
    return setValueBySplitter(store[symbol], key, value, splitter);
  store[symbol][key] = value;
}

/**
 * @description Records property keys in the property index when a metadata write targets the properties bucket.
 * @summary Parses the key with the same empty-segment-dropping normalization used by metadata readers and writers. Returns without recording when the path has no segments or contains any forbidden segment, matching the whole-write rejection performed by `setValueBySplitter`, and records only paths rooted at `properties`. For a whole-object write to `properties` whose value is any non-null object or function (not only plain objects), it records every own enumerable key except forbidden property names (`__proto__`, `prototype`, `constructor`) and installs the filtered `_propertiesIndex[symbol]` entry even when the filtered set is empty. For a nested `properties.*` path, it records the normalized remainder after `properties`, rejoined with the configured splitter.
 * @param {Record<symbol, Set<string>>} index Property index to update.
 * @param {symbol} symbol Symbol bucket of the target constructor.
 * @param {string|symbol} key Metadata key being written.
 * @param {any} value Value being written.
 * @param {string} splitter Delimiter used for nested string keys.
 * @returns {void}
 * @function recordPropertyKeys
 * @memberOf module:decoration
 */
export function recordPropertyKeys(
  index: Record<symbol, Set<string>>,
  symbol: symbol,
  key: string | symbol,
  value: any,
  splitter: string
): void {
  if (typeof key !== "string") return;
  const segments = splitMetadataPath(key, splitter);
  if (segments.length === 0 || segments.some(isForbiddenKeySegment)) return;
  if (segments[0] !== DecorationKeys.PROPERTIES) return;
  const set = index[symbol] || new Set<string>();
  if (segments.length === 1) {
    if (
      value !== null &&
      (typeof value === "object" || typeof value === "function")
    ) {
      Object.keys(value as Record<string, any>).forEach((prop) => {
        if (!isForbiddenKeySegment(prop)) set.add(prop);
      });
      index[symbol] = set;
    }
    return;
  }
  const prop = segments.slice(1).join(splitter);
  if (prop.length) {
    set.add(prop);
    index[symbol] = set;
  }
}
