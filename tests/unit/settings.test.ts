import { describe, expect, test } from "vitest";
import { READ_SETTING_KEYS, readRawSettings, readSettings } from "../../src/core/settings.js";
import type { RawSettings } from "../../src/core/settings.js";

const site = { name: "Acme", host: "acme.test", turnstileSecretSet: false };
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
      dropped: [],
    }));
  test("falls back to the host when the site has no name", () =>
    expect(read({}, { ...site, name: "" }).settings.siteName).toBe("acme.test"));
  test("the configured site name wins", () => expect(read({ siteName: " Mine " }).settings.siteName).toBe("Mine"));
  test("locales: the first is the default", () => {
    const { settings, dropped } = read({ locales: "fr,en" });
    expect(settings).toMatchObject({ locales: ["fr", "en"], defaultLocale: "fr" });
    expect(dropped).toEqual([]);
  });
  test.each(["de", "en,en", "en,de"])("locales %s is dropped", (locales) => {
    const { settings, dropped } = read({ locales });
    expect(settings).toMatchObject({ locales: ["en"], defaultLocale: "en" });
    expect(dropped).toEqual(["locales"]);
  });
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
    const { settings } = read({ locales: "fr,en", replyTo: "a@b.co", "messages.en": { "form.submit": "Go" } });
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
    const { raw, unreadable } = await readRawSettings(read);
    expect(raw.siteName).toBe("Acme");
    expect(Object.hasOwn(raw, "replyTo")).toBe(false);
    expect(unreadable).toEqual(["replyTo"]);
    expect(asked).toEqual([...READ_SETTING_KEYS]);
  });

  test("never asks for the Turnstile secret", () => expect(READ_SETTING_KEYS).not.toContain("turnstileSecretKey"));

  test("asks for every text language", () =>
    expect(READ_SETTING_KEYS).toEqual(expect.arrayContaining(["messages.en", "messages.fr"])));
});
