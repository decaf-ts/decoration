// decoration is the lowest-level framework package and cannot depend on the
// @decaf-ts/logging / @decaf-ts/db-decorators error hierarchy without creating
// a cycle (db-decorators depends on decoration, and logging only exports an
// abstract BaseError). These errors mirror the BaseError shape (name, code,
// normalized message) without adding a runtime dependency.
/**
 * @description Base error raised by the extension registry.
 * @summary Reports invalid extension definitions, invalid pack shapes, reserved key or target names, unresolved or invalid targets, and disposal-time misuse. Because decoration is the lowest-level package it cannot depend on the logging or db-decorators error hierarchy without creating a cycle, so this class mirrors the BaseError contract: a derived `name`, a numeric `code`, and a message prefixed with `[ClassName][code]`.
 * @param {string} msg Human-readable explanation of the failure.
 * @param {number} [code=500] Numeric error code mirroring the BaseError convention.
 * @class ExtensionError
 * @extends Error
 * @example
 * ```typescript
 * import { ExtensionError } from "@decaf-ts/decoration";
 *
 * const error = new ExtensionError("Invalid extension", 400);
 * console.log(error.code); // 400
 * console.log(error.name); // "ExtensionError"
 * ```
 */
export class ExtensionError extends Error {
  /**
   * @description Numeric error code following the BaseError convention.
   * @summary Defaults to `500` for generic failures and is set to `400` for validation failures or `409` for conflicts by subclasses and callers.
   * @type {number}
   */
  readonly code: number;

  constructor(msg: string, code = 500) {
    super(`[${new.target.name}][${code}] ${msg}`);
    this.name = new.target.name;
    this.code = code;
  }
}

/**
 * @description Conflict error raised when an extension definition or pack clashes with an existing one.
 * @summary Specializes {@link ExtensionError} with the HTTP-style conflict code `409`. It is thrown when a static or prototype key is already defined by a different owner or function and the conflict policy is `reject`, when an existing own or inherited property on the target holder conflicts (detected by walking the prototype chain with own-property descriptors, without invoking inherited accessors or getters) and the policy is `reject`, when duplicate slots appear in a pack (validated before same-registration matching), when an active definition owned by another pack occupies a slot without an `override` policy, or when a differently defined pack is registered under an existing active name without an `override` policy.
 * @param {string} msg Human-readable explanation of the conflicting extension, pack, or property.
 * @class ExtensionConflictError
 * @extends ExtensionError
 * @example
 * ```typescript
 * import { ExtensionConflictError } from "@decaf-ts/decoration";
 *
 * const conflict = new ExtensionConflictError("Duplicate key");
 * console.log(conflict.code); // 409
 * console.log(conflict.name); // "ExtensionConflictError"
 * ```
 */
export class ExtensionConflictError extends ExtensionError {
  constructor(msg: string) {
    super(msg, 409);
  }
}

/**
 * @description Names of the decoration surfaces that extension packs may target.
 * @summary Phase 1 of P0-3: classes such as `Model`, `Metadata`, `Injectables`, `Adapter`, and `Context` remain the extension and type surface while downstream module augmentations stay preserved. Each name can be bound to a runtime object or constructor through {@link registerExtensionTarget} and later resolved when a pack is installed.
 * @typedef ExtensionTarget
 * @memberOf module:decoration
 */
export type ExtensionTarget =
  | "Model"
  | "Metadata"
  | "Injectables"
  | "Adapter"
  | "Context";

/**
 * @description Kind of member an extension defines on a target.
 * @summary `"static"` installs a function directly on the target object or constructor, while `"prototype"` installs it on the target's `prototype` object so instances inherit it.
 * @typedef ExtensionKind
 * @memberOf module:decoration
 */
export type ExtensionKind = "static" | "prototype";

/**
 * @description Policy applied when an extension definition collides with an existing key.
 * @summary `"reject"` is the default and throws {@link ExtensionConflictError} on a collision; `"override"` installs the new definition while preserving the previous one so disposal can restore it.
 * @typedef ExtensionConflictPolicy
 * @memberOf module:decoration
 */
export type ExtensionConflictPolicy = "reject" | "override";

/**
 * @description Callable signature accepted as an extension implementation.
 * @summary Represents any function installed as a static or prototype member; arguments are forwarded to the implementation unchanged and its return value is returned to the caller.
 * @typedef {function(...any): any} ExtensionFunction
 * @memberOf module:decoration
 */
export type ExtensionFunction = (...args: any[]) => any;

/**
 * @description Metadata describing a reusable bundle of extension definitions.
 * @summary Phase 1 of P0-3: packs are declarative records registered as metadata only; registration never mutates classes at import time. An explicit call to {@link ExtensionRegistration.install} applies the definitions via {@link defineExtension}, which caches them and enforces conflicts. Existing overrides and sideEffects remain in place until Phase 2 (SAA-5410), and classes remain the extension and type surface while downstream module augmentations are preserved.
 * @interface ExtensionPack
 * @memberOf module:decoration
 */
export interface ExtensionPack {
  /**
   * @description Unique, non-empty identifier for the pack.
   * @summary Used as the registration key, as the default `owner` recorded on installed definitions, and to detect duplicate or conflicting registrations. Matching packs with identical definitions resolve to the same registration.
   * @type {string}
   */
  readonly name: string;
  /**
   * @description Optional static extension definitions grouped by target surface.
   * @summary Maps each {@link ExtensionTarget} name to a record of function names and implementations installed directly on the resolved target object or constructor. Every target name must be non-empty and not reserved (reserved names include `__proto__`, `constructor`, `prototype`, `Object.prototype` member names such as `toString`, `valueOf`, and `hasOwnProperty`, and function-intrinsic/thenable keys `name`, `length`, `arguments`, `caller`, `callee`, `apply`, `bind`, `call`, and `then`), every key must be non-empty and not reserved, and every value must be a function. Reserved names are rejected with {@link ExtensionError} (code `400`) regardless of `onConflict`.
   * @type {Partial<Record<ExtensionTarget, Record<string, ExtensionFunction>>>}
   */
  readonly statics?: Partial<
    Record<ExtensionTarget, Record<string, ExtensionFunction>>
  >;
  /**
   * @description Optional prototype extension definitions grouped by target surface.
   * @summary Maps each {@link ExtensionTarget} name to a record of function names and implementations installed on the resolved target's `prototype` object so instances inherit them. Every target name must be non-empty and not reserved (reserved names include `__proto__`, `constructor`, `prototype`, `Object.prototype` member names such as `toString`, `valueOf`, and `hasOwnProperty`, and function-intrinsic/thenable keys `name`, `length`, `arguments`, `caller`, `callee`, `apply`, `bind`, `call`, and `then`), every key must be non-empty and not reserved, and every value must be a function. Reserved names are rejected with {@link ExtensionError} (code `400`) regardless of `onConflict`.
   * @type {Partial<Record<ExtensionTarget, Record<string, ExtensionFunction>>>}
   */
  readonly prototype?: Partial<
    Record<ExtensionTarget, Record<string, ExtensionFunction>>
  >;
  /**
   * @description Conflict policy applied when the pack is registered or installed.
   * @summary Defaults to `"reject"`. With `"override"`, a conflicting registration disposes the previous pack and installation replaces existing definitions while retaining restore information for disposal.
   * @type {ExtensionConflictPolicy}
   */
  readonly onConflict?: ExtensionConflictPolicy;
}

