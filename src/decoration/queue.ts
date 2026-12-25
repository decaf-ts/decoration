import { DecorationKeys, DecorationState } from "../constants";
import { Metadata } from "../metadata/Metadata";
import { prop } from "../shared/core";
import { cloneMetadataValue } from "../metadata/value";
import { assignFlavour } from "./flavourRegistry";
import {
  cloneArgsOverrides,
  diffMetadataBuckets,
  MetadataDiffEntry,
  revertMetadataDiff,
} from "./diff";
import { FlavourResolver } from "./types";

/**
 * @description Record of a decorator waiting for flavour resolution before application.
 * @summary Captures the decorator callback, invocation target details, cloned argument overrides, rollback metadata, and apply bookkeeping needed to apply or re-apply the decorator once its flavour is known.
 * @interface PendingDecorator
 * @memberOf module:decoration
 */
export interface PendingDecorator {
  /**
   * @description Owner model whose pending decoration state tracks this entry.
   * @type {any}
   */
  owner: any;
  /**
   * @description Decorator target, either the class constructor or the prototype for member decorators.
   * @type {any}
   */
  target: any;
  /**
   * @description Member key for property or method decorators; omitted for class decorators.
   * @type {string|symbol}
   */
  propertyKey?: string | symbol;
  /**
   * @description Property descriptor or parameter index supplied by the original decorator invocation.
   * @type {TypedPropertyDescriptor<any>|number}
   */
  descriptor?: TypedPropertyDescriptor<any> | number;
  /**
   * @description Factory that receives the resolved flavour and optional argument overrides and returns the decorator to apply.
   * @type {function(string, Record<number, any[]>): PropertyDecorator|MethodDecorator}
   */
  callback: (
    flavour: string,
    overrides?: Record<number, any[]>
  ) => PropertyDecorator | MethodDecorator;
  /**
   * @description Snapshot of decorator factory arguments keyed by decorator index.
   * @type {Record<number, any[]>}
   */
  argsOverride?: Record<number, any[]>;
  /**
   * @description Lazy provider returning freshly cloned argument overrides for each application.
   * @type {function(): Record<number, any[]>|undefined}
   */
  argsFactory?: () => Record<number, any[]> | undefined;
  /**
   * @description Unique identifier for this pending registration.
   * @type {string}
   */
  key: string; // unique identifier
  /**
   * @description Resolution pass id in which the entry was last applied.
   * @type {number}
   */
  lastAppliedPass?: number;
  /**
   * @description Flavour used when the entry was last applied.
   * @type {string}
   */
  lastAppliedFlavour?: string;
  /**
   * @description Metadata diff captured on first application for later rollback.
   * @type {MetadataDiffEntry[]}
   */
  metadataDiff?: MetadataDiffEntry[];
  /**
   * @description Copy of the target's property descriptor captured before the first application.
   * @type {PropertyDescriptor|undefined}
   */
  descriptorSnapshot?: PropertyDescriptor | undefined;
  /**
   * @description Whether the target originally owned the decorated property before application.
   * @type {boolean}
   */
  descriptorWasOwn?: boolean;
  /**
   * @description Decoration definition key used to look up flavour-specific override caches.
   * @type {string}
   */
  definitionKey?: string;
}

/**
 * @description Mutable resolution bookkeeping for a target's pending decorators.
 * @summary Tracks queued entries, resolved flavour, finalization mode, applied cursor, re-entrancy guards, and queued microtask state for one owner.
 * @interface TargetDecorationState
 * @memberOf module:decoration
 */
export interface TargetDecorationState {
  /**
   * @description Pending decorator entries registered for the owner.
   * @type {PendingDecorator[]}
   */
  pending: PendingDecorator[];
  /**
   * @description Flavour currently associated with the owner's pending entries.
   * @type {string}
   */
  flavour?: string;
  /**
   * @description Whether entries should be finalized eagerly rather than applied incrementally.
   * @type {boolean}
   */
  directApply?: boolean;
  /**
   * @description Whether the owner's pending decorators have been resolved; set to `false` when newly marked pending.
   * @type {boolean}
   */
  resolved?: boolean;
  /**
   * @description Flavour used by the last resolution pass.
   * @type {string}
   */
  lastAppliedFlavour?: string;
  /**
   * @description Number of pending entries applied in incremental mode.
   * @type {number}
   */
  appliedCount?: number;
  /**
   * @description Re-entrancy guard set while a resolution pass is running.
   * @type {boolean}
   */
  applying?: boolean;
  /**
   * @description Incrementing identifier for resolution passes.
   * @type {number}
   */
  passId?: number;
  /**
   * @description Whether a microtask default-flavour resolution has been scheduled.
   * @type {boolean}
   */
  resolveScheduled?: boolean;
}

