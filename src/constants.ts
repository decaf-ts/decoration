import { BasicMetadata } from "./metadata/types";

/**
 * @description Default flavour identifier for the decorator system.
 * @summary Defines the fallback flavour used when no specific value is provided, ensuring consistent decorator selection across the library.
 * @type {string}
 * @const DefaultFlavour
 * @memberOf module:decoration
 */
export const DefaultFlavour = "decaf";

/**
 * @description Character used to split nested metadata keys.
 * @summary Defines the delimiter applied by the metadata store when traversing nested object paths for read and write operations.
 * @type {string}
 * @const ObjectKeySplitter
 * @memberOf module:decoration
 */
export const ObjectKeySplitter = ".";

/**
 * @description Metadata token registry for the decoration system.
 * @summary Enumerates the keys used during reflection and metadata storage for classes, properties, methods, descriptions, registered libraries, and decorator categories.
 * @enum {string}
 * @readonly
 * @const DecorationKeys
 * @memberOf module:decoration
 */
export enum DecorationKeys {
  /** @description Storage bucket for decoration-aware library registrations. */
  LIBRARIES = "libraries",
  /**
   * @description Default metadata category name for decorator registrations (`"decorators"`).
   * @summary Maps to the top-level `Symbol.for("decorators")` metadata bucket used by {@link Metadata.registerDecorator} and {@link Metadata.decorators}. Coordinates with the existing validation decorator storage, whose decorator factories are keyed under the `validation.<key>` path (for example `validation.required`) in the same bucket.
   */
  DECORATORS = "decorators",
  /** @description Storage key mirrored on constructors that holds runtime metadata. */
  REFLECT = `__${DefaultFlavour}`,
  /** @description Container of reflected property metadata for a model. */
  PROPERTIES = "properties",
  /** @description Container of reflected method metadata for a model. */
  METHODS = "methods",
  /** @description Key under which the model constructor reference is persisted. */
  CLASS = "class",
  /** @description Human-readable descriptions for classes and members. */
  DESCRIPTION = "description",
  /** @description Storage slot tracking the original constructor when overridden. */
  CONSTRUCTOR = "__original",
  /** @description Collected parameter metadata for configured decorators. */
  PARAMETERS = "parameters",
  /** @description identifies the decoration flavour. */
  FLAVOUR = "flavour",
  /** @description identifies if the model has pending decoration. */
  DECORATION = "decoration",
  /** @description Reflect metadata key for a property's design type. */
  DESIGN_TYPE = "design:type",
  /** @description Reflect metadata key for recorded constructor parameter types. */
  DESIGN_PARAMS = "design:paramtypes",
  /** @description Reflect metadata key for a method's return type. */
  DESIGN_RETURN = "design:returntype",
}

/**
 * @description Represents the lifecycle state of a decorator execution.
 * @summary Represents the lifecycle state of a decorator execution.
 * @enum {string}
 */
export enum DecorationState {
  PENDING = "pending",
  ONGOING = "ongoing",
}

/**
 * @description Category names for decorator registration in the metadata store.
 * @summary Enumerates the category names accepted by {@link Metadata.registerDecorator} and {@link Metadata.decorators}. Each category maps to a top-level metadata symbol bucket via `Symbol.for(category)`; `DECORATORS` (`"decorators"`) shares the bucket used by existing validation decorator storage under `validation.<key>`, while `MODEL_BUILDER` and `ATTRIBUTE_BUILDER` name the buckets used for builder-side decorator discovery. Registration is performed directly at import time with no extension packs or install facades.
 * @enum {string}
 * @readonly
 * @const DecoratorCategories
 * @memberOf module:decoration
 */
export enum DecoratorCategories {
  /**
   * @description Category for general decorator registrations.
   * @summary Resolves to `"decorators"` through {@link DecorationKeys.DECORATORS} and addresses the `Symbol.for("decorators")` bucket that coordinates with the existing validation decorator storage under `validation.<key>`.
   */
  DECORATORS = DecorationKeys.DECORATORS,
  /**
   * @description Category for model builder decorator registrations.
   * @summary Addresses the `Symbol.for("modelBuilder")` metadata bucket used to discover decorators registered at import time for model building.
   */
  MODEL_BUILDER = "modelBuilder",
  /**
   * @description Category for attribute builder decorator registrations.
   * @summary Addresses the `Symbol.for("attributeBuilder")` metadata bucket used to discover decorators registered at import time for attribute building.
   */
  ATTRIBUTE_BUILDER = "attributeBuilder",
}

/**
 * @description Default metadata instance.
 * @summary Provides the default metadata shape used when initialising new metadata entries for a model.
 * @type {module:decoration.BasicMetadata<any>}
 * @const DefaultMetadata
 * @memberOf module:decoration
 */
export const DefaultMetadata: BasicMetadata<any> = {
  [DecorationKeys.PROPERTIES]: [],
} as unknown as BasicMetadata<any>;