/**
 * @description Mapping from extension target names to runtime objects or constructors.
 * @summary Used by {@link ExtensionRegistration.install} to resolve where statics and prototype members are applied. Supplied mappings override targets already bound through {@link registerExtensionTarget}, and entries with `undefined` values do not override a registered target.
 * @typedef ExtensionTargets
 * @memberOf module:decoration
 */
export type ExtensionTargets = Partial<Record<ExtensionTarget, object>>;

/**
 * @description Descriptor identifying one extension member installed by a pack.
 * @summary Returned in {@link ExtensionInstallation.keys} so callers can inspect which target surface, kind, and key were installed without reading the target objects.
 * @interface ExtensionKeyDescriptor
 * @memberOf module:decoration
 */
export interface ExtensionKeyDescriptor {
  /**
   * @description Target surface name where the member was installed.
   * @type {ExtensionTarget}
   */
  readonly target: ExtensionTarget;
  /**
   * @description Whether the member was installed as a static or prototype property.
   * @type {ExtensionKind}
   */
  readonly kind: ExtensionKind;
  /**
   * @description Property name of the installed extension member.
   * @type {string}
   */
  readonly key: string;
}

/**
 * @description Handle for one active installation of an extension pack.
 * @summary Returned by {@link ExtensionRegistration.install} and reused by idempotent calls with the same resolved target set. Disposing reverses only this installation's definitions in reverse installation order and is safe to call more than once.
 * @interface ExtensionInstallation
 * @memberOf module:decoration
 */
export interface ExtensionInstallation {
  /**
   * @description Name of the pack that produced this installation.
   * @type {string}
   */
  readonly name: string;
  /**
   * @description Immutable list of extension members applied by this installation.
   * @type {ReadonlyArray<ExtensionKeyDescriptor>}
   */
  readonly keys: ReadonlyArray<ExtensionKeyDescriptor>;
  /**
   * @description Deactivates this installation and restores or removes every member it installed.
   * @summary Idempotent: a second call returns immediately. Restores an overridden definition, or the target's original property descriptor or absence, when the member has no previous active definition.
   * @returns {void}
   */
  dispose(): void;
}

/**
 * @description Registration handle and callable disposer for a registered extension pack.
 * @summary Returned by {@link registerExtensionPack}. Calling the handle directly disposes the pack and all active installations, mirroring {@link ExtensionRegistration.dispose}. The handle also exposes the pack name, the original pack, and an explicit `install` method so packs stay metadata-only until installed.
 * @interface ExtensionRegistration
 * @memberOf module:decoration
 */
export interface ExtensionRegistration {
  /**
   * @description Disposes the registered pack and all of its active installations.
   * @summary Invoking the registration is an alias for {@link ExtensionRegistration.dispose}.
   * @returns {void}
   */
  (): void;
  /**
   * @description Name of the registered pack.
   * @type {string}
   */
  readonly name: string;
  /**
   * @description Original pack definition supplied at registration time.
   * @summary Retained for reference only; the registry matches, installs, resolves, and disposes from the single-read snapshot taken during registration, so later mutations of this pack or its maps do not affect behavior.
   * @type {ExtensionPack}
   */
  readonly pack: ExtensionPack;
  /**
   * @description Installs the pack's definitions on the resolved target objects.
   * @summary Resolves targets from {@link registerExtensionTarget} overridden by the supplied mapping, returns an existing active installation when the resolved target set is identical, validates that every required target is an object or constructor, and applies definitions through {@link defineExtension}. On failure, partially applied definitions are disposed in reverse order before the error is rethrown.
   * @param {ExtensionTargets} [targets] Optional per-install target mapping overriding registered targets.
   * @returns {ExtensionInstallation} Active installation handle carrying the applied key descriptors.
   * @throws {ExtensionError} When the pack is already disposed, a required target is missing or invalid, or a supplied target name is reserved (`__proto__`, `constructor`, `prototype`, an `Object.prototype` member name, or a function-intrinsic/thenable key such as `name`, `length`, `arguments`, `caller`, `callee`, `apply`, `bind`, `call`, or `then`).
   * @throws {ExtensionConflictError} When an installed definition conflicts and the pack policy is `reject`.
   */
  install(targets?: ExtensionTargets): ExtensionInstallation;
  /**
   * @description Disposes the registered pack, its active installations, and its registered metadata.
   * @summary Marks the pack inactive, disposes every installation in reverse order, removes or restores its entries in the registered extension tables, and removes the pack from the registry. Safe to call multiple times.
   * @returns {void}
   */
  dispose(): void;
}

/**
 * @description Options controlling a single {@link defineExtension} call.
 * @summary All fields are optional; sensible defaults make direct definitions behave as anonymous, non-enumerable, always-active entries that reject conflicts.
 * @interface DefineExtensionOptions
 * @memberOf module:decoration
 */
