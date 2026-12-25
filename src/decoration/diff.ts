import { Metadata } from "../metadata/Metadata";
import { DecorationKeys } from "../constants";
import { cloneMetadataValue, isPlainObject } from "../metadata/value";

/**
 * @description Describes a single metadata mutation recorded for rollback.
 * @summary Captures the metadata path that changed, whether a previous value existed, and a deep copy of that previous value so pending decorator re-application can restore the bucket.
 * @typedef MetadataDiffEntry
 * @property {Array.<string|symbol>} path Segments identifying the changed metadata entry.
 * @property {any} previousValue Deep copy of the value that existed before the change, or `undefined` when the entry was newly added.
 * @property {boolean} existed Whether the entry existed before the change; `false` marks an addition to delete on revert.
 * @memberOf module:decoration
 */
export type MetadataDiffEntry = {
  path: (string | symbol)[];
  previousValue: any;
  existed: boolean;
};

/**
 * @description Diffs two metadata buckets into revertible entries.
 * @summary Recursively compares own keys (string and symbol) of the before and after buckets, emitting entries for removals, additions, and changed values. Added plain objects are expanded into leaf entries marked as non-existent, while removed or changed leaves snapshot the previous value. Unchanged values emit no entry.
 * @param {Record<string|symbol, any>} [before] Metadata bucket before the mutation.
 * @param {Record<string|symbol, any>} [after] Metadata bucket after the mutation.
 * @param {Array.<string|symbol>} [basePath=[]] Base path prepended to emitted entries; used internally for recursion.
 * @param {MetadataDiffEntry[]} [result=[]] Accumulator collecting diff entries; used internally for recursion.
 * @returns {MetadataDiffEntry[]} Collected diff entries describing how to revert the mutation.
 * @function diffMetadataBuckets
 * @mermaid
 * sequenceDiagram
 *   autonumber
 *   participant C as Caller
 *   participant D as diffMetadataBuckets
 *   participant B as Buckets
 *   C->>+D: (before, after, basePath, result)
 *   D->>+B: collect own keys from before and after
 *   B-->>-D: keys
 *   loop each key
 *     alt key only in before
 *       D->>+B: clone previous value
 *       B-->>-D: snapshot
 *       D->>D: push removal entry
 *     else key only in after
 *       alt value is plain object
 *         D->>+D: recurse(undefined, value, path)
 *         D-->>-D: entries
 *       else leaf addition
 *         D->>D: push addition entry
 *       end
 *     else both values are plain objects
 *       D->>+D: recurse(prevValue, nextValue, path)
 *       D-->>-D: entries
 *     else values differ
 *       D->>+B: clone previous value
 *       B-->>-D: snapshot
 *       D->>D: push changed entry
 *     end
 *   end
 *   D-->>-C: result
 * @memberOf module:decoration
 */
export function diffMetadataBuckets(
  before?: Record<string | symbol, any>,
  after?: Record<string | symbol, any>,
  basePath: (string | symbol)[] = [],
  result: MetadataDiffEntry[] = []
): MetadataDiffEntry[] {
  const keys = new Set<PropertyKey>([
    ...(before ? Reflect.ownKeys(before) : []),
    ...(after ? Reflect.ownKeys(after) : []),
  ]);
  keys.forEach((key) => {
    const prevExists = before
      ? Object.prototype.hasOwnProperty.call(before, key as any)
      : false;
    const nextExists = after
      ? Object.prototype.hasOwnProperty.call(after, key as any)
      : false;
    const prevValue = prevExists ? before?.[key as any] : undefined;
    const nextValue = nextExists ? after?.[key as any] : undefined;
    if (!nextExists) {
      result.push({
        path: [...basePath, key as string | symbol],
        previousValue: cloneMetadataValue(prevValue, true),
        existed: true,
      });
      return;
    }
    if (!prevExists) {
      if (isPlainObject(nextValue)) {
        diffMetadataBuckets(
          undefined,
          nextValue as Record<string | symbol, any>,
          [...basePath, key as string | symbol],
          result
        );
        return;
      }
      result.push({
        path: [...basePath, key as string | symbol],
        previousValue: undefined,
        existed: false,
      });
      return;
    }
    if (isPlainObject(prevValue) && isPlainObject(nextValue)) {
      diffMetadataBuckets(
        prevValue as Record<string | symbol, any>,
        nextValue as Record<string | symbol, any>,
        [...basePath, key as string | symbol],
        result
      );
      return;
    }
    if (prevValue !== nextValue) {
      result.push({
        path: [...basePath, key as string | symbol],
        previousValue: cloneMetadataValue(prevValue, true),
        existed: true,
      });
    }
  });
  return result;
}

/**
 * @description Clones decorator argument overrides.
 * @summary Produces an independent copy of a numeric index to argument list map, deep-cloning object arguments (including Date, Set, and Map) while preserving primitive identities.
 * @param {Record<number, any[]>} [overrides] Argument overrides keyed by decorator index.
 * @returns {Record<number, any[]>|undefined} Deep-cloned overrides, or `undefined` when none were provided.
 * @function cloneArgsOverrides
 * @memberOf module:decoration
 */