/**
 * @description Nested cache of registered decorator definitions.
 * @summary Maps each decoration key to its flavour buckets, each holding the base decorator set and optional extra decorator set used to decide flavour-specific overrides.
 * @typedef DecoratorCache
 * @memberOf module:decoration
 */
type DecoratorCache = Record<
  string,
  Record<
    string,
    {
      decorators?: Set<any>;
      extras?: Set<any>;
    }
  >
>;

/**
 * @description Host contract exposing the decoration registry and flavour resolvers used by pending queue helpers.
 * @summary Implemented by the {@link Decoration} class through a cast so queue functions can read registered decorator caches, defaults, and resolvers without importing the builder class.
 * @interface DecorationHost
 * @memberOf module:decoration
 */
export interface DecorationHost {
  /**
   * @description Default flavour identifier used when no flavour is resolved.
   * @type {string}
   */
  defaultFlavour: string;
  /**
   * @description Cache of registered decorator definitions organised by key and flavour.
   * @type {DecoratorCache}
   */
  decorators: DecoratorCache;
  /**
   * @description Active resolver used to determine a target's flavour.
   * @type {FlavourResolver}
   */
  flavourResolver: FlavourResolver;
  /**
   * @description Built-in default resolver used to detect custom resolver overrides.
   * @type {FlavourResolver}
   */
  defaultResolver: FlavourResolver;
}

/**
 * @description Weak map of per-target pending decoration state.
 * @summary Associates each owner object with its queued pending decorators and resolution bookkeeping without preventing unreferenced targets from being collected.
 * @private
 * @constant
 * @memberOf module:decoration
 */
const targetStates = new WeakMap<any, TargetDecorationState>();

/**
 * @description Returns the pending decoration state for an owner.
 * @summary Lazily creates and stores a state record in a WeakMap, initializing an empty pending list, no flavour, and direct application disabled.
 * @param {any} owner Target owner whose state should be returned.
 * @returns {TargetDecorationState} Existing or newly created decoration state.
 * @throws {Error} When `owner` is falsy.
 * @function getTargetState
 * @memberOf module:decoration
 */
export function getTargetState(owner: any): TargetDecorationState {
  if (!owner) {
    throw new Error("Invalid target provided to Decoration state tracker");
  }
  let state = targetStates.get(owner);
  if (!state) {
    state = { pending: [], flavour: undefined, directApply: false };
    targetStates.set(owner, state);
  }
  return state;
}

/**
 * @description Applies a single pending decorator entry for a resolved flavour.
 * @summary Captures the target's metadata bucket and property descriptor before the first application, invokes the entry callback with the resolved flavour and cloned argument overrides, applies the resulting decorator, updates the property descriptor when returned, and records the metadata diff used for later rollback. Member decorators without a descriptor also register property metadata. Errors thrown while applying are logged and swallowed.
 * @param {DecorationHost} host Decoration host providing cached definitions.
 * @param {PendingDecorator} entry Pending decorator entry to apply.
 * @param {string} flavour Resolved flavour passed to the decorator callback.
 * @returns {void}
 * @function applyPendingEntry
 * @mermaid
 * sequenceDiagram
 *   autonumber
 *   participant C as Caller
 *   participant Q as applyPendingEntry
 *   participant M as Metadata
 *   participant E as PendingDecorator
 *   participant T as Target
 *   C->>+Q: (host, entry, flavour)
 *   Q->>+M: read owner metadata bucket
 *   M-->>-Q: beforeSnapshot (first apply only)
 *   opt member decorator without snapshot
 *     Q->>+T: capture current property descriptor
 *     T-->>-Q: descriptor or undefined
 *   end
 *   Q->>+E: callback(flavour, overrides)
 *   E-->>-Q: decorator function
 *   Q->>+T: invoke decorator(target, propertyKey, descriptor)
 *   T-->>-Q: replacement descriptor or target
 *   opt decorator returned descriptor
 *     Q->>+T: defineProperty(target, propertyKey, descriptor)
 *     T-->>-Q: applied
 *   end
 *   opt member decorator had no descriptor
 *     Q->>+M: prop()(owner, propertyKey)
 *     M-->>-Q: property metadata registered
 *   end
 *   opt first apply
 *     Q->>+M: read owner metadata bucket after mutation
 *     M-->>-Q: afterSnapshot
 *     Q->>Q: store diffMetadataBuckets(beforeSnapshot, afterSnapshot)
 *   end
 *   Q-->>-C: void
 * @memberOf module:decoration
 */