export interface DefineExtensionOptions {
  /**
   * @description Owner recorded on the installed extension for conflict messages and idempotency.
   * @summary Defaults to `"<anonymous>"`. Pack installations pass the pack name so conflicts identify their source. Same-function idempotency requires a matching owner: a different owner is treated as a conflict and follows the active `onConflict` policy.
   * @type {string}
   */
  readonly owner?: string;
  /**
   * @description Conflict policy used when the target or registry already has a definition for the key.
   * @summary Defaults to `"reject"`. With `"override"`, the existing definition remains reachable as previous state so disposing the new definition restores it.
   * @type {ExtensionConflictPolicy}
   */
  readonly onConflict?: ExtensionConflictPolicy;
  /**
   * @description Whether the installed property is enumerable on the target holder.
   * @summary Defaults to `false`, matching non-enumerable method definitions. The descriptor is always writable and configurable.
   * @type {boolean}
   */
  readonly enumerable?: boolean;
  /**
   * @description Predicate that reports whether this installed definition is still active.
   * @summary Defaults to a function returning `true`. Pack installations pass a predicate bound to the pack state so disposal can skip inactive definitions when restoring a chain of overrides.
   * @type {function(): boolean}
   */
  readonly isActive?: () => boolean;
}

/**
 * @description Internal record of one installed extension member and its override chain.
 * @summary Tracks the target and holder that received the property, the installed function and owner, enumerability, the holder's original own-property descriptor or absence, the active-state predicate supplied by the caller, the overridden predecessor entry, and whether the entry has been disposed. Disposing sets `disposed` to `true` before the stale-current check so a disposed entry is never treated as active again when unwinding an override chain.
 * @interface InstalledExtension
 * @private
 * @memberOf module:decoration
 */
interface InstalledExtension {
  /**
   * @description Object or constructor passed to {@link defineExtension}.
   * @type {object}
   */
  readonly target: object;
  /**
   * @description Object that actually holds the defined property: the target itself for `"static"` or `target.prototype` for `"prototype"`.
   * @type {object}
   */
  readonly holder: object;
  /**
   * @description Whether the member was installed on the target directly or on its prototype.
   * @type {ExtensionKind}
   */
  readonly kind: ExtensionKind;
  /**
   * @description Property name under which the extension was installed.
   * @type {string}
   */
  readonly key: string;
  /**
   * @description Function implementation installed on the holder.
   * @type {ExtensionFunction}
   */
  readonly fn: ExtensionFunction;
  /**
   * @description Owner recorded for conflict messages and ownership-scoped idempotency.
   * @type {string}
   */
  readonly owner: string;
  /**
   * @description Whether the installed property descriptor is enumerable.
   * @type {boolean}
   */
  readonly enumerable: boolean;
  /**
   * @description Whether the holder owned its own property for `key` before installation.
   * @type {boolean}
   */
  readonly hadOwn: boolean;
  /**
   * @description Original own-property descriptor captured from the holder before installation, when one existed.
   * @type {PropertyDescriptor}
   */
  readonly previousDescriptor?: PropertyDescriptor;
  /**
   * @description Caller-supplied predicate reporting whether the definition is still active; pack installations bind it to the pack state and direct definitions default to always active.
   * @type {function(): boolean}
   */
  readonly isActive: () => boolean;
  /**
   * @description Entry that was current on the same key when this entry was installed, forming the override chain restored or skipped during disposal.
   * @type {InstalledExtension}
   */
  readonly previous?: InstalledExtension;
  /**
   * @description Whether this entry's disposer has run. Set to `true` by `disposeInstalled` on every disposer call, including stale disposers, so the entry is excluded from active-state checks and predecessor restoration.
   * @type {boolean}
   */
  disposed: boolean;
  /**
   * @description Stable disposer returned to the caller and exposed on the installation handle.
   * @type {function(): void}
   */
  dispose: () => void;
}

interface TargetExtensionState {
  readonly statics: Map<string, InstalledExtension>;
  readonly prototypes: Map<string, InstalledExtension>;
}

interface RegisteredEntry {
  readonly target: ExtensionTarget;
  readonly kind: ExtensionKind;
  readonly key: string;
  readonly fn: ExtensionFunction;
  readonly owner: string;
  readonly state: PackState;
  readonly previous?: RegisteredEntry;
}

interface PackInstallation extends ExtensionInstallation {
  readonly targets: Record<string, object>;
  active: boolean;
}

interface RawEntry {
  readonly target: ExtensionTarget;
  readonly kind: ExtensionKind;
  readonly key: string;
  readonly fn: ExtensionFunction;
}

interface PackSnapshot {
  readonly name: string;
  readonly onConflict: ExtensionConflictPolicy | undefined;
  readonly entries: RawEntry[];
}

interface PackState {
  readonly snapshot: PackSnapshot;
  active: boolean;
  readonly entries: RegisteredEntry[];
  readonly installations: PackInstallation[];
  registration?: ExtensionRegistration;
}

const installedExtensions = new WeakMap<object, TargetExtensionState>();
const staticTable = new Map<ExtensionTarget, Map<string, RegisteredEntry>>();
const prototypeTable = new Map<ExtensionTarget, Map<string, RegisteredEntry>>();
const registeredPacks = new Map<string, PackState>();
const registeredTargets = new Map<ExtensionTarget, object>();
const RESERVED_KEYS = new Set<string>([
  "__proto__",
  "constructor",
  "prototype",
  "toString",
  "toLocaleString",
  "valueOf",
  "hasOwnProperty",
  "isPrototypeOf",
  "propertyIsEnumerable",
  "__defineGetter__",
  "__defineSetter__",
  "__lookupGetter__",
  "__lookupSetter__",
  "name",
  "length",
  "arguments",
  "caller",
  "callee",
  "apply",
  "bind",
  "call",
  "then",
]);

function isFunction(value: unknown): value is ExtensionFunction {
  return typeof value === "function";
}

function isTarget(value: unknown): value is object {
  return (
    value !== null && (typeof value === "object" || typeof value === "function")
  );
}

function findPropertyDescriptor(
  holder: object,
  key: string
): PropertyDescriptor | undefined {
  let current: object | null = holder;
  while (current) {
    const descriptor = Object.getOwnPropertyDescriptor(current, key);
    if (descriptor) return descriptor;
    current = Object.getPrototypeOf(current);
  }
  return undefined;
}

function assertKind(kind: ExtensionKind): void {
  if (kind !== "static" && kind !== "prototype")
    throw new ExtensionError(
      `Invalid extension kind: ${String(kind)}. Expected "static" or "prototype"`,
      400
    );
}

function stateFor(target: object): TargetExtensionState {
  let state = installedExtensions.get(target);
  if (!state) {
    state = { statics: new Map(), prototypes: new Map() };
    installedExtensions.set(target, state);
  }
  return state;
}

