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
 * @summary Holds the prototype-pollution-sensitive keys `__proto__`, `prototype`, and `constructor`. `getValueBySplitter` returns `undefined` when any segment matches this set, while `setValueBySplitter` treats the entire write as a no-op, so metadata paths can never traverse or overwrite prototype-related properties.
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
 * @description Checks whether a metadata path segment targets a prototype-related key.
 * @summary Returns `true` when `key` is one of `__proto__`, `prototype`, or `constructor` (members of {@link FORBIDDEN_KEY_SEGMENTS}), allowing splitter-based accessors to reject unsafe paths before traversal or mutation.
 * @param {string} key Path segment to validate.
 * @returns {boolean} `true` when the segment is forbidden, otherwise `false`.
 * @function isForbiddenKeySegment
 * @private
 * @memberOf module:decoration
 */
function isForbiddenKeySegment(key: string): boolean {
  return FORBIDDEN_KEY_SEGMENTS.has(key);
}

/**
 * @description Defines an own metadata property using an explicit data descriptor.
 * @summary Creates a writable, enumerable, and configurable own data property on `target` via `Object.defineProperty` instead of assignment. Defining the property avoids inherited setters and guarantees the value is stored as an own property of the target container.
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
 * @summary Splits the path and immediately rejects any path containing a forbidden key segment (`__proto__`, `prototype`, or `constructor`), returning `undefined` as a safe miss. Otherwise walks the object structure of own properties only and returns the value at the destination, returning `undefined` when any segment is missing, inherited, or nullish.
 *
 * Edge cases and security notes:
 * - Forbidden segments (`__proto__`, `prototype`, `constructor`) make the whole lookup a safe miss: the function returns `undefined` without traversing the object.
 * - Traversal uses `Object.prototype.hasOwnProperty.call` at every step, so inherited properties on the prototype chain are never returned.
 * - A nullish intermediate object also causes an immediate `undefined` return instead of throwing.
 * @param {Record<string, any>} obj Object to traverse for the lookup.
 * @param {string} path Splitter-delimited path to the desired value (e.g., "a.b.c").
 * @param {string} [splitter=ObjectKeySplitter] Delimiter used to separate the path segments.
 * @returns {any|undefined} Value resolved at the given path, or `undefined` when the path contains a forbidden segment or any key is missing, inherited, or nullish.
 * @function getValueBySplitter
 * @mermaid
 * sequenceDiagram
 *   autonumber
 *   participant C as Caller
 *   participant F as getValueBySplitter
 *   participant O as Object
 *   C->>+F: (obj, path, splitter)
 *   F->>F: split path into keys
 *   alt any segment is forbidden (__proto__, prototype, constructor)
 *     F-->>-C: return undefined
 *   else path allowed
 *     loop for each key
 *       F->>+O: own-property lookup current[key]
 *       alt missing, inherited, or nullish
 *         O-->>-F: undefined
 *         F-->>-C: return undefined
 *       else own value found
 *         O-->>-F: value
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
  const keys = path.split(splitter);
  if (keys.some(isForbiddenKeySegment)) return undefined;
  let current = obj;

  for (const key of keys) {
    if (
      current === null ||
      current === undefined ||
      !Object.prototype.hasOwnProperty.call(current, key)
    )
      return undefined;
    current = current[key];
  }

  return current;
}

/**
 * @description Sets a nested value on an object given a path.
 * @summary Splits the path into non-empty segments, drops empty segments, and rejects forbidden key segments (`__proto__`, `prototype`, `constructor`) as a no-op before any mutation. For allowed paths, traverses own properties or creates missing intermediates as null-prototype objects (`Object.create(null)`) and writes both intermediates and the final value with `Object.defineProperty` (writable, enumerable, configurable) instead of plain assignment.
 *
 * Edge cases and security notes:
 * - Forbidden segments (`__proto__`, `prototype`, `constructor`) abort the entire write silently: nothing is created or assigned.
 * - A path with no non-empty segments is also a no-op.
 * - Intermediate traversal checks `Object.prototype.hasOwnProperty.call`, so an inherited property is ignored and replaced with a fresh null-prototype container owned by the current object.
 * - Missing, nullish, or non-object intermediates are replaced with a null-prototype container (`Object.create(null)`) that has no `Object.prototype` to pollute.
 * - Both intermediate containers and the final property are defined with `Object.defineProperty` as writable, enumerable, and configurable own data properties, avoiding inherited setters.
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
 *       F->>+O: own-property lookup current[key]
 *       alt missing, inherited, nullish, or non-object
 *         O-->>-F: unusable
 *         F->>F: create Object.create(null) container
 *         F->>+O: defineProperty(current, key, container)
 *         O-->>-F: container defined
 *       else existing own object
 *         O-->>-F: existing object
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
  const keys = path.split(splitter).filter((k) => k.length > 0);
  if (keys.length === 0) return;
  if (keys.some(isForbiddenKeySegment)) return;

  let current: Record<any, any> = obj;

  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i];
    const next = current[key];
    if (
      !Object.prototype.hasOwnProperty.call(current, key) ||
      next === undefined ||
      next === null ||
      typeof next !== "object"
    ) {
      const container = Object.create(null);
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
 * @summary Handles both splitter-prefixed property paths (`properties.<name>`) and whole-object writes to the `properties` bucket, adding every observed property name to the index entry for the symbol.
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
  const propPrefix = `${DecorationKeys.PROPERTIES}${splitter}`;
  if (key.startsWith(propPrefix)) {
    const prop = key.slice(propPrefix.length);
    if (prop.length) {
      const set = index[symbol] || new Set<string>();
      set.add(prop);
      index[symbol] = set;
    }
    return;
  }
  if (key === DecorationKeys.PROPERTIES && isPlainObject(value)) {
    const set = index[symbol] || new Set<string>();
    Object.keys(value as Record<string, any>).forEach((prop) => {
      set.add(prop);
    });
    if (set.size) index[symbol] = set;
  }
}