export function applyPendingEntry(
  host: DecorationHost,
  entry: PendingDecorator,
  flavour: string
): void {
  const metadataStore = (Metadata as any)["_metadata"] as Record<
    symbol,
    Record<string | symbol, any>
  >;
  const metadataSymbol = Metadata.Symbol(entry.owner);
  const beforeSnapshot =
    typeof entry.metadataDiff === "undefined"
      ? cloneMetadataValue(metadataStore[metadataSymbol], true)
      : undefined;
  try {
    if (
      typeof entry.propertyKey !== "undefined" &&
      typeof entry.descriptorSnapshot === "undefined" &&
      entry.target
    ) {
      const currentDescriptor = Object.getOwnPropertyDescriptor(
        entry.target,
        entry.propertyKey
      );
      entry.descriptorWasOwn = Object.prototype.hasOwnProperty.call(
        entry.target,
        entry.propertyKey
      );
      entry.descriptorSnapshot = currentDescriptor
        ? { ...currentDescriptor }
        : undefined;
    }
    const overridesForCall = entry.argsFactory
      ? entry.argsFactory()
      : cloneArgsOverrides(entry.argsOverride);
    const descriptorResult = entry.callback(flavour, overridesForCall)(
      entry.target,
      entry.propertyKey as string | symbol,
      entry.descriptor as TypedPropertyDescriptor<any>
    );

    if (
      typeof entry.propertyKey !== "undefined" &&
      descriptorResult &&
      entry.target
    ) {
      Object.defineProperty(
        entry.target,
        entry.propertyKey,
        descriptorResult as PropertyDescriptor
      );
    }
    if (
      typeof entry.propertyKey !== "undefined" &&
      typeof entry.descriptor === "undefined"
    ) {
      // Ensure property metadata is always registered for member decorators.
      prop()(entry.owner ?? entry.target, entry.propertyKey);
    }
    if (typeof entry.metadataDiff === "undefined") {
      const afterSnapshot = cloneMetadataValue(
        metadataStore[metadataSymbol],
        true
      );
      entry.metadataDiff = diffMetadataBuckets(
        beforeSnapshot as Record<string | symbol, any> | undefined,
        afterSnapshot as Record<string | symbol, any> | undefined
      );
    }
  } catch (error) {
    console.error(
      `Error resolving pending decorator for ${
        entry.owner?.name || "anonymous"
      }.${String(entry.propertyKey)}`,
      error
    );
  }
}

/**
 * @description Marks an owner as having pending decoration.
 * @summary Resets the resolved flag, initializes the state flavour to the host default when unset, and stores pending state under the decoration metadata key.
 * @param {DecorationHost} host Decoration host providing the default flavour.
 * @param {any} owner Target owner to mark; ignored when falsy.
 * @returns {void}
 * @function markPending
 * @memberOf module:decoration
 */
export function markPending(host: DecorationHost, owner: any): void {
  if (!owner) return;
  const state = getTargetState(owner);
  state.resolved = false;
  if (!state.flavour) state.flavour = host.defaultFlavour;
  Metadata.set(owner, DecorationKeys.DECORATION, DecorationState.PENDING);
}

/**
 * @description Assigns and resolves the default flavour for an owner.
 * @summary Associates the owner with the host default flavour through `assignFlavour`, then asks the host flavour resolver for a resolved flavour. When a non-default flavour resolves, pending decorators are applied for the canonical owner with that flavour; otherwise the owner is marked pending. Resolver errors are ignored.
 * @param {DecorationHost} host Decoration host providing resolvers and default flavour.
 * @param {any} owner Target owner to initialize; ignored when falsy.
 * @returns {void}
 * @function ensureDefaultFlavour
 * @memberOf module:decoration
 */
export function ensureDefaultFlavour(
  host: DecorationHost,
  owner: any
): void {
  if (!owner) return;
  const canonical = assignFlavour(
    owner,
    host.defaultFlavour,
    host.defaultFlavour
  );
  let resolved: string | undefined;
  try {
    resolved = host.flavourResolver
      ? host.flavourResolver(canonical)
      : undefined;
  } catch {
    resolved = undefined;
  }
  if (resolved && resolved !== host.defaultFlavour) {
    resolvePendingDecoratorsFor(host, canonical, resolved);
  } else {
    markPending(host, canonical);
  }
}