function bucketFor(
  state: TargetExtensionState,
  kind: ExtensionKind
): Map<string, InstalledExtension> {
  return kind === "static" ? state.statics : state.prototypes;
}

function tableFor(
  kind: ExtensionKind
): Map<ExtensionTarget, Map<string, RegisteredEntry>> {
  return kind === "static" ? staticTable : prototypeTable;
}

function slotId(
  kind: ExtensionKind,
  target: ExtensionTarget,
  key: string
): string {
  return `${kind}:${target}:${key}`;
}

function snapshotPack(pack: ExtensionPack): PackSnapshot {
  if (!pack || typeof pack !== "object")
    throw new ExtensionError("Extension pack must be an object", 400);
  const name = pack.name;
  if (typeof name !== "string" || !name.trim())
    throw new ExtensionError(
      "Extension pack must declare a non-empty name",
      400
    );
  const onConflict = pack.onConflict;
  if (
    onConflict !== undefined &&
    onConflict !== "reject" &&
    onConflict !== "override"
  )
    throw new ExtensionError(
      `Extension pack ${name} has invalid onConflict policy: ${String(onConflict)}`,
      400
    );

  const entries: RawEntry[] = [];
  for (const kind of ["statics", "prototype"] as const) {
    const definitions = pack[kind];
    if (definitions === undefined) continue;
    if (
      !definitions ||
      typeof definitions !== "object" ||
      Array.isArray(definitions)
    )
      throw new ExtensionError(
        `Extension pack ${name} has invalid ${kind} map`,
        400
      );
    for (const [target, members] of Object.entries(definitions)) {
      if (!target.trim())
        throw new ExtensionError(
          `Extension pack ${name} declares an empty target on ${kind}`,
          400
        );
      if (RESERVED_KEYS.has(target))
        throw new ExtensionError(
          `Extension pack ${name} declares reserved target ${target} on ${kind}`,
          400
        );
      if (!members || typeof members !== "object" || Array.isArray(members))
        throw new ExtensionError(
          `Extension pack ${name} has invalid ${kind} definitions for ${target}`,
          400
        );
      for (const [key, fn] of Object.entries(members)) {
        if (!key.trim())
          throw new ExtensionError(
            `Extension pack ${name} declares an empty key on ${kind}.${target}`,
            400
          );
        if (RESERVED_KEYS.has(key))
          throw new ExtensionError(
            `Extension pack ${name} declares reserved key ${kind}.${target}.${key}`,
            400
          );
        if (!isFunction(fn))
          throw new ExtensionError(
            `Extension pack ${name} declares non-function ${kind}.${target}.${key}`,
            400
          );
        entries.push({
          target: target as ExtensionTarget,
          kind: kind === "statics" ? "static" : "prototype",
          key,
          fn,
        });
      }
    }
  }
  return { name, onConflict, entries };
}

function packsMatch(a: PackSnapshot, b: PackSnapshot): boolean {
  if ((a.onConflict ?? "reject") !== (b.onConflict ?? "reject")) return false;
  const aEntries = a.entries;
  const bEntries = b.entries;
  if (aEntries.length !== bEntries.length) return false;
  const aBySlot = new Map(
    aEntries.map((entry) => [
      slotId(entry.kind, entry.target, entry.key),
      entry,
    ])
  );
  const bBySlot = new Map(
    bEntries.map((entry) => [
      slotId(entry.kind, entry.target, entry.key),
      entry,
    ])
  );
  if (
    aBySlot.size !== aEntries.length ||
    bBySlot.size !== bEntries.length ||
    aBySlot.size !== bBySlot.size
  )
    return false;
  return bEntries.every((entry) => {
    const other = aBySlot.get(slotId(entry.kind, entry.target, entry.key));
    return other !== undefined && other.fn === entry.fn;
  });
}

function assertUniqueSlots(snapshot: PackSnapshot): void {
  const seen = new Set<string>();
  for (const entry of snapshot.entries) {
    const id = slotId(entry.kind, entry.target, entry.key);
    if (seen.has(id))
      throw new ExtensionConflictError(
        `Extension pack ${snapshot.name} declares ${entry.kind} ${entry.target}.${entry.key} more than once`
      );
    seen.add(id);
  }
}

function resolveTargets(targets?: ExtensionTargets): Record<string, object> {
  const resolved: Record<string, object> = Object.create(null);
  for (const [name, value] of registeredTargets) {
    if (RESERVED_KEYS.has(name))
      throw new ExtensionError(
        `Extension target name "${name}" is reserved and cannot be resolved`,
        400
      );
    resolved[name] = value;
  }
  if (targets) {
    for (const [name, value] of Object.entries(targets)) {
      if (value === undefined) continue;
      if (RESERVED_KEYS.has(name))
        throw new ExtensionError(
          `Extension target name "${name}" is reserved and cannot be resolved`,
          400
        );
      resolved[name] = value as object;
    }
  }
  return resolved;
}

function sameTargets(
  a: Record<string, object>,
  b: Record<string, object>
): boolean {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((key) => a[key] === b[key]);
}

/**
 * @description Reports whether an installed extension entry is still eligible to be current.
 * @summary An entry counts as active only when its disposer has not run (`disposed` is `false`) and its caller-supplied `isActive` predicate reports active. Used by {@link defineExtension} for idempotency and conflict checks and by `disposeInstalled` to skip disposed or pack-inactive predecessors while unwinding an override chain.
 * @param {InstalledExtension} entry Installed entry to evaluate.
 * @returns {boolean} `true` when the entry has not been disposed and its `isActive` predicate returns truthy.
 * @function isEntryActive
 * @private
 * @memberOf module:decoration
 */
function isEntryActive(entry: InstalledExtension): boolean {
  return !entry.disposed && entry.isActive();
}

