import { DecorationKeys } from "../constants";
import { Metadata } from "../metadata/Metadata";
import { FlavourResolver } from "./types";

/**
 * @description Resolves the flavour for a given target based on its metadata.
 * @summary Determines the flavour using the following precedence: the target's own FLAVOUR bucket,
 * then the most‑derived inherited flavour from the constructor chain,
 * then any registered flavour for the owner (if non‑default),
 * falling back to the library's default flavour.
 * @param {object} target Target object being decorated.
 * @param {string} defaultFlavour Flavour to use when no other flavour is declared.
 * @returns {string} Resolved flavour identifier.
 * @function resolveTargetFlavour
 * @memberOf module:decoration
 */
export function resolveTargetFlavour(
  target: object,
  defaultFlavour: string
): string {
  const owner = Metadata.constr(
    typeof target === "function" ? target : (target as any)?.constructor
  );
  const meta =
    Metadata["innerGet"](Metadata.Symbol(owner), DecorationKeys.FLAVOUR) ??
    inheritedFlavour(owner);
  if (meta && meta !== defaultFlavour) return meta;
  const registered =
    typeof Metadata["registeredFlavour"] === "function"
      ? Metadata.registeredFlavour(owner)
      : undefined;
  if (registered && registered !== defaultFlavour) return registered;
  return meta ?? defaultFlavour;
}

/**
 * @description Resolves the flavour declared by any ancestor of a constructor.
 * @summary Walks the constructor inheritance chain from base to leaf and returns the flavour declared closest to the provided constructor, keeping `uses` inheritance working without reading sibling models' metadata.
 * @param {object} owner Constructor whose ancestors should be inspected.
 * @returns {string|undefined} Inherited flavour identifier, if any ancestor declared one.
 * @function inheritedFlavour
 * @memberOf module:decoration
 */
export function inheritedFlavour(owner: object): string | undefined {
  const chain: any[] =
    Metadata["collectConstructorChain"](owner as any) ?? [];
  let flavour: string | undefined;
  for (const ctor of chain) {
    const declared = Metadata["innerGet"](
      Metadata.Symbol(ctor),
      DecorationKeys.FLAVOUR
    );
    if (declared) flavour = declared;
  }
  return flavour;
}

/**
 * @description Creates a flavour resolver bound to a default flavour provider.
 * @summary Returns a FlavourResolver that delegates each target to {@link resolveTargetFlavour} using the default flavour returned by `getDefaultFlavour` at call time, so changes to the provider are reflected immediately.
 * @param {function(): string} getDefaultFlavour Function returning the default flavour identifier.
 * @returns {FlavourResolver} Flavour resolver bound to the default flavour provider.
 * @function createDefaultFlavourResolver
 * @memberOf module:decoration
 */
export function createDefaultFlavourResolver(
  getDefaultFlavour: () => string
): FlavourResolver {
  return (target: object) => resolveTargetFlavour(target, getDefaultFlavour());
}