/**
 * @description Schedules a microtask to resolve pending decorators with the default flavour.
 * @summary Queues a single microtask per owner when resolution is not already scheduled, resolved, or in progress; the microtask clears the scheduled flag and resolves pending decorators when still unresolved.
 * @param {DecorationHost} host Decoration host used for resolution.
 * @param {any} owner Target owner requiring deferred resolution; ignored when falsy.
 * @returns {void}
 * @function scheduleDefaultResolve
 * @memberOf module:decoration
 */
export function scheduleDefaultResolve(
  host: DecorationHost,
  owner: any
): void {
  if (!owner) return;
  const state = getTargetState(owner);
  if (state.resolveScheduled || state.resolved || state.applying) return;
  state.resolveScheduled = true;
  Promise.resolve().then(() => {
    state.resolveScheduled = false;
    if (!state.resolved) {
      resolvePendingDecoratorsFor(host, owner);
    }
  });
}

/**
 * @description Registers a pending decorator entry for an owner and decides when to apply it.
 * @summary Creates a unique pending entry with cloned argument overrides and a lazy args factory, then registers it on the owner's state. When direct application is active the entry is applied immediately; an existing applying pass applies it inline; a custom flavour resolver that resolves a non-default flavour triggers eager resolution; otherwise default resolution is scheduled in a microtask.
 * @param {DecorationHost} host Decoration host providing resolvers, defaults, and caches.
 * @param {any} owner Owner model whose pending state tracks the decorator.
 * @param {any} target Decorator target (class or prototype).
 * @param {function(string, Record<number, any[]>): PropertyDecorator|MethodDecorator} callback Factory receiving the resolved flavour and optional argument overrides and returning the decorator to apply.
 * @param {string|symbol} [propertyKey] Optional member key for property or method decorators.
 * @param {TypedPropertyDescriptor<any>|number} [descriptor] Optional property descriptor or parameter index.
 * @param {Record<number, any[]>} [argsOverride] Optional decorator argument overrides keyed by decorator index.
 * @param {string} [definitionKey] Optional decoration key used for flavour override cache lookups.
 * @returns {string} Unique registration key for the pending entry.
 * @throws {Error} When `owner` is falsy.
 * @function registerPendingDecorator
 * @memberOf module:decoration
 */
export function registerPendingDecorator(
  host: DecorationHost,
  owner: any,
  target: any,
  callback: (
    flavour: string,
    overrides?: Record<number, any[]>
  ) => PropertyDecorator | MethodDecorator,
  propertyKey?: string | symbol,
  descriptor?: TypedPropertyDescriptor<any> | number,
  argsOverride?: Record<number, any[]>,
  definitionKey?: string
): string {
  const key = `${
    owner?.name || "anonymous"
  }:${String(propertyKey || "class")}:${Date.now()}:${Math.random()}`;

  const state = getTargetState(owner);
  const argsOverrideClone = cloneArgsOverrides(argsOverride);
  const entry: PendingDecorator = {
    owner,
    target,
    propertyKey,
    descriptor,
    callback,
    argsOverride: argsOverrideClone,
    argsFactory: () => cloneArgsOverrides(argsOverrideClone),
    key,
    definitionKey,
  };

  const applyImmediately = () => {
    const flavourToUse =
      state.flavour ||
      Metadata.get(owner, DecorationKeys.FLAVOUR) ||
      host.defaultFlavour;
    applyPendingEntry(host, entry, flavourToUse);
    entry.lastAppliedPass = state.passId;
    entry.lastAppliedFlavour = flavourToUse;
    return flavourToUse;
  };

  const registerEntry = () => {
    state.pending.push(entry);
    return entry;
  };

  if (state.directApply) {
    registerEntry();
    const flavourToUse = applyImmediately();
    state.appliedCount = state.pending.length;
    state.flavour = flavourToUse;
    Metadata.set(owner, DecorationKeys.DECORATION, true);
    return key;
  }

  registerEntry();

  if (state.applying) {
    applyImmediately();
    return key;
  }

  if (host.flavourResolver !== host.defaultResolver) {
    try {
      const eagerFlavour = host.flavourResolver(owner);
      if (eagerFlavour && eagerFlavour !== host.defaultFlavour) {
        resolvePendingDecoratorsFor(host, owner, eagerFlavour);
        return key;
      }
    } catch {
      // Ignore resolver errors during eager resolution attempts.
    }
  }

  scheduleDefaultResolve(host, owner);
  return key;
}

