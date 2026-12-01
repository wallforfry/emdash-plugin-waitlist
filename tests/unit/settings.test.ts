import { describe, expect, test } from "vitest";
import { readRawSettings, readSettingKeys, readSettings } from "../../src/core/settings.js";
import type { RawSettings } from "../../src/core/settings.js";

const site = {
  name: "Acme",
  host: "acme.test",
  turnstileSecretSet: false,
  languages: { locales: ["en"], defaultLocale: "en" },
};
const read = (raw: RawSettings, facts = site) => readSettings(raw, facts);

describe("readSettings", () => {
  test("fills every default from an empty store", () =>
    expect(read({})).toEqual({
      settings: {
        siteName: "Acme",
        locales: ["en"],
        defaultLocale: "en",
        messages: {},
        pendingTtlDays: 7,
        turnstile: false,
        purgeSchedule: "17 3 * * *",
        turnstileSiteKeyWithoutSecret: false,
      },
      stored: {},
      dropped: [],
    }));
  test("falls back to the host when the site has no name", () =>
    expect(read({}, { ...site, name: "" }).settings.siteName).toBe("acme.test"));
  test("the configured site name wins", () => expect(read({ siteName: " Mine " }).settings.siteName).toBe("Mine"));
  test("the languages are the site's, whatever is stored", () => {
    const languages = { locales: ["de", "fr"], defaultLocale: "fr" };
    const stale: Readonly<Record<string, unknown>> = { locales: "en" };
    expect(read(stale, { ...site, languages }).settings).toMatchObject({
      locales: ["de", "fr"],
      defaultLocale: "fr",
    });
  });
  test("stored keeps only the valid values actually stored", () =>
    expect(read({ siteName: " Mine ", pendingTtlDays: 0, purgeSchedule: "0 4 * * 1" }).stored).toEqual({
      siteName: "Mine",
      purgeSchedule: "0 4 * * 1",
    }));
  test("texts of any language tag are read, a key that is no language tag is not", () =>
    expect(
      read({ "messages.pt-BR": { "form.submit": "Vai" }, "messages.not a tag": { "form.submit": "x" } }).settings.messages,
    ).toEqual({ "pt-BR": { "form.submit": "Vai" } }));
  test.each(["abc", 0, 91, "14", 1.5])("pendingTtlDays %j falls back to 7", (value) => {
    const { settings, dropped } = read({ pendingTtlDays: value });
    expect(settings.pendingTtlDays).toBe(7);
    expect(dropped).toEqual(["pendingTtlDays"]);
  });
  test("pendingTtlDays accepts its bounds", () => {
    expect(read({ pendingTtlDays: 1 }).settings.pendingTtlDays).toBe(1);
    expect(read({ pendingTtlDays: 90 }).settings.pendingTtlDays).toBe(90);
  });
  test("purgeSchedule needs five fields", () => {
    expect(read({ purgeSchedule: "0 4 * * 1" }).settings.purgeSchedule).toBe("0 4 * * 1");
    const { settings, dropped } = read({ purgeSchedule: "* * *" });
    expect(settings.purgeSchedule).toBe("17 3 * * *");
    expect(dropped).toEqual(["purgeSchedule"]);
  });
  test("turnstile is on when both keys are set", () =>
    expect(read({ turnstileSiteKey: "k" }, { ...site, turnstileSecretSet: true }).settings).toMatchObject({
      turnstile: { siteKey: "k" },
      turnstileSiteKeyWithoutSecret: false,
    }));
  test("a site key without secret leaves turnstile off and flags it", () =>
    expect(read({ turnstileSiteKey: "k" }).settings).toMatchObject({
      turnstile: false,
      turnstileSiteKeyWithoutSecret: true,
    }));
  test("a secret alone is not a site key", () =>
    expect(read({}, { ...site, turnstileSecretSet: true }).settings).toMatchObject({
      turnstile: false,
      turnstileSiteKeyWithoutSecret: false,
    }));
  test("replyTo is normalised", () => expect(read({ replyTo: " Hi@Example.com " }).settings.replyTo).toBe("hi@example.com"));
  test("an invalid replyTo is dropped", () => {
    const { settings, dropped } = read({ replyTo: "nope" });
    expect(settings).not.toHaveProperty("replyTo");
    expect(dropped).toEqual(["replyTo"]);
  });
  test("valid messages are kept per language", () =>
    expect(read({ "messages.fr": { "form.submit": "Go", "form.success": "" } }).settings.messages).toEqual({
      fr: { "form.submit": "Go" },
    }));
  test("an email.body without a link drops the whole language only", () => {
    const { settings, dropped } = read({
      "messages.fr": { "form.submit": "Go", "email.body": "Hi {confirmUrl}" },
      "messages.en": { "form.submit": "Go" },
    });
    expect(settings.messages).toEqual({ en: { "form.submit": "Go" } });
    expect(dropped).toEqual(["messages.fr"]);
  });
  test("non-visitor keys are ignored and named", () => {
    const { settings, dropped } = read({ "messages.en": { "admin.title": "x", "form.submit": "Go" } });
    expect(settings.messages).toEqual({ en: { "form.submit": "Go" } });
    expect(dropped).toEqual(["messages.en.admin.title"]);
  });
  test("a non-object messages value is dropped", () => expect(read({ "messages.en": "x" }).dropped).toEqual(["messages.en"]));
  test("one bad field never drops another", () => {
    const { settings, dropped } = read({ pendingTtlDays: 0, purgeSchedule: "0 4 * * 1", replyTo: "nope" });
    expect(settings.purgeSchedule).toBe("0 4 * * 1");
    expect(dropped).toEqual(["replyTo", "pendingTtlDays"]);
  });
  test("the settings survive JSON.stringify unchanged", () => {
    const { settings } = read({ replyTo: "a@b.co", "messages.en": { "form.submit": "Go" } });
    expect(JSON.parse(JSON.stringify(settings))).toEqual(settings);
  });
});

describe("readRawSettings", () => {
  test("reads each key apart, keeps what it read and names what it could not", async () => {
    const asked: string[] = [];
    const read = async (key: string) => {
      asked.push(key);
      if (key === "replyTo") throw new Error("decryption failed");
      return key === "siteName" ? "Acme" : undefined;
    };
    const { raw, unreadable } = await readRawSettings(read, ["en"]);
    expect(raw.siteName).toBe("Acme");
    expect(Object.hasOwn(raw, "replyTo")).toBe(false);
    expect(unreadable).toEqual(["replyTo"]);
    expect(asked).toEqual([...readSettingKeys(["en"])]);
  });

  test("never asks for the Turnstile secret, nor for the removed locales setting", () =>
    ["turnstileSecretKey", "locales"].forEach((key) => expect(readSettingKeys(["en"])).not.toContain(key)));

  test("asks for the texts of every site language, and of no other", () => {
    const keys = readSettingKeys(["en", "de"]);
    expect(keys).toEqual(expect.arrayContaining(["messages.en", "messages.de"]));
    expect(keys).not.toContain("messages.fr");
  });
});