/**
 * @description Disposes one installed extension entry and restores the nearest active predecessor or original property state.
 * @summary Marks `entry.disposed` as `true` before the stale-current check, so even a stale disposer prevents the entry from being treated as active later. After the stale check (which returns without touching the target when another entry is current or the bucket is gone), walks `entry.previous` skipping entries where `isEntryActive` is `false` to find the nearest active predecessor. Restores that predecessor in both the installed bucket and the holder property descriptor when found; otherwise removes the bucket entry and restores the chain root's original own-property descriptor or deletes the property. Safe to call more than once: a second call marks the entry disposed again and returns because the entry is no longer current.
 * @param {InstalledExtension} entry Installed entry to dispose.
 * @returns {void}
 * @function disposeInstalled
 * @private
 * @mermaid
 * %%{init: {'theme':'base','themeVariables':{'primaryColor':'#E3F2FD','primaryTextColor':'#1A237E','primaryBorderColor':'#90CAF9','lineColor':'#64B5F6','secondaryColor':'#E8F5E9','tertiaryColor':'#FFF3E0'}}}%%
 * sequenceDiagram
 *   autonumber
 *   participant C as Caller
 *   participant D as disposeInstalled
 *   participant R as RegistryState
 *   participant H as TargetHolder
 *   C->>+D: entry
 *   D->>D: entry.disposed = true
 *   D->>+R: look up current bucket entry
 *   R-->>-D: current entry or missing
 *   alt entry is not current
 *     D-->>-C: return (stale disposer)
 *   else entry is current
 *     D->>+R: find nearest active predecessor (skip disposed/inactive)
 *     R-->>-D: active previous or none
 *     alt active previous exists
 *       D->>+R: bucket.set(key, previous)
 *       R-->>-D: stored
 *       D->>+H: defineProperty(previous.fn)
 *       H-->>-D: restored
 *     else no active predecessor
 *       D->>+R: bucket.delete(key)
 *       R-->>-D: removed
 *       D->>+H: restore root descriptor or delete key
 *       H-->>-D: restored
 *     end
 *     D-->>-C: void
 *   end
 * @memberOf module:decoration
 */
function disposeInstalled(entry: InstalledExtension): void {
  entry.disposed = true;

  const state = installedExtensions.get(entry.target);
  const bucket = state ? bucketFor(state, entry.kind) : undefined;
  if (!bucket || bucket.get(entry.key) !== entry) return;

  let previous = entry.previous;
  while (previous && !isEntryActive(previous)) previous = previous.previous;

  if (previous) {
    bucket.set(entry.key, previous);
    Object.defineProperty(entry.holder, entry.key, {
      value: previous.fn,
      writable: true,
      configurable: true,
      enumerable: previous.enumerable,
    });
    return;
  }

  bucket.delete(entry.key);
  let root = entry.previous;
  while (root && root.previous) root = root.previous;
  const restore = root ?? entry;
  if (restore.hadOwn && restore.previousDescriptor) {
    Object.defineProperty(entry.holder, entry.key, restore.previousDescriptor);
  } else {
    delete (entry.holder as Record<string, unknown>)[entry.key];
  }
}

/**
 * @description Installs a single extension function as a static or prototype property and returns a disposer.
 * @summary Low-level primitive used directly by callers and by pack installation. It validates the extension kind, target, key, and function before mutating the target; reserved keys (`__proto__`, `constructor`, `prototype`, `Object.prototype` member names such as `toString`, `valueOf`, or `hasOwnProperty`, and function-intrinsic/thenable keys `name`, `length`, `arguments`, `caller`, `callee`, `apply`, `bind`, `call`, and `then`) are rejected with code `400` before any mutation, independent of the conflict policy. An installed entry counts as active only when its disposer has not run (`disposed` is `false`) and its `isActive` predicate reports active. Re-defining the same active function for the same key and `owner` is idempotent and returns the existing disposer; a different owner is treated as a conflict and follows the active conflict policy instead of being idempotent. A different active definition, or an existing own or inherited property on the holder, raises {@link ExtensionConflictError} unless the conflict policy is `"override"`; conflict probing walks the holder's prototype chain with own-property descriptors (`Object.getOwnPropertyDescriptor`) and never invokes inherited accessors or getters. Overriding keeps the previous definition or descriptor so disposal can restore it. The property is defined as writable and configurable with `enumerable` defaulting to `false`. The returned disposer is stale-safe: every call marks the entry disposed, and when the definition is no longer the current one the disposer otherwise does nothing; when the entry is current, disposal restores the nearest previous active definition, skipping disposed or inactive predecessors, or restores the chain root's original descriptor or absence.
 * @param {object} target Object or constructor that receives the extension; for `"prototype"` the definition is installed on `target.prototype`.
 * @param {ExtensionKind} kind Whether to install on the target directly (`"static"`) or on its prototype (`"prototype"`).
 * @param {string} key Non-empty, trimmed, non-reserved property name for the extension.
 * @param {ExtensionFunction} fn Function implementation to install.
 * @param {DefineExtensionOptions} [options={}] Owner, conflict policy, enumerability, and active-state predicate for the definition.
 * @returns {function(): void} Disposer that reverts this definition to the previous active definition or original property state.
 * @throws {ExtensionError} When `kind` is invalid, `target` is not an object or constructor, `key` is empty or reserved (`__proto__`, `constructor`, `prototype`, an `Object.prototype` member name, or a function-intrinsic/thenable key such as `name`, `length`, `arguments`, `caller`, `callee`, `apply`, `bind`, `call`, or `then`), `fn` is not a function, or a prototype target has no usable prototype.
 * @throws {ExtensionConflictError} When a conflicting definition from another owner or an existing holder property is found and the conflict policy is not `"override"`.
 * @function defineExtension
 * @example
 * ```typescript
 * import { defineExtension } from "@decaf-ts/decoration";
 *
 * class Service {}
 *
 * const dispose = defineExtension(Service, "static", "describe", () => "service");
 * const ServiceWithExtension = Service as unknown as { describe(): string };
 * console.log(ServiceWithExtension.describe()); // "service"
 * dispose();
 * ```
 * @mermaid
 * %%{init: {'theme':'base','themeVariables':{'primaryColor':'#E3F2FD','primaryTextColor':'#1A237E','primaryBorderColor':'#90CAF9','lineColor':'#64B5F6','secondaryColor':'#E8F5E9','tertiaryColor':'#FFF3E0'}}}%%
 * sequenceDiagram
 *   autonumber
 *   participant C as Caller
 *   participant D as defineExtension
 *   participant R as RegistryState
 *   participant H as TargetHolder
 *   C->>+D: (target, kind, key, fn, options)
 *   D->>D: validate kind, target, key and function
 *   D->>+R: read installed state and current entry
 *   R-->>-D: existing entry or none
 *   alt same active fn and owner already installed
 *     D-->>-C: existing disposer (idempotent)
 *   else conflicting definition (different owner or fn) or holder property
 *     D->>D: apply conflict policy
 *     D-->>-C: throw ExtensionConflictError when policy is reject
 *   else install or override
 *     D->>+H: capture descriptor and defineProperty(fn)
 *     H-->>-D: installed
 *     D->>+R: store entry with previous link
 *     R-->>-D: stored
 *     D-->>-C: new disposer
 *   end
 *   C->>+D: dispose()
 *   D->>D: mark entry disposed
 *   D->>+R: check entry is current and find nearest active previous
 *   R-->>-D: current or stale / active previous or none
 *   alt entry is current with active previous
 *     D->>+H: restore previous definition
 *     H-->>-D: restored
 *   else entry is current without active previous
 *     D->>+H: restore root descriptor or delete property
 *     H-->>-D: restored
 *   end
 *   D-->>-C: done
 * @memberOf module:decoration
 */
