import pkg from "../package.json" with { type: "json" };

const readVersion = (manifest: unknown): string => {
  if (typeof manifest === "object" && manifest !== null && "version" in manifest && typeof manifest.version === "string") {
    return manifest.version;
  }
  throw new Error("package.json has no version");
};

export const VERSION = readVersion(pkg);
