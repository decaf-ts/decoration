/**
 * @description Produces a defensive copy of a metadata value when necessary.
 * @summary Arrays and plain objects are deep-cloned, while primitives, functions, and other non-plain objects retain their identity. When `cloneBuiltins` is enabled, `Date`, `Set`, and `Map` instances are also cloned; otherwise their identities are retained.
 * @template T The type of the metadata value being cloned.
 * @param {T} value Metadata value to clone.
 * @param {boolean} [cloneBuiltins=false] Whether to clone built-in collection instances.
 * @returns {T} Cloned metadata value preventing mutation of the backing store.
 * @function cloneMetadataValue
 * @memberOf module:decoration
 */
export function cloneMetadataValue<T>(value: T, cloneBuiltins = false): T {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return value.map((item) =>
      cloneMetadataValue(item, cloneBuiltins)
    ) as unknown as T;
  }
  if (cloneBuiltins) {
    if (value instanceof Date) {
      return new Date(value.getTime()) as unknown as T;
    }
    if (value instanceof Set) {
      return new Set(
        Array.from(value).map((item) =>
          cloneMetadataValue(item, cloneBuiltins)
        )
      ) as unknown as T;
    }
    if (value instanceof Map) {
      return new Map(
        Array.from(value.entries()).map(([k, v]) => [
          k,
          cloneMetadataValue(v, cloneBuiltins),
        ])
      ) as unknown as T;
    }
  }
  if (isPlainObject(value)) {
    const clone: Record<string | symbol, any> = {};
    Reflect.ownKeys(value as Record<string | symbol, any>).forEach((key) => {
      clone[key as any] = cloneMetadataValue(
        (value as Record<string | symbol, any>)[key as any],
        cloneBuiltins
      );
    });
    return clone as unknown as T;
  }
  return value;
}

/**
 * @description Deeply merges two plain metadata objects.
 * @summary Recursively merges nested plain objects while shallow-cloning arrays; values from `source` override those from `target` when conflicts occur.
 * @param {Record<string, any>} target Base object to merge into.
 * @param {Record<string, any>} source Object providing overriding metadata.
 * @returns {Record<string, any>} Newly merged metadata object.
 * @function mergePlainObjects
 * @memberOf module:decoration
 */
export function mergePlainObjects(
  target: Record<string, any>,
  source: Record<string, any>
): Record<string, any> {
  const result: Record<string, any> = { ...target };

  for (const key of Object.keys(source)) {
    const sourceValue = source[key];
    const targetValue = result[key];

    if (isPlainObject(sourceValue)) {
      result[key] = isPlainObject(targetValue)
        ? mergePlainObjects(
            targetValue as Record<string, any>,
            sourceValue as Record<string, any>
          )
        : mergePlainObjects({}, sourceValue as Record<string, any>);
      continue;
    }

    if (Array.isArray(sourceValue)) {
      result[key] = [...sourceValue];
      continue;
    }

    result[key] = sourceValue;
  }

  return result;
}

/**
 * @description Merges metadata values collected across the inheritance chain.
 * @summary Performs a deep merge for plain objects while letting non-object values override earlier ones to preserve child metadata precedence. The first value is cloned through the public metadata read contract and later values override it in order.
 * @param {any[]} values Metadata values gathered from base to child.
 * @returns {any} Aggregated metadata value respecting inheritance precedence.
 * @function mergeMetadataChain
 * @memberOf module:decoration
 */
export function mergeMetadataChain(values: any[]) {
  let acc: any = undefined;

  for (const value of values) {
    if (acc === undefined) {
      acc = clonePublicMetadataValue(value);
      continue;
    }

    if (isPlainObject(acc) && isPlainObject(value)) {
      acc = mergePlainObjects(
        acc as Record<string, any>,
        value as Record<string, any>
      );
      continue;
    }

    acc = clonePublicMetadataValue(value);
  }

  return acc;
}

/**
 * @description Produces a defensive copy using the public metadata read contract.
 * @summary Arrays are shallow-cloned, plain objects are deep-cloned, and all other values retain their identity.
 * @template T The type of the metadata value being cloned.
 * @param {T} value Metadata value to clone.
 * @returns {T} Cloned metadata value preserving non-plain identities.
 * @function clonePublicMetadataValue
 * @memberOf module:decoration
 */
export function clonePublicMetadataValue<T>(value: T): T {
  if (Array.isArray(value)) return [...value] as unknown as T;
  if (isPlainObject(value))
    return mergePlainObjects(
      {},
      value as Record<string, any>
    ) as unknown as T;
  return value;
}

/**
 * @description Checks if a value is a plain object suitable for deep merging.
 * @summary Ensures arrays, null, and class instances are excluded while accepting objects created via literal or null-prototype syntax.
 * @param {any} value Value to inspect.
 * @returns {boolean} True when the value is a plain object.
 * @function isPlainObject
 * @memberOf module:decoration
 */
export function isPlainObject(value: any): value is Record<string, any> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
