import { describe, expect, test } from "vitest";
import { loadPageSettings } from "../../src/astro/settings.js";

const SITE = { name: "Acme", host: "acme.test" };

const reader =
  (values: Readonly<Record<string, unknown>>, failing: readonly string[] = []) =>
  async (key: string): Promise<unknown> => {
    if (failing.includes(key)) throw new Error("PLUGIN_SETTING_DECRYPTION_FAILED");
    return values[key];
  };

describe("loadPageSettings", () => {
  test("an undecryptable Turnstile secret still counts as set, so the widget shows", async () =>
    expect((await loadPageSettings(reader({ turnstileSiteKey: "k" }, ["turnstileSecretKey"]), SITE)).turnstile).toEqual({
      siteKey: "k",
    }));

  test("the Turnstile secret value never reaches the result", async () => {
    const settings = await loadPageSettings(reader({ turnstileSiteKey: "k", turnstileSecretKey: "secret-value" }), SITE);
    expect(settings.turnstile).toEqual({ siteKey: "k" });
    expect(JSON.stringify(settings)).not.toContain("secret-value");
  });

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
    expect((await loadPageSettings(reader({}), { name: "", host: "acme.test" })).siteName).toBe("acme.test"));

  test("stored values and texts reach the result", async () => {
    const settings = await loadPageSettings(
      reader({ siteName: "Zephyr", locales: "fr,en", "messages.fr": { "form.submit": "Hop" } }),
      SITE,
    );
    expect(settings).toMatchObject({ siteName: "Zephyr", locales: ["fr", "en"], defaultLocale: "fr" });
    expect(settings.messages.fr).toEqual({ "form.submit": "Hop" });
  });

  test("a key that cannot be read falls back to its default", async () =>
    expect((await loadPageSettings(reader({ siteName: "Zephyr" }, ["siteName"]), SITE)).siteName).toBe("Acme"));
});
