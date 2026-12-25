/**
 * @description Property keys rejected while cloning or merging metadata values.
 * @summary Holds the prototype-pollution-sensitive string keys `__proto__`, `prototype`, and `constructor`. `cloneMetadataValue` and `mergePlainObjects` skip these keys, preventing metadata writes from mutating object prototypes.
 * @private
 * @constant
 * @memberOf module:decoration
 */
const FORBIDDEN_METADATA_KEYS = new Set([
  "__proto__",
  "prototype",
  "constructor",
]);

/**
 * @description Checks whether a metadata property key is a forbidden prototype-sensitive key.
 * @summary Returns `true` only when `key` is a string present in {@link FORBIDDEN_METADATA_KEYS} (`__proto__`, `prototype`, or `constructor`). Symbol keys are never forbidden.
 * @param {PropertyKey} key Property key to validate.
 * @returns {boolean} `true` when the key is a forbidden string key, otherwise `false`.
 * @function isForbiddenMetadataKey
 * @private
 * @memberOf module:decoration
 */
function isForbiddenMetadataKey(key: PropertyKey): boolean {
  return typeof key === "string" && FORBIDDEN_METADATA_KEYS.has(key);
}

/**
 * @description Defines an own data property on a metadata clone or merge result.
 * @summary Uses `Object.defineProperty` to create a writable, enumerable, and configurable own data property instead of assignment. This avoids invoking inherited setters and guarantees the value is stored as an own property of `target`.
 * @param {Record<PropertyKey, any>} target Object on which to define the property.
 * @param {PropertyKey} key Property key to define.
 * @param {any} value Value to store in the property.
 * @returns {void}
 * @function defineMetadataDataProperty
 * @private
 * @memberOf module:decoration
 */
function defineMetadataDataProperty(
  target: Record<PropertyKey, any>,
  key: PropertyKey,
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
 * @description Produces a defensive copy of a metadata value when necessary.
 * @summary Arrays and plain objects are deep-cloned, while primitives, functions, and other non-plain objects retain their identity. When `cloneBuiltins` is enabled, `Date`, `Set`, and `Map` instances are also cloned; otherwise their identities are retained. Plain-object cloning reads own property descriptors, skips forbidden keys (`__proto__`, `prototype`, `constructor`) and accessor properties without invoking getters, and defines cloned data properties with `Object.defineProperty`; array and built-in clone behavior is unchanged.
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
      if (isForbiddenMetadataKey(key)) return;
      const descriptor = Object.getOwnPropertyDescriptor(
        value as Record<string | symbol, any>,
        key
      );
      if (
        !descriptor ||
        !Object.prototype.hasOwnProperty.call(descriptor, "value")
      )
        return;
      defineMetadataDataProperty(
        clone,
        key,
        cloneMetadataValue(descriptor.value, cloneBuiltins)
      );
    });
    return clone as unknown as T;
  }
  return value;
}

/**
 * @description Deeply merges two plain metadata objects.
 * @summary Recursively merges nested plain objects while shallow-cloning arrays; values from `source` override those from `target` when conflicts occur. The result is built with `Object.defineProperty` data properties: only enumerable own data descriptors from `target` and `source` are copied, forbidden keys (`__proto__`, `prototype`, `constructor`) and accessor properties are skipped, and recursive plain-object merges never invoke property setters.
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
  const result: Record<string, any> = {};

  for (const key of Reflect.ownKeys(target)) {
    if (isForbiddenMetadataKey(key)) continue;
    const descriptor = Object.getOwnPropertyDescriptor(target, key);
    if (
      !descriptor ||
      !descriptor.enumerable ||
      !Object.prototype.hasOwnProperty.call(descriptor, "value")
    )
      continue;
    defineMetadataDataProperty(result, key, descriptor.value);
  }

  for (const key of Object.keys(source)) {
    if (isForbiddenMetadataKey(key)) continue;
    const sourceDescriptor = Object.getOwnPropertyDescriptor(source, key);
    if (
      !sourceDescriptor ||
      !Object.prototype.hasOwnProperty.call(sourceDescriptor, "value")
    )
      continue;
    const sourceValue = sourceDescriptor.value;
    const targetDescriptor = Object.getOwnPropertyDescriptor(result, key);
    const targetValue =
      targetDescriptor &&
      Object.prototype.hasOwnProperty.call(targetDescriptor, "value")
        ? targetDescriptor.value
        : undefined;

    if (isPlainObject(sourceValue)) {
      defineMetadataDataProperty(
        result,
        key,
        isPlainObject(targetValue)
          ? mergePlainObjects(
              targetValue as Record<string, any>,
              sourceValue as Record<string, any>
            )
          : mergePlainObjects({}, sourceValue as Record<string, any>)
      );
      continue;
    }

    if (Array.isArray(sourceValue)) {
      defineMetadataDataProperty(result, key, [...sourceValue]);
      continue;
    }

    defineMetadataDataProperty(result, key, sourceValue);
  }

  return result;
}

/**
 * @description Merges metadata values collected across the inheritance chain.
 * @summary Performs a hardened deep merge for plain objects (skipping forbidden keys and accessor properties) while letting non-object values override earlier ones to preserve child metadata precedence. The first value is cloned through the public metadata read contract and later values override it in order.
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
 * @summary Arrays are shallow-cloned, plain objects are deep-cloned via the hardened `mergePlainObjects` path (skipping forbidden keys and accessor properties), and all other values retain their identity.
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
