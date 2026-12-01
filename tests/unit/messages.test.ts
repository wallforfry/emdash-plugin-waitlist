import { describe, expect, test } from "vitest";
import { en } from "../../src/messages/en.js";
import { fr } from "../../src/messages/fr.js";
import { MESSAGE_KEYS, formatMessage, resolveMessages, shownLocale } from "../../src/messages/index.js";

describe("bundled copy", () => {
  test("en defines every key", () => expect(Object.keys(en).sort()).toEqual([...MESSAGE_KEYS].sort()));
  test("fr defines every key", () => expect(Object.keys(fr).sort()).toEqual([...MESSAGE_KEYS].sort()));
  test("the e-mail body carries its three placeholders in both languages", () =>
    [en, fr].forEach((messages) =>
      ["{confirmUrl}", "{unsubscribeUrl}", "{days}"].forEach((placeholder) =>
        expect(messages["email.body"]).toContain(placeholder),
      ),
    ));
  test("no copy contains an em dash or a middle dot", () =>
    [...Object.values(en), ...Object.values(fr)].forEach((text) => expect(text).not.toMatch(/[\u2014\u00b7]/)));
});

describe("resolveMessages", () => {
  test("an override replaces one key only", () => {
    const messages = resolveMessages("en", { en: { "form.submit": "Join" } });
    expect(messages["form.submit"]).toBe("Join");
    expect(messages["form.success"]).toBe(en["form.success"]);
  });
  test("overrides of another locale are ignored", () =>
    expect(resolveMessages("fr", { en: { "form.submit": "Join" } })["form.submit"]).toBe(fr["form.submit"]));
  test("a language without bundled copy falls back to English", () =>
    expect(resolveMessages("de", {})).toEqual(en));
  test("a regional variant reads the copy of its language", () =>
    expect(resolveMessages("fr-CA", {})).toEqual(fr));
  test("an override applies to its exact language only", () => {
    const overrides = { "fr-CA": { "form.submit": "Allez" }, de: { "form.submit": "Los" } };
    expect(resolveMessages("fr-CA", overrides)["form.submit"]).toBe("Allez");
    expect(resolveMessages("fr", overrides)["form.submit"]).toBe(fr["form.submit"]);
    expect(resolveMessages("de", overrides)).toEqual({ ...en, "form.submit": "Los" });
  });
  test("the order is: override, bundled copy of the language, bundled English", () => {
    const messages = resolveMessages("de", { de: { "form.submit": "Los" } });
    expect([messages["form.submit"], messages["form.success"]]).toEqual(["Los", en["form.success"]]);
  });
});

describe("shownLocale", () => {
  test.each([
    ["fr", {}, "fr"],
    ["fr-CA", {}, "fr-CA"],
    ["de", {}, "en"],
    ["de", { de: { "form.submit": "Los" } }, "de"],
  ])("%s with %j is shown as %s", (locale, overrides, shown) => expect(shownLocale(locale, overrides)).toBe(shown));
});

describe("formatMessage", () => {
  test("replaces known placeholders", () =>
    expect(formatMessage("{count} of {siteName}", { count: 3, siteName: "Acme" })).toBe("3 of Acme"));
  test("leaves an unknown placeholder untouched", () =>
    expect(formatMessage("Hello {who}", {})).toBe("Hello {who}"));
  test("does not read inherited properties", () =>
    expect(formatMessage("{toString}", {})).toBe("{toString}"));
});