export function defineExtension(
  target: object,
  kind: ExtensionKind,
  key: string,
  fn: ExtensionFunction,
  options: DefineExtensionOptions = {}
): () => void {
  assertKind(kind);
  if (!isTarget(target))
    throw new ExtensionError(
      "Extension target must be an object or constructor",
      400
    );
  if (typeof key !== "string" || !key.trim())
    throw new ExtensionError("Extension key must be a non-empty string", 400);
  if (RESERVED_KEYS.has(key))
    throw new ExtensionError(
      `Extension key "${key}" is reserved and cannot be installed as ${kind}`,
      400
    );
  if (!isFunction(fn))
    throw new ExtensionError(
      `Extension ${kind}.${key} must be a function`,
      400
    );

  let holder: object;
  if (kind === "prototype") {
    const prototype = (target as { prototype?: unknown }).prototype;
    if (!isTarget(prototype))
      throw new ExtensionError(
        `Extension target has no prototype for ${key}`,
        400
      );
    holder = prototype;
  } else {
    holder = target;
  }

  const owner = options.owner ?? "<anonymous>";
  const policy = options.onConflict ?? "reject";
  const isActive = options.isActive ?? (() => true);
  const targetState = stateFor(target);
  const bucket = bucketFor(targetState, kind);
  const existing = bucket.get(key);

  if (
    existing &&
    existing.fn === fn &&
    existing.owner === owner &&
    isEntryActive(existing)
  ) {
    return existing.dispose;
  }

  if (existing) {
    if (isEntryActive(existing) && policy !== "override")
      throw new ExtensionConflictError(
        `Extension conflict on ${kind} ${key}: already defined by ${existing.owner}`
      );
  } else {
    const existingDescriptor = findPropertyDescriptor(holder, key);
    if (existingDescriptor) {
      if (existingDescriptor.value === fn) return () => {};
      if (policy !== "override")
        throw new ExtensionConflictError(
          `Extension conflict on ${kind} ${key}: property already exists on target`
        );
    }
  }

  const previousDescriptor = Object.getOwnPropertyDescriptor(holder, key);
  const enumerable = options.enumerable ?? false;
  Object.defineProperty(holder, key, {
    value: fn,
    writable: true,
    configurable: true,
    enumerable,
  });

  const entry: InstalledExtension = {
    target,
    holder,
    kind,
    key,
    fn,
    owner,
    enumerable,
    hadOwn: previousDescriptor !== undefined,
    previousDescriptor,
    isActive,
    previous: existing,
    disposed: false,
    dispose: () => undefined,
  };
  entry.dispose = () => disposeInstalled(entry);
  bucket.set(key, entry);
  return entry.dispose;
}

function installPack(
  state: PackState,
  targets?: ExtensionTargets
): ExtensionInstallation {
  if (!state.active)
    throw new ExtensionError(
      `Extension pack ${state.snapshot.name} has been disposed`
    );

  const resolved = resolveTargets(targets);
  for (const installation of state.installations) {
    if (installation.active && sameTargets(installation.targets, resolved))
      return installation;
  }

  for (const entry of state.entries) {
    if (!isTarget(resolved[entry.target]))
      throw new ExtensionError(
        `Extension pack ${state.snapshot.name} requires target ${entry.target} for ${entry.kind}.${entry.key}`,
        400
      );
  }

  const keys: ExtensionKeyDescriptor[] = [];
  const disposers: Array<() => void> = [];
  try {
    for (const entry of state.entries) {
      const target = resolved[entry.target];
      disposers.push(
        defineExtension(target, entry.kind, entry.key, entry.fn, {
          owner: entry.owner,
          onConflict: state.snapshot.onConflict ?? "reject",
          isActive: () => state.active,
        })
      );
      keys.push({ target: entry.target, kind: entry.kind, key: entry.key });
    }
  } catch (error) {
    for (const dispose of [...disposers].reverse()) dispose();
    throw error;
  }

  const installation: PackInstallation = {
    name: state.snapshot.name,
    keys,
    targets: resolved,
    active: true,
    dispose() {
      if (!installation.active) return;
      installation.active = false;
      for (const dispose of [...disposers].reverse()) dispose();
      const index = state.installations.indexOf(installation);
      if (index >= 0) state.installations.splice(index, 1);
    },
  };
  state.installations.push(installation);
  return installation;
}

function disposePack(state: PackState): void {
  if (!state.active) return;
  state.active = false;

  for (const installation of [...state.installations].reverse()) {
    try {
      installation.dispose();
    } catch {
      // keep disposing the remaining entries; the pack is already inactive
    }
  }
  state.installations.length = 0;

  for (const entry of [...state.entries].reverse()) {
    const targetMap = tableFor(entry.kind).get(entry.target);
    if (!targetMap || targetMap.get(entry.key) !== entry) continue;
    let previous = entry.previous;
    while (previous && !previous.state.active) previous = previous.previous;
    if (previous) targetMap.set(entry.key, previous);
    else targetMap.delete(entry.key);
  }

  if (registeredPacks.get(state.snapshot.name) === state)
    registeredPacks.delete(state.snapshot.name);
}

