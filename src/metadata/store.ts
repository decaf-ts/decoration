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
 * @description Retrieves a nested value from an object given a path.
 * @summary Walks an object structure using a splitter-delimited path and returns the value at that location or `undefined` if any key is missing.
 * @param {Record<string, any>} obj Object to traverse for the lookup.
 * @param {string} path Splitter-delimited path to the desired value (e.g., "a.b.c").
 * @param {string} [splitter=ObjectKeySplitter] Delimiter used to separate the path segments.
 * @returns {any|undefined} Value resolved at the given path or `undefined` when not found.
 * @function getValueBySplitter
 * @mermaid
 * sequenceDiagram
 *   autonumber
 *   participant C as Caller
 *   participant F as getValueBySplitter
 *   participant O as Object
 *   C->>+F: (obj, path, splitter)
 *   F->>F: split path into keys
 *   loop for each key
 *     F->>+O: access current[key]
 *     alt missing or nullish
 *       O-->>-F: undefined
 *       F-->>-C: return undefined
 *     else value found
 *       O-->>-F: value
 *     end
 *   end
 *   F-->>-C: return final value
 * @memberOf module:decoration
 */
export function getValueBySplitter(
  obj: Record<string, any>,
  path: string,
  splitter: string = ObjectKeySplitter
): any {
  const keys = path.split(splitter);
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
 * @summary Traverses or creates intermediate objects following a splitter-delimited path and assigns the provided value at the destination key.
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
 *   F->>F: split path into keys
 *   loop for each intermediate key
 *     F->>+O: inspect current[key]
 *     alt missing or non-object
 *       O-->>-F: undefined
 *       F->>+O: create intermediate object
 *       O-->>-F: new object
 *     else existing object
 *       O-->>-F: existing object
 *     end
 *     F->>F: descend into current[key]
 *   end
 *   F->>+O: assign current[lastKey] = value
 *   O-->>-F: void
 *   F-->>-C: void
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

  let current: Record<any, any> = obj;

  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i];
    if (
      current[key] === undefined ||
      current[key] === null ||
      typeof current[key] !== "object"
    ) {
      current[key] = {};
    }
    current = current[key];
  }

  const lastKey = keys[keys.length - 1];
  current[lastKey] = value;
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