/**
 * @description Resolves and applies pending decorators for a target.
 * @summary Determines the owner from a constructor, instance, or target object, derives the flavour from an explicit value, state, metadata, or host default, and applies queued decorators. When finalizing (explicit non-default flavour or directApply) it re-applies entries whose flavour-specific definition overrides the default, reverting previous metadata diffs and restoring property descriptors first; otherwise it applies newly queued entries incrementally. Marks decoration as complete and records the resolved flavour and pass bookkeeping. Re-entrant calls while applying are ignored.
 * @param {DecorationHost} host Decoration host providing defaults and resolver configuration.
 * @param {any} target Target class, instance, or owner whose pending decorators should be resolved.
 * @param {string} [flavour] Optional explicit flavour that forces finalization when non-default.
 * @returns {void}
 * @function resolvePendingDecoratorsFor
 * @mermaid
 * sequenceDiagram
 *   autonumber
 *   participant C as Caller
 *   participant R as resolvePendingDecoratorsFor
 *   participant S as TargetDecorationState
 *   participant E as PendingDecorator
 *   participant M as Metadata
 *   C->>+R: (host, target, flavour)
 *   R->>S: derive owner and read state
 *   S-->>R: pending entries and flags
 *   alt applying already
 *     R-->>-C: return
 *   end
 *   R->>R: resolve flavour and check work
 *   R->>S: increment passId and mark applying
 *   alt finalizing pass
 *     loop each pending entry
 *       alt entry not applied yet
 *         R->>+E: applyPendingEntry(entry, flavour)
 *         E-->>-R: applied
 *       else entry needs flavour override
 *         R->>+E: revertMetadataDiff(owner, metadataDiff)
 *         E-->>-R: reverted
 *         R->>+E: restorePropertyDescriptor(entry)
 *         E-->>-R: restored
 *         R->>+E: applyPendingEntry(entry, flavour)
 *         E-->>-R: reapplied
 *       end
 *     end
 *   else incremental pass
 *     loop entries from applied cursor
 *       R->>+E: applyPendingEntry(entry, flavour)
 *       E-->>-R: applied
 *     end
 *   end
 *   R->>S: update resolved flags and appliedCount
 *   R->>+M: set decoration state true
 *   M-->>-R: stored
 *   R-->>-C: void
 * @memberOf module:decoration
 */
export function resolvePendingDecoratorsFor(
  host: DecorationHost,
  target: any,
  flavour?: string
): void {
  const owner =
    typeof target === "function" ? target : target?.constructor || target;
  if (!owner) return;
  const state = getTargetState(owner);
  state.resolveScheduled = false;
  if (!state.pending.length && !flavour) return;

  const resolvedFlavour =
    flavour ||
    state.flavour ||
    Metadata.get(owner, DecorationKeys.FLAVOUR) ||
    host.defaultFlavour;

  if (state.applying) return;

  const cursor = state.appliedCount || 0;
  if (
    !flavour &&
    state.lastAppliedFlavour === resolvedFlavour &&
    cursor >= state.pending.length
  ) {
    return;
  }

  const shouldFinalize =
    Boolean(flavour && flavour !== host.defaultFlavour) || state.directApply;
  if (!state.pending.length) return;

  const currentPass = (state.passId || 0) + 1;
  state.passId = currentPass;
  state.applying = true;
  try {
    if (shouldFinalize) {
      for (const entry of state.pending) {
        if (!entry) continue;
        if (entry.lastAppliedPass === currentPass) continue;
        const hasOverride = shouldOverrideEntry(host, entry, resolvedFlavour);
        const hasBeenApplied =
          typeof entry.metadataDiff !== "undefined" ||
          typeof entry.descriptorSnapshot !== "undefined";
        if (!hasBeenApplied) {
          applyPendingEntry(host, entry, resolvedFlavour);
          entry.lastAppliedPass = currentPass;
          entry.lastAppliedFlavour = resolvedFlavour;
          continue;
        }
        if (entry.lastAppliedFlavour === resolvedFlavour || !hasOverride) {
          entry.lastAppliedPass = currentPass;
          continue;
        }
        if (entry.metadataDiff?.length) {
          revertMetadataDiff(entry.owner, entry.metadataDiff);
        }
        restorePropertyDescriptor(entry);
        applyPendingEntry(host, entry, resolvedFlavour);
        entry.lastAppliedPass = currentPass;
        entry.lastAppliedFlavour = resolvedFlavour;
      }
    } else {
      let index = cursor;
      while (index < state.pending.length) {
        const entry = state.pending[index++];
        if (!entry) continue;
        if (entry.lastAppliedPass === currentPass) continue;
        applyPendingEntry(host, entry, resolvedFlavour);
        entry.lastAppliedPass = currentPass;
        entry.lastAppliedFlavour = resolvedFlavour;
      }
      state.appliedCount = state.pending.length;
    }
  } finally {
    state.applying = false;
  }

  state.flavour = resolvedFlavour;
  state.resolved = true;
  state.lastAppliedFlavour = resolvedFlavour;
  if (shouldFinalize) {
    state.appliedCount = state.pending.length;
    if (resolvedFlavour !== host.defaultFlavour) {
      state.directApply = true;
    }
  }

  Metadata.set(owner, DecorationKeys.DECORATION, true);
}

