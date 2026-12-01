import { describe, expect, test } from "vitest";
import { adminLocale, bundledLocale, isLocaleTag, servedLocale, siteLanguages } from "../../src/core/locales.js";

const served = { locales: ["en", "fr"], defaultLocale: "fr" } as const;

describe("servedLocale", () => {
  test("keeps a served locale", () => expect(servedLocale("en", served)).toBe("en"));
  test("matches without regard to case, and answers the configured spelling", () =>
    expect(servedLocale("PT-br", { locales: ["en", "pt-BR"], defaultLocale: "en" })).toBe("pt-BR"));
  test.each(["de", "", null, undefined])("falls back to the default for %j", (requested) =>
    expect(servedLocale(requested, served)).toBe("fr"));
});

describe("isLocaleTag", () => {
  test.each(["en", "fr", "fr-CA", "pt-BR", "zh-Hant-TW", "ast"])("accepts %s", (tag) => expect(isLocaleTag(tag)).toBe(true));
  test.each(["", "e", "english", "fr_CA", "fr-", "../x", "en fr", 3, null])("refuses %j", (tag) => expect(isLocaleTag(tag)).toBe(false));
});

describe("siteLanguages", () => {
  test("with i18n, the visitor languages are the configured ones, and so is the default", () =>
    expect(siteLanguages({ i18n: { locales: ["en", "fr", "de"], defaultLocale: "fr" }, siteLocale: "en" })).toEqual({
      locales: ["en", "fr", "de"],
      defaultLocale: "fr",
    }));

  test("with i18n, an invalid or repeated tag is dropped, and a default outside the list falls to the first", () =>
    expect(siteLanguages({ i18n: { locales: ["de", "bad tag", "DE", "it"], defaultLocale: "es" }, siteLocale: "en" })).toEqual({
      locales: ["de", "it"],
      defaultLocale: "de",
    }));

  test("without i18n, there is one language: the site locale, normalized", () =>
    expect(siteLanguages({ i18n: null, siteLocale: " fr-ca " })).toEqual({ locales: ["fr-CA"], defaultLocale: "fr-CA" }));

  test.each([undefined, null, "", "not a tag"])("without i18n nor a usable site locale (%j), the language is English", (siteLocale) =>
    expect(siteLanguages({ i18n: null, siteLocale })).toEqual({ locales: ["en"], defaultLocale: "en" }));

  test("an i18n config without one usable tag counts as none", () =>
    expect(siteLanguages({ i18n: { locales: ["?"], defaultLocale: "?" }, siteLocale: "de" })).toEqual({
      locales: ["de"],
      defaultLocale: "de",
    }));
});

describe("bundledLocale and adminLocale", () => {
  test.each([
    ["en", "en"],
    ["en-GB", "en"],
    ["fr", "fr"],
    ["fr-CA", "fr"],
    ["FR-ch", "fr"],
  ])("%s reads the bundled %s copy", (tag, bundled) => expect(bundledLocale(tag)).toBe(bundled));

  test.each(["de", "pt-BR", "", null, undefined])("%j has no bundled copy", (tag) => expect(bundledLocale(tag)).toBeUndefined());

  test.each([
    ["fr-CA", "fr"],
    ["fr", "fr"],
    ["de", "en"],
    [undefined, "en"],
  ])("the admin page for %j is in %s", (uiLocale, expected) => expect(adminLocale(uiLocale)).toBe(expected));
});
