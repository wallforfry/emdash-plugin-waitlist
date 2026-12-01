import { describe, expect, test } from "vitest";
import { loadPageSettings, turnstileSecretStored } from "../../src/astro/settings.js";

const SITE = {
  name: "Acme",
  host: "acme.test",
  turnstileSecretSet: false,
  languages: { locales: ["en"], defaultLocale: "en" },
};

const reader =
  (values: Readonly<Record<string, unknown>>, failing: readonly string[] = []) =>
  async (key: string): Promise<unknown> => {
    if (failing.includes(key)) throw new Error("PLUGIN_SETTING_DECRYPTION_FAILED");
    return values[key];
  };

describe("loadPageSettings", () => {
  test("never reads the Turnstile secret key", async () => {
    const asked: string[] = [];
    await loadPageSettings(async (key) => void asked.push(key), SITE);
    expect(asked).not.toContain("turnstileSecretKey");
  });

  test("a site key with a stored secret turns Turnstile on", async () =>
    expect((await loadPageSettings(reader({ turnstileSiteKey: "k" }), { ...SITE, turnstileSecretSet: true })).turnstile).toEqual({
      siteKey: "k",
    }));

  test("a site key without a secret leaves Turnstile off", async () => {
    const settings = await loadPageSettings(reader({ turnstileSiteKey: "k" }), SITE);
    expect(settings.turnstile).toBe(false);
    expect(settings.turnstileSiteKeyWithoutSecret).toBe(true);
  });

  test("nothing stored gives the defaults, named after the site", async () =>
    expect(await loadPageSettings(reader({}), SITE)).toEqual({
      siteName: "Acme",
      locales: ["en"],
      defaultLocale: "en",
      messages: {},
      pendingTtlDays: 7,
      turnstile: false,
      purgeSchedule: "17 3 * * *",
      turnstileSiteKeyWithoutSecret: false,
    }));

  test("a site without a title is named after its host", async () =>
    expect((await loadPageSettings(reader({}), { ...SITE, name: "" })).siteName).toBe("acme.test"));

  test("stored values and the texts of every site language reach the result", async () => {
    const asked: string[] = [];
    const values = { siteName: "Zephyr", "messages.fr": { "form.submit": "Hop" }, "messages.de": { "form.submit": "Los" } };
    const settings = await loadPageSettings(
      async (key) => {
        asked.push(key);
        return reader(values)(key);
      },
      { ...SITE, languages: { locales: ["fr", "de"], defaultLocale: "fr" } },
    );
    expect(settings).toMatchObject({ siteName: "Zephyr", locales: ["fr", "de"], defaultLocale: "fr" });
    expect(settings.messages).toEqual({ fr: { "form.submit": "Hop" }, de: { "form.submit": "Los" } });
    expect(asked).toEqual(expect.arrayContaining(["messages.fr", "messages.de"]));
    expect(asked).not.toContain("messages.en");
  });

  test("a key that cannot be read falls back to its default", async () =>
    expect((await loadPageSettings(reader({ siteName: "Zephyr" }, ["siteName"]), SITE)).siteName).toBe("Acme"));
});

describe("turnstileSecretStored", () => {
  const options = (row: unknown) => ({
    get: async (name: string) => (name === "plugin:waitlist:settings:turnstileSecretKey" ? row : null),
    getMany: async () => new Map<string, unknown>(),
  });

  test("an encrypted envelope counts as set, without being decrypted", async () =>
    expect(await turnstileSecretStored(options({ $emdash: "plugin-setting", v: 1, kid: "0", iv: "a", ciphertext: "b" }))).toBe(
      true,
    ));

  test.each([null, ""])("a row holding %j counts as unset", async (row) =>
    expect(await turnstileSecretStored(options(row))).toBe(false));
});
