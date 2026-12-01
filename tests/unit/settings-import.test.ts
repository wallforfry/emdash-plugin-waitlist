import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createRoutes } from "../../src/plugin/routes.js";
import { createSecretSource } from "../../src/plugin/secret.js";
import { fakeSite } from "./fake-context.js";

let site: ReturnType<typeof fakeSite>;
let routes: ReturnType<typeof createRoutes>;

beforeEach(() => {
  vi.stubEnv("WAITLIST_SECRET", "");
  site = fakeSite();
  routes = createRoutes({ basePath: "/waitlist" }, createSecretSource());
});

afterEach(() => vi.unstubAllEnvs());

const importSettings = (input: unknown): Promise<unknown> => {
  const route = routes["settings-import"];
  if (route === undefined) throw new Error("no route settings-import");
  return route.handler(site.request(input));
};

const stored = (key: string): Promise<unknown> => site.request(null).settings.get(key);

const frTexts = { "form.submit": "Rejoindre", "email.subject": "Confirmez" };

describe("settings-import", () => {
  test("writes the options and the texts of a 0.1 site", async () => {
    const result = await importSettings({ siteName: "Acme", messages: { fr: frTexts } });
    expect(result).toEqual({ written: ["siteName", "messages.fr"], skipped: [], dropped: [] });
    expect(await stored("siteName")).toBe("Acme");
    expect(await stored("messages.fr")).toEqual(frTexts);
  });

  test("a second run writes nothing and says why each key was skipped", async () => {
    const input = { siteName: "Acme", messages: { fr: frTexts } };
    await importSettings(input);
    expect(await importSettings({ ...input, siteName: "Other" })).toEqual({
      written: [],
      skipped: [
        { key: "siteName", reason: "already set" },
        { key: "messages.fr", reason: "already set" },
      ],
      dropped: [],
    });
    expect(await stored("siteName")).toBe("Acme");
  });

  test("lists admin.* overrides as dropped and keeps the visitor texts", async () => {
    const result = await importSettings({ messages: { fr: { ...frTexts, "admin.title": "Liste" } } });
    expect(result).toEqual({ written: ["messages.fr"], skipped: [], dropped: ["messages.fr.admin.title"] });
    expect(await stored("messages.fr")).toEqual(frTexts);
  });

  test("drops a text key the plugin does not know and keeps the others, as the reader does", async () => {
    const result = await importSettings({ messages: { fr: { ...frTexts, "form.title": "Liste" } } });
    expect(result).toEqual({ written: ["messages.fr"], skipped: [], dropped: ["messages.fr.form.title"] });
    expect(await stored("messages.fr")).toEqual(frTexts);
  });

  test.each([
    [{ locales: ["fr"] }, "fr"],
    [{ locales: ["en", "fr"], defaultLocale: "fr" }, "fr,en"],
    [{ locales: ["en", "fr"], defaultLocale: "en" }, "en,fr"],
    [{ locales: ["fr", "en"] }, "fr,en"],
  ])("maps %j to the locales value %s", async (input, expected) => {
    await importSettings(input);
    expect(await stored("locales")).toBe(expected);
  });

  test("skips an unsupported locale combination or a default outside the list", async () => {
    const result = await importSettings({ locales: ["en", "de"] });
    expect(result).toMatchObject({ written: [], skipped: [{ key: "locales" }] });
    const outside = await importSettings({ locales: ["en"], defaultLocale: "fr" });
    expect(outside).toMatchObject({ written: [], skipped: [{ key: "locales", reason: expect.stringContaining("defaultLocale") }] });
    expect(await stored("locales")).toBeNull();
  });

  test("maps the Turnstile site key and the other options", async () => {
    const result = await importSettings({
      turnstile: { siteKey: "0x4AAA" },
      replyTo: "hello@acme.test",
      pendingTtlDays: 14,
      purgeSchedule: "0 4 * * *",
    });
    expect(result).toEqual({
      written: ["replyTo", "pendingTtlDays", "purgeSchedule", "turnstileSiteKey"],
      skipped: [],
      dropped: [],
    });
    expect(await stored("turnstileSiteKey")).toBe("0x4AAA");
  });

  test("turnstile: false writes nothing", async () => {
    expect(await importSettings({ turnstile: false })).toEqual({ written: [], skipped: [], dropped: [] });
  });

  test("writes nothing for an invalid value and goes on with the others", async () => {
    const result = await importSettings({ siteName: "Acme", pendingTtlDays: 500, replyTo: "nope" });
    expect(result).toMatchObject({ written: ["siteName"], skipped: [{ key: "replyTo" }, { key: "pendingTtlDays" }] });
    expect(await stored("pendingTtlDays")).toBeNull();
  });

  test("skips texts that validateTexts refuses, with the reason", async () => {
    const result = await importSettings({ messages: { en: { "email.body": "no links here" } } });
    expect(result).toMatchObject({ written: [], skipped: [{ key: "messages.en", reason: expect.stringContaining("missing-links") }] });
    expect(await stored("messages.en")).toBeNull();
  });

  test("drops the texts of a language the plugin does not serve", async () => {
    expect(await importSettings({ messages: { de: frTexts } })).toEqual({ written: [], skipped: [], dropped: ["messages.de"] });
  });

  test("writes the Turnstile secret through the settings access", async () => {
    const result = await importSettings({ turnstileSecretKey: "s3cret" });
    expect(result).toEqual({ written: ["turnstileSecretKey"], skipped: [], dropped: [] });
    expect(await stored("turnstileSecretKey")).toBe("s3cret");
  });

  test("reports the secret as skipped when EmDash refuses it, and imports the rest", async () => {
    const request = site.request({ siteName: "Acme", turnstileSecretKey: "s3cret" });
    const refusing = {
      ...request,
      settings: {
        ...request.settings,
        compareAndSet: async (key: string, revision: string | null, value: unknown) => {
          if (key === "turnstileSecretKey") throw new Error("EMDASH_ENCRYPTION_KEY is not set");
          return request.settings.compareAndSet(key, revision, value);
        },
      },
    };
    const route = routes["settings-import"];
    if (route === undefined) throw new Error("no route settings-import");
    expect(await route.handler(refusing)).toEqual({
      written: ["siteName"],
      skipped: [{ key: "turnstileSecretKey", reason: "EMDASH_ENCRYPTION_KEY is not set" }],
      dropped: [],
    });
  });

  test("reports any refused write as skipped, writes the others and answers 200", async () => {
    const request = site.request({ siteName: "Acme", pendingTtlDays: 3, purgeSchedule: "0 4 * * *" });
    const refusing = {
      ...request,
      settings: {
        ...request.settings,
        compareAndSet: async (key: string, revision: string | null, value: unknown) => {
          if (key === "pendingTtlDays") throw new Error("disk full");
          return request.settings.compareAndSet(key, revision, value);
        },
      },
    };
    const route = routes["settings-import"];
    if (route === undefined) throw new Error("no route settings-import");
    expect(await route.handler(refusing)).toEqual({
      written: ["siteName", "purgeSchedule"],
      skipped: [{ key: "pendingTtlDays", reason: "disk full" }],
      dropped: [],
    });
    expect(await stored("siteName")).toBe("Acme");
    expect(await stored("pendingTtlDays")).toBeNull();
  });

  test("names an empty locales list", async () => {
    expect(await importSettings({ locales: [] })).toEqual({
      written: [],
      skipped: [{ key: "locales", reason: "locales is empty" }],
      dropped: [],
    });
  });

  test("counts a key it cannot read as set, and skips it", async () => {
    site.settings.fail("siteName");
    const result = await importSettings({ siteName: "Acme", pendingTtlDays: 3 });
    expect(result).toEqual({
      written: ["pendingTtlDays"],
      skipped: [{ key: "siteName", reason: "cannot be read, left untouched" }],
      dropped: [],
    });
  });

  test("keeps a value saved in the admin between its read and its write", async () => {
    const request = site.request({ siteName: "Acme" });
    const racing = {
      ...request,
      settings: {
        ...request.settings,
        getVersioned: async <T>(key: string) => {
          const before = await request.settings.getVersioned<T>(key);
          await request.settings.set(key, "Saved in the admin");
          return before;
        },
      },
    };
    const route = routes["settings-import"];
    if (route === undefined) throw new Error("no route settings-import");
    expect(await route.handler(racing)).toEqual({
      written: [],
      skipped: [{ key: "siteName", reason: "already set" }],
      dropped: [],
    });
    expect(await stored("siteName")).toBe("Saved in the admin");
  });

  test("fills a key stored empty", async () => {
    await site.settings.access.set("siteName", "");
    expect(await importSettings({ siteName: "Acme" })).toEqual({ written: ["siteName"], skipped: [], dropped: [] });
    expect(await stored("siteName")).toBe("Acme");
  });

  test("lists unknown top-level keys as dropped, the integration's own options included", async () => {
    const result = await importSettings({ siteName: "Acme", basePath: "/list", stylesheet: "/w.css", colour: "red" });
    expect(result).toEqual({ written: ["siteName"], skipped: [], dropped: ["basePath", "stylesheet", "colour"] });
  });

  test("drops no top-level key of a full 0.1 options object", async () => {
    const result = await importSettings({
      siteName: "Acme",
      locales: ["en", "fr"],
      defaultLocale: "fr",
      messages: {},
      pendingTtlDays: 3,
      turnstile: false,
      replyTo: "hi@acme.test",
      purgeSchedule: "0 4 * * *",
      turnstileSecretKey: "s3cret",
    });
    expect(result).toMatchObject({ dropped: [] });
  });

  test("refuses a body that is not an object", async () => {
    await expect(importSettings([1])).rejects.toMatchObject({ code: "VALIDATION_ERROR", status: 400 });
    await expect(importSettings("x")).rejects.toMatchObject({ code: "VALIDATION_ERROR", status: 400 });
  });

  test("needs no signing secret", async () => {
    expect(await importSettings({})).toEqual({ written: [], skipped: [], dropped: [] });
  });
});
