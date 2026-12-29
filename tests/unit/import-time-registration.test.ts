import "reflect-metadata";
import { Metadata, PACKAGE_NAME, VERSION } from "../../src";

describe("import-time metadata registration", () => {
  it("self-registers the decoration package on normal module import", () => {
    expect(Metadata.libraries()[PACKAGE_NAME]).toBe(VERSION);
    expect(Object.keys(Metadata.libraries())).toContain(PACKAGE_NAME);
  });

  it("self-registers the package when Metadata.ts is loaded in a fresh module registry", () => {
    let freshMetadata: typeof import("../../src/metadata/Metadata") | undefined;
    let freshVersion: typeof import("../../src/version") | undefined;

    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      freshMetadata = require("../../src/metadata/Metadata");
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      freshVersion = require("../../src/version");
    });

    const { Metadata: FreshMetadata } = freshMetadata!;
    const { PACKAGE_NAME: pkgName, VERSION: version } = freshVersion!;

    expect(FreshMetadata).not.toBe(Metadata);
    expect(FreshMetadata.libraries()).toEqual({ [pkgName]: version });
    expect(FreshMetadata.libraries()[pkgName]).toBe(version);
  });

  it("self-registers the package through the public entrypoint on a fresh module load", () => {
    let fresh: typeof import("../../src") | undefined;

    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      fresh = require("../../src");
    });

    expect(fresh!.Metadata.libraries()[fresh!.PACKAGE_NAME]).toBe(
      fresh!.VERSION
    );
    expect(
      Object.keys(fresh!.Metadata.libraries())
    ).toContain(fresh!.PACKAGE_NAME);
  });

  it("throws when the import-time registration is re-registered in a fresh module load", () => {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const freshMetadataModule = require("../../src/metadata/Metadata");
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const freshVersionModule = require("../../src/version");
      const { Metadata: FreshMetadata } = freshMetadataModule;
      const { PACKAGE_NAME: pkgName, VERSION: version } = freshVersionModule;

      expect(FreshMetadata.libraries()[pkgName]).toBe(version);
      expect(() =>
        FreshMetadata.registerLibrary(pkgName, "9.9.9")
      ).toThrow();
      expect(FreshMetadata.libraries()[pkgName]).toBe(version);
    });
  });
});