export function cloneArgsOverrides(
  overrides?: Record<number, any[]>
): Record<number, any[]> | undefined {
  if (!overrides) return undefined;
  const clone: Record<number, any[]> = {};
  Object.keys(overrides).forEach((key) => {
    clone[key as any] = overrides[key as any].map((arg) =>
      typeof arg === "object" && arg !== null
        ? cloneMetadataValue(arg, true)
        : arg
    );
  });
  return clone;
}

/**
 * @description Looks up a nested plain-object node within a metadata bucket.
 * @summary Walks the provided path and returns the node only when every segment exists and resolves to a plain object. An empty path returns the bucket itself.
 * @param {Record<string|symbol, any>} bucket Root metadata bucket to traverse.
 * @param {Array.<string|symbol>} path Segments identifying the nested node.
 * @returns {Record<string|symbol, any>|undefined} Nested plain-object node or `undefined` when missing.
 * @function getNodeAtPath
 * @memberOf module:decoration
 */
export function getNodeAtPath(
  bucket: Record<string | symbol, any>,
  path: (string | symbol)[]
): Record<string | symbol, any> | undefined {
  let current: Record<string | symbol, any> | undefined = bucket;
  for (const segment of path) {
    if (!current || !isPlainObject(current[segment as any])) {
      return undefined;
    }
    current = current[segment as any];
  }
  return current;
}

/**
 * @description Removes empty plain-object ancestors along a metadata path.
 * @summary Walks from the deepest ancestor toward the root and deletes each plain object that has no own keys, stopping when a parent is missing, non-plain, or non-empty.
 * @param {Record<string|symbol, any>} bucket Root metadata bucket.
 * @param {Array.<string|symbol>} path Path whose ancestor nodes should be pruned.
 * @returns {void}
 * @function pruneEmptyAncestors
 * @memberOf module:decoration
 */
export function pruneEmptyAncestors(
  bucket: Record<string | symbol, any>,
  path: (string | symbol)[]
): void {
  for (let i = path.length; i > 0; i--) {
    const ancestorPath = path.slice(0, i);
    const parentPath = ancestorPath.slice(0, -1);
    const key = ancestorPath[ancestorPath.length - 1];
    const parent =
      parentPath.length === 0 ? bucket : getNodeAtPath(bucket, parentPath);
    if (!parent || !isPlainObject(parent)) break;
    const value = parent[key as any];
    if (!isPlainObject(value) || Reflect.ownKeys(value).length > 0) break;
    delete parent[key as any];
  }
}

/**
 * @description Reverts metadata bucket changes described by a diff.
 * @summary Invalidates metadata caches, then restores or deletes entries in the owner's metadata bucket according to the diff. Entries marked as non-existent are deleted and empty ancestors pruned; existing entries are restored from deep-cloned previous values. Entries targeting the `properties` bucket are skipped, and entries with empty paths are ignored.
 * @param {any} owner Target model whose metadata bucket should be reverted.
 * @param {MetadataDiffEntry[]} [diff] Diff entries previously produced by {@link diffMetadataBuckets}.
 * @returns {void}
 * @function revertMetadataDiff
 * @mermaid
 * sequenceDiagram
 *   autonumber
 *   participant C as Caller
 *   participant R as revertMetadataDiff
 *   participant M as Metadata
 *   participant B as Bucket
 *   C->>+R: (owner, diff)
 *   R->>+M: invalidate()
 *   M-->>-R: cache cleared
 *   R->>+B: locate or create owner bucket
 *   B-->>-R: bucket
 *   loop each diff entry
 *     alt properties bucket
 *       R->>R: skip entry
 *     else entry did not exist
 *       R->>+B: delete key and prune empty ancestors
 *       B-->>-R: done
 *     else entry existed
 *       R->>+B: restore cloned previousValue
 *       B-->>-R: done
 *     end
 *   end
 *   R-->>-C: void
 * @memberOf module:decoration
 */
export function revertMetadataDiff(
  owner: any,
  diff?: MetadataDiffEntry[]
): void {
  if (!diff || !diff.length) {
    return;
  }
  (Metadata as any).invalidate();
  const metadataStore = (Metadata as any)["_metadata"] as Record<
    symbol,
    Record<string | symbol, any>
  >;
  const symbol = Metadata.Symbol(owner);
  const bucket =
    metadataStore[symbol] ||
    (metadataStore[symbol] = {} as Record<string | symbol, any>);
  diff.forEach(({ path, previousValue, existed }) => {
    if (!path.length) return;
    if (path[0] === DecorationKeys.PROPERTIES) return;
    let target: Record<string | symbol, any> = bucket;
    for (let i = 0; i < path.length - 1; i++) {
      const key = path[i];
      if (!isPlainObject(target[key as any])) {
        target[key as any] = {};
      }
      target = target[key as any];
    }
    const key = path[path.length - 1];
    if (!existed) {
      delete target[key as any];
      pruneEmptyAncestors(bucket, path.slice(0, -1));
    } else {
      target[key as any] = cloneMetadataValue(previousValue, true);
    }
  });
}
