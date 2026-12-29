/**
 * @description Root entry point for the decoration package.
 * @summary Re-exports the builder API, decorator helpers, metadata utilities, and shared constants so consumers can import {@link Decoration}, {@link Metadata}, {@link DecorationKeys}, {@link DefaultFlavour}, and {@link DecoratorCategories} from a single surface. Importing this entry point self-registers the package name and version through {@link Metadata.registerLibrary}; decorator categories are registered directly through {@link Metadata.registerDecorator} instead of extension packs or explicit install facades.
 * @module decoration
 */

export * from "./decoration";
export * from "./metadata";
export * from "./shared";
export * from "./constants";
export * from "./decorators";
export * from "./version";
