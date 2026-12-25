/**
 * @description Public entry point for the decoration extension registry.
 * @summary Re-exports the full extension registry from `./registry`: the
 * declarative pack APIs (`registerExtensionPack`, `ExtensionPack`,
 * `ExtensionRegistration`, `ExtensionInstallation`, `ExtensionKeyDescriptor`),
 * target binding (`registerExtensionTarget`, `ExtensionTargets`), low-level
 * installation and lookup (`defineExtension`, `DefineExtensionOptions`,
 * `resolveExtension`), and the error/types surface (`ExtensionError`,
 * `ExtensionConflictError`, `ExtensionTarget`, `ExtensionKind`,
 * `ExtensionConflictPolicy`, `ExtensionFunction`). Single-read pack
 * snapshotting with validation before mutation or disposal, reserved key and
 * target rejection, ownership-scoped idempotency, and atomic same-name
 * override semantics are enforced by the re-exported implementation so they
 * are available from the decoration package surface.
 * @module decoration/extensions
 */
export * from "./registry";