/**
 * @description Registers a typed extension pack as metadata and returns a callable disposer with install controls.
 * @summary Phase 1 of P0-3 registry foundation: registration records the pack's static and prototype definitions without mutating any class at import time. Definitions are applied only when {@link ExtensionRegistration.install} is called, or when {@link resolveExtension} is queried for registered metadata by target name. Existing overrides and sideEffects remain in place until Phase 2 (SAA-5410), and classes remain the extension and type surface while downstream module augmentations are preserved.
 *
 * Registration takes a single-read snapshot of the pack by reading `name`, `onConflict`, `statics`, and `prototype` once each, and validates that snapshot before any mutation or disposal: `name` must be a non-empty trimmed string, `onConflict` a valid policy when supplied, `statics` and `prototype` object (non-array) target maps of object (non-array) member maps with non-empty target names, non-empty keys, and function implementations. Reserved target names and member keys (`__proto__`, `constructor`, `prototype`, `Object.prototype` member names such as `toString`, `valueOf`, and `hasOwnProperty`, and function-intrinsic/thenable keys `name`, `length`, `arguments`, `caller`, `callee`, `apply`, `bind`, `call`, and `then`) are rejected with {@link ExtensionError} (code `400`) regardless of `onConflict`. Matching, installation, resolution, and disposal use only the snapshot, so later mutations of the original pack maps or mutable getters/Proxy handlers cannot admit unvalidated members or alter the registration. Duplicate slots within a pack (the same `kind`, `target`, and `key`) are rejected with {@link ExtensionConflictError} during snapshot validation, before active-name matching or same-registration comparison, so even a pack identical to an active one is rejected when it repeats a slot. Registering the same pack definition under an active name returns the existing registration, and matching requires unique slots in both compared snapshots. Registering a different definition under an active name throws {@link ExtensionConflictError} unless the new pack sets `onConflict: "override"`, in which case the existing registration is disposed only after the incoming pack passes snapshot validation, duplicate-slot validation, and active-conflict checks, so a failed override leaves the previous registration active. Each pack's definitions are owned by `pack.name`, conflicts report the owning pack, and cross-pack same-function idempotency is not shared across owners. Duplicate-slot rejection always uses the conflict error regardless of `onConflict`; collisions with active registered definitions follow the `"reject"` default policy. The returned handle is callable and disposes the pack, mirrors that behavior on `dispose()`, and exposes `install(targets?)` for idempotent per-pack installation.
 * @param {ExtensionPack} pack Declarative extension pack to validate and register.
 * @returns {ExtensionRegistration} Callable registration handle exposing `name`, `pack`, `install`, and `dispose`.
 * @throws {ExtensionError} When the pack shape is invalid, including missing name, malformed maps, empty targets or keys, reserved target names or member keys (`__proto__`, `constructor`, `prototype`, an `Object.prototype` member name, or a function-intrinsic/thenable key such as `name`, `length`, `arguments`, `caller`, `callee`, `apply`, `bind`, `call`, or `then`), non-function definitions, or an invalid conflict policy.
 * @throws {ExtensionConflictError} When a duplicate slot exists in the pack (checked before same-registration matching), a different pack is already registered under the same name, or an active definition owned by another pack occupies a slot and the pack policy is not `"override"`.
 * @function registerExtensionPack
 * @example
 * ```typescript
 * import {
 *   registerExtensionPack,
 *   registerExtensionTarget,
 *   resolveExtension,
 * } from "@decaf-ts/decoration";
 *
 * class MetadataTarget {}
 * registerExtensionTarget("Metadata", MetadataTarget);
 *
 * const registration = registerExtensionPack({
 *   name: "audit-extension",
 *   statics: { Metadata: { audit: () => true } },
 * });
 *
 * const installation = registration.install();
 * resolveExtension("Metadata", "static", "audit"); // () => true
 * installation.dispose();
 * registration.dispose();
 * ```
 * @mermaid
 * %%{init: {'theme':'base','themeVariables':{'primaryColor':'#E3F2FD','primaryTextColor':'#1A237E','primaryBorderColor':'#90CAF9','lineColor':'#64B5F6','secondaryColor':'#E8F5E9','tertiaryColor':'#FFF3E0'}}}%%
 * sequenceDiagram
 *   autonumber
 *   participant C as Caller
 *   participant P as registerExtensionPack
 *   participant T as RegisteredTables
 *   participant I as install
 *   participant X as defineExtension
 *   C->>+P: registerExtensionPack(pack)
 *   P->>P: validate pack shape and duplicate slots
 *   P->>+T: check pack name and active slot conflicts
 *   T-->>-P: existing registration or conflicts
 *   alt identical pack already active
 *     P-->>-C: existing registration
 *   else conflicting active registration
 *     P->>P: dispose old pack on override or reject
 *     P->>+T: store pack entries and previous links
 *     T-->>-P: stored
 *     P-->>-C: callable registration handle
 *   end
 *   C->>+I: registration.install(targets?)
 *   I->>I: resolve targets and check active installations
 *   alt matching active installation
 *     I-->>-C: existing installation (idempotent)
 *   else new target set
 *     loop each pack entry
 *       I->>+X: defineExtension(target, kind, key, fn, options)
 *       X-->>-I: disposer
 *     end
 *     I-->>-C: new installation handle
 *   end
 *   C->>+P: registration.dispose()
 *   P->>I: dispose active installations in reverse
 *   P->>+T: remove or restore registered entries
 *   T-->>-P: restored
 *   P-->>-C: disposed
 * @memberOf module:decoration
 */
export function registerExtensionPack(
  pack: ExtensionPack
): ExtensionRegistration {
  const snapshot = snapshotPack(pack);
  assertUniqueSlots(snapshot);
  const { name, onConflict, entries: rawEntries } = snapshot;

  const existing = registeredPacks.get(name);
  if (existing && existing.active) {
    if (packsMatch(existing.snapshot, snapshot)) return existing.registration!;
    if (onConflict !== "override")
      throw new ExtensionConflictError(
        `Extension pack ${name} is already registered with different definitions`
      );
  }

  const previousBySlot = new Map<string, RegisteredEntry | undefined>();
  for (const raw of rawEntries) {
    const id = slotId(raw.kind, raw.target, raw.key);
    const current = tableFor(raw.kind).get(raw.target)?.get(raw.key);
    if (current && current.state.active && onConflict !== "override")
      throw new ExtensionConflictError(
        `Extension conflict on ${raw.kind} ${raw.target}.${raw.key}: already registered by ${current.owner}`
      );
    previousBySlot.set(id, current);
  }

  if (existing && existing.active) existing.registration!.dispose();

  const state: PackState = {
    snapshot,
    active: true,
    entries: [],
    installations: [],
  };

  const entries: RegisteredEntry[] = rawEntries.map((raw) => ({
    ...raw,
    owner: name,
    state,
    previous: previousBySlot.get(slotId(raw.kind, raw.target, raw.key)),
  }));
  state.entries.push(...entries);

  for (const entry of entries) {
    const table = tableFor(entry.kind);
    let targetMap = table.get(entry.target);
    if (!targetMap) {
      targetMap = new Map();
      table.set(entry.target, targetMap);
    }
    targetMap.set(entry.key, entry);
  }

  const dispose = () => disposePack(state);
  const install = (targets?: ExtensionTargets) => installPack(state, targets);
  const registration = (() => dispose()) as ExtensionRegistration;
  Object.defineProperties(registration, {
    name: { value: name, enumerable: true, configurable: true },
    pack: { value: pack, enumerable: true },
    install: { value: install, enumerable: true },
    dispose: { value: dispose, enumerable: true },
  });
  state.registration = registration;
  registeredPacks.set(name, state);
  return registration;
}

