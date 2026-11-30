import { describe, expect, test } from "vitest";
import { servedLocale } from "../../src/core/locales.js";

const served = { locales: ["en", "fr"], defaultLocale: "fr" } as const;

describe("servedLocale", () => {
  test("keeps a served locale", () => expect(servedLocale("en", served)).toBe("en"));
  test.each(["de", "", null, undefined])("falls back to the default for %j", (requested) =>
    expect(servedLocale(requested, served)).toBe("fr"));
});