/**
 * @description Finalizes pending decorators for a target.
 * @summary Public entry point used by `Decoration.finalize`; delegates directly to {@link resolvePendingDecoratorsFor}, forwarding the optional flavour so a non-default flavour forces re-application of overridden decorators.
 * @param {DecorationHost} host Decoration host used for resolution.
 * @param {any} target Target class, instance, or owner to finalize.
 * @param {string} [flavour] Optional flavour forcing finalization.
 * @returns {void}
 * @function finalizePendingDecorators
 * @memberOf module:decoration
 */
export function finalizePendingDecorators(
  host: DecorationHost,
  target: any,
  flavour?: string
): void {
  resolvePendingDecoratorsFor(host, target, flavour);
}

/**
 * @description Determines whether a pending entry has flavour-specific decorator overrides.
 * @summary Returns `false` when the entry has no definition key, targets the default flavour, or its cached definition has no decorators or extras for the requested flavour. Returns `true` when the flavour bucket differs from the default flavour bucket or no default bucket exists.
 * @param {DecorationHost} host Decoration host exposing the decorator cache.
 * @param {PendingDecorator} entry Pending decorator entry to inspect.
 * @param {string} flavour Flavour being resolved.
 * @returns {boolean} True when the flavour-specific definition should override the default.
 * @function shouldOverrideEntry
 * @memberOf module:decoration
 */
export function shouldOverrideEntry(
  host: DecorationHost,
  entry: PendingDecorator,
  flavour: string
): boolean {
  if (!entry.definitionKey) return false;
  if (flavour === host.defaultFlavour) return false;
  const cache = host.decorators[entry.definitionKey];
  if (!cache) return false;
  const flavourBucket = cache[flavour];
  if (!flavourBucket) return false;
  const defaultBucket = cache[host.defaultFlavour];
  const hasDecorators =
    flavourBucket.decorators && flavourBucket.decorators.size > 0;
  const hasExtras =
    flavourBucket.extras instanceof Set && flavourBucket.extras.size > 0;
  if (!hasDecorators && !hasExtras) return false;
  if (!defaultBucket) return true;
  const decoratorsMatch =
    !hasDecorators || flavourBucket.decorators === defaultBucket.decorators;
  const extrasMatch =
    !hasExtras || flavourBucket.extras === defaultBucket.extras;
  return !(decoratorsMatch && extrasMatch);
}

/**
 * @description Restores the property descriptor captured before a pending decorator ran.
 * @summary No-ops when the entry has no property key, no target, or no descriptor ownership snapshot. When the target originally owned the property it re-defines the captured descriptor (or deletes the property if none existed); otherwise it removes any own property added during application and re-defines the inherited snapshot when present.
 * @param {PendingDecorator} entry Pending decorator entry whose descriptor should be restored.
 * @returns {void}
 * @function restorePropertyDescriptor
 * @memberOf module:decoration
 */
export function restorePropertyDescriptor(entry: PendingDecorator): void {
  if (!entry || typeof entry.propertyKey === "undefined") return;
  const target = entry.target;
  if (!target || typeof entry.descriptorWasOwn === "undefined") return;
  const propertyKey = entry.propertyKey;
  const snapshot = entry.descriptorSnapshot;
  if (entry.descriptorWasOwn) {
    if (snapshot) {
      Object.defineProperty(target, propertyKey, snapshot);
    } else {
      delete (target as Record<string | symbol, any>)[propertyKey as any];
    }
  } else {
    delete (target as Record<string | symbol, any>)[propertyKey as any];
    if (snapshot) {
      Object.defineProperty(target, propertyKey, snapshot);
    }
  }
}