/**
 * @description Resolves an extension function by target name from registered pack metadata.
 * @summary Looks up the currently active registered definition for the given target surface, kind, and key in the static or prototype table without installing the pack's definitions on any object. Returns `undefined` when no registered pack occupies the slot.
 * @param {ExtensionTarget} target Target surface name to look up, such as `"Model"` or `"Metadata"`.
 * @param {ExtensionKind} kind Whether to query registered static or prototype definitions.
 * @param {string} key Extension property name to resolve.
 * @returns {ExtensionFunction|undefined} Registered extension function, or `undefined` when no active registration exists for the slot.
 * @throws {ExtensionError} When `kind` is neither `"static"` nor `"prototype"`.
 * @function resolveExtension
 * @example
 * ```typescript
 * import { registerExtensionPack, resolveExtension } from "@decaf-ts/decoration";
 *
 * const registration = registerExtensionPack({
 *   name: "demo-extension",
 *   statics: { Model: { initiated: () => true } },
 * });
 *
 * const initiated = resolveExtension("Model", "static", "initiated");
 * initiated?.(); // true
 * registration.dispose();
 * ```
 * @memberOf module:decoration
 */
export function resolveExtension(
  target: ExtensionTarget,
  kind: ExtensionKind,
  key: string
): ExtensionFunction | undefined;
/**
 * @description Resolves an installed extension function by target object from the installed cache.
 * @summary Looks up the currently active installed definition for the given target object or constructor, kind, and key in the per-target installed state maintained by {@link defineExtension}. String target names resolve registered pack metadata instead (see the target-name overload). Returns `undefined` when the target is invalid or no installed definition matches.
 * @param {object} target Object or constructor whose installed extension cache should be queried.
 * @param {ExtensionKind} kind Whether to query installed static or prototype definitions.
 * @param {string} key Extension property name to resolve.
 * @returns {ExtensionFunction|undefined} Installed extension function, or `undefined` when the target is invalid or the key is not installed.
 * @throws {ExtensionError} When `kind` is neither `"static"` nor `"prototype"`.
 * @function resolveExtension
 * @example
 * ```typescript
 * import { defineExtension, resolveExtension } from "@decaf-ts/decoration";
 *
 * class Service {}
 * defineExtension(Service, "static", "describe", () => "service");
 * resolveExtension(Service, "static", "describe")?.(); // "service"
 * ```
 * @memberOf module:decoration
 */
export function resolveExtension(
  target: object,
  kind: ExtensionKind,
  key: string
): ExtensionFunction | undefined;
export function resolveExtension(
  target: ExtensionTarget | object,
  kind: ExtensionKind,
  key: string
): ExtensionFunction | undefined {
  assertKind(kind);
  if (typeof target === "string")
    return tableFor(kind).get(target as ExtensionTarget)?.get(key)?.fn;
  if (!isTarget(target)) return undefined;
  const state = installedExtensions.get(target);
  return state ? bucketFor(state, kind).get(key)?.fn : undefined;
}

/**
 * @description Binds a target surface name to the runtime object or constructor used when installing packs.
 * @summary Records the mapping in the shared target registry so {@link ExtensionRegistration.install} can resolve pack targets by name. A later binding for the same name replaces the previous one; the returned disposer is stale-safe and restores the previous binding only when this binding is still current, otherwise it does nothing. Reserved target names (`__proto__`, `constructor`, `prototype`, `Object.prototype` member names, and function-intrinsic/thenable keys such as `name`, `length`, `arguments`, `caller`, `callee`, `apply`, `bind`, `call`, and `then`) are rejected with code `400` without changing the registry, preventing prototype-pollution via target lookup keys.
 * @param {ExtensionTarget} target Non-empty, non-reserved target surface name to bind.
 * @param {object} value Object or constructor that receives extensions for the target name.
 * @returns {function(): void} Disposer that restores the previous binding or removes the binding when it is still current.
 * @throws {ExtensionError} When `target` is not a non-empty trimmed string, is a reserved name (`__proto__`, `constructor`, `prototype`, an `Object.prototype` member name, or a function-intrinsic/thenable key such as `name`, `length`, `arguments`, `caller`, `callee`, `apply`, `bind`, `call`, or `then`), or `value` is not an object or constructor.
 * @function registerExtensionTarget
 * @example
 * ```typescript
 * import { registerExtensionTarget } from "@decaf-ts/decoration";
 *
 * class ModelTarget {}
 * const dispose = registerExtensionTarget("Model", ModelTarget);
 * dispose();
 * ```
 * @memberOf module:decoration
 */
export function registerExtensionTarget(
  target: ExtensionTarget,
  value: object
): () => void {
  if (typeof target !== "string" || !target.trim())
    throw new ExtensionError(
      "Extension target name must be a non-empty string",
      400
    );
  if (RESERVED_KEYS.has(target))
    throw new ExtensionError(
      `Extension target name "${target}" is reserved and cannot be used`,
      400
    );
  if (!isTarget(value))
    throw new ExtensionError(
      `Extension target ${target} must be an object or constructor`,
      400
    );
  const previous = registeredTargets.get(target);
  registeredTargets.set(target, value);
  return () => {
    if (registeredTargets.get(target) !== value) return;
    if (previous) registeredTargets.set(target, previous);
    else registeredTargets.delete(target);
  };
}
