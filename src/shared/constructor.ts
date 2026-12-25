import { DecorationKeys } from "../constants";

const RESERVED_STATIC_KEYS = new Set<PropertyKey>([
  "length",
  "name",
  "prototype",
  "arguments",
  "caller",
  "constructor",
  DecorationKeys.CONSTRUCTOR,
  DecorationKeys.REFLECT,
]);

/**
 * @description Copies a source constructor's static members onto a wrapper constructor so decorated classes keep their static API.
 * @summary Walks the source constructor's constructor-prototype chain and copies each own static member descriptor onto `target` as an own property, without linking the target's prototype chain to the source. Symbol keys, accessors, and non-enumerable or non-writable descriptors are preserved because each member is defined with its original property descriptor. Reserved function keys (`length`, `name`, `prototype`, `arguments`, `caller`, `constructor`) and metadata-owned keys (`__original`, `__decaf`) are skipped, as are keys the target already owns. Most-derived members take precedence: the first descriptor seen for a key along the chain wins and base duplicates are ignored. Returns the same target constructor.
 *
 * Edge cases and audit notes:
 * - `__original` and `__decaf` are skipped because they are metadata-owned, non-configurable properties that each wrapper must define on itself; copying the source descriptor would make the second metadata write throw.
 * - `constructor` is reserved alongside the other function-property keys so a source's own static `constructor` member is never copied onto the wrapper and cannot shadow the wrapper constructor's identity.
 * - Statics-copying behavior is unchanged by the reserved `constructor` entry: every other own static member is still copied by descriptor, and copied statics are re-defined with the source descriptor rather than reassigned.
 * - The target's prototype chain is never re-linked to the source (no prototype-chain re-linking is performed); the target's prototype is left untouched (it still inherits from `Function.prototype`), so statics are available only as copied own properties and inherited statics are never reached through the constructor prototype chain.
 * - Private static fields: copied static methods keep the same function object, but `this` at call time is the wrapper constructor, which lacks the original class's private brand, so `this.#privateStatic` throws. Reference the declaring class explicitly when a static method touches private statics.
 * - `this === Original` assumptions: after wrapping, `this` inside static methods is the wrapper constructor, not the original class. Static reads and writes act on the wrapper's copied own statics and are visible through the exported decorated class. `@model` already behaved this way; this helper makes own static state consistent for every decorated class.
 * @template T The type of the target wrapper constructor.
 * @template S The type of the source constructor whose statics are inherited.
 * @param {T} target The wrapper constructor that receives the copied static members.
 * @param {S} source The original class constructor whose own static members are inherited.
 * @returns {T} The same `target` constructor, after the source's static members have been copied onto it.
 * @function inheritConstructorStatics
 * @example
 * class Counter {
 *   static count = 0;
 *   static next() {
 *     return ++Counter.count;
 *   }
 * }
 * const Wrapped: any = function () {
 *   return new Counter();
 * };
 * Wrapped.prototype = Counter.prototype;
 * inheritConstructorStatics(Wrapped, Counter);
 * Wrapped.next(); // 1
 * @category Utilities
 * @memberOf module:decoration
 */
export function inheritConstructorStatics<T extends object, S extends object>(
  target: T,
  source: S
): T {
  const seenKeys = new Set<PropertyKey>();
  const seenSources = new Set<object>();
  let current: any = source;

  while (
    current &&
    current !== Object &&
    current !== Object.prototype &&
    current !== Function &&
    current !== Function.prototype &&
    !seenSources.has(current)
  ) {
    seenSources.add(current);

    for (const key of Reflect.ownKeys(current)) {
      if (RESERVED_STATIC_KEYS.has(key)) continue;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      if (Object.prototype.hasOwnProperty.call(target, key)) continue;
      const descriptor = Object.getOwnPropertyDescriptor(current, key);
      if (!descriptor) continue;
      Object.defineProperty(target, key, descriptor);
    }

    if (typeof current !== "function") break;
    const parent = Object.getPrototypeOf(current);
    if (
      !parent ||
      parent === Function.prototype ||
      parent === Object.prototype
    )
      break;
    current = parent;
  }

  return target;
}
