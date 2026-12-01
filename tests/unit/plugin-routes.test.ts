import type { I18nConfig } from "emdash";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { subscriberId } from "../../src/core/tokens.js";
import { createRoutes } from "../../src/plugin/routes.js";
import { createSecretSource } from "../../src/plugin/secret.js";
import { confirmedSubscriber, fakeSite, formInput } from "./fake-context.js";

const i18n = vi.hoisted(() => {
  const state: { config: I18nConfig | null } = { config: null };
  return state;
});
vi.mock("emdash", async (original) => ({ ...(await original<typeof import("emdash")>()), getI18nConfig: () => i18n.config }));

let site: ReturnType<typeof fakeSite>;
let routes: ReturnType<typeof createRoutes>;

beforeEach(() => {
  i18n.config = null;
  site = fakeSite();
  routes = createRoutes({ basePath: "/waitlist" }, createSecretSource());
});

const call = (name: string, input: unknown, uiLocale?: string): Promise<unknown> => {
  const route = routes[name];
  if (route === undefined) throw new Error(`no route ${name}`);
  return route.handler(site.request(input, undefined, uiLocale));
};

const signUp = (email = "ada@example.test") =>
  call("subscribe", formInput({ email, consent: "on", locale: "en", returnTo: "/" }));

const property = (value: unknown, name: string): unknown =>
  typeof value === "object" && value !== null && name in value ? Reflect.get(value, name) : undefined;

const locationOf = (response: unknown): unknown => {
  const headers = property(response, "headers");
  return Array.isArray(headers) ? headers.find(([name]) => name === "location")?.[1] : undefined;
};

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

/** The page's own blocks, then those of its tab panels. */
const blocksOf = (response: unknown): readonly unknown[] => {
  const top = listOf(property(response, "blocks"));
  return [...top, ...top.flatMap((block) => listOf(property(block, "panels")).flatMap((panel) => listOf(property(panel, "blocks"))))];
};

const subscribersPanelOf = (response: unknown): readonly unknown[] => {
  const tabs = listOf(property(response, "blocks")).find((block) => property(block, "type") === "tab");
  return listOf(property(listOf(property(tabs, "panels"))[0], "blocks"));
};

const bannersOf = (response: unknown): readonly unknown[] =>
  subscribersPanelOf(response).filter((block) => property(block, "type") === "banner");

const confirmTokenOf = (text: string | undefined): string => {
  const match = /confirm\?t=([^&\s]+)/.exec(text ?? "");
  if (match?.[1] === undefined) throw new Error("no confirmation link");
  return decodeURIComponent(match[1]);
};

const errors = () => site.lines.filter((line) => line.level === "error").map((line) => line.message);

const seedSubscriber = async () => {
  const email = "old@example.test";
  await site.store.compareAndSet(subscriberId("o".repeat(32), email), null, confirmedSubscriber(email));
};

describe("settings read from the EmDash admin", () => {
  test("the sign-up mail names the site from the settings", async () => {
    await site.settings.access.set("siteName", "Zephyr");
    expect(locationOf(await signUp())).toBe("/?waitlist=ok");
    expect(site.mails[0]?.subject).toBe("Confirm your subscription to Zephyr");
  });

  test("a setting changed between two requests applies to the next one", async () => {
    await site.settings.access.set("siteName", "One");
    await signUp("a@example.test");
    await site.settings.access.set("siteName", "Two");
    await signUp("b@example.test");
    expect(site.mails.map((mail) => mail.subject)).toEqual([
      "Confirm your subscription to One",
      "Confirm your subscription to Two",
    ]);
  });

  test("an unreadable setting counts as unset and is logged once", async () => {
    site.settings.fail("siteName");
    await signUp();
    expect(site.mails[0]?.subject).toBe("Confirm your subscription to Acme");
    expect(site.lines.filter((line) => line.level === "warn" && line.message.includes("siteName"))).toHaveLength(1);
  });

  test("an invalid stored value falls back to its default and is logged", async () => {
    await site.settings.access.set("pendingTtlDays", 0);
    await signUp();
    expect(site.mails[0]?.text).toContain("7 days");
    expect(site.lines).toContainEqual({ level: "warn", message: expect.stringContaining("pendingTtlDays") });
  });
});

describe("an undecryptable Turnstile secret", () => {
  test("refuses sign-ups, yet confirmation keeps working", async () => {
    await signUp();
    const token = confirmTokenOf(site.mails[0]?.text);
    await site.settings.access.set("turnstileSiteKey", "site-key");
    site.settings.fail("turnstileSecretKey");

    expect(locationOf(await signUp("bob@example.test"))).toBe("/?waitlist=error&field=unavailable");
    expect(errors()).toEqual([
      "Waitlist sign-up refused: the Turnstile secret key cannot be decrypted (check EMDASH_ENCRYPTION_KEY)",
    ]);
    expect(locationOf(await call("confirm", formInput({ token, locale: "en" })))).toBe(
      "/waitlist/done?r=confirmed&l=en",
    );
  });
});

describe("an undecryptable Turnstile secret without a site key", () => {
  test("leaves sign-ups open, since Turnstile is off", async () => {
    site.settings.fail("turnstileSecretKey");
    expect(locationOf(await signUp())).toBe("/?waitlist=ok");
    expect(errors()).toEqual([]);
  });
});

describe("no signing secret for existing subscribers", () => {
  beforeEach(seedSubscriber);

  test("subscribe answers unavailable", async () => {
    expect(locationOf(await signUp())).toBe("/?waitlist=error&field=unavailable");
    expect(errors()[0]).toContain("No signing secret is stored");
    expect(site.mails).toEqual([]);
  });

  test("the Subscribers tab shows the reason as an error banner, in the admin's language", async () => {
    expect(bannersOf(await call("admin", { type: "page_load", page: "/" }))).toEqual([
      {
        type: "banner",
        variant: "error",
        title: "The waitlist is unavailable",
        description: expect.stringContaining("No signing secret is stored, but subscribers exist"),
      },
    ]);
    expect(bannersOf(await call("admin", { type: "page_load", page: "/" }, "fr"))).toEqual([
      {
        type: "banner",
        variant: "error",
        title: "La liste d'attente est indisponible",
        description: expect.stringContaining("Aucun secret de signature n'est enregistré"),
      },
    ]);
  });

  test("export throws UNAVAILABLE", async () =>
    expect(call("export", {})).rejects.toMatchObject({ code: "UNAVAILABLE", status: 503 }));

  test("confirm answers 503", async () =>
    expect(await call("confirm", formInput({ token: "x" }))).toMatchObject({ status: 503 }));
});

describe("a GET on a fresh store", () => {
  const storedSecret = () => site.request(null).storage["meta"]?.get("secret");

  test("export-download answers 503 and stores no secret", async () => {
    expect(await call("export-download", { e: "0", s: "x" })).toMatchObject({ status: 503 });
    expect(await storedSecret()).toBeNull();
  });

  test("export throws UNAVAILABLE and stores no secret", async () => {
    await expect(call("export", {})).rejects.toMatchObject({ code: "UNAVAILABLE", status: 503 });
    expect(await storedSecret()).toBeNull();
  });

  test("the export works once the admin page has stored the secret", async () => {
    await call("admin", { type: "page_load", page: "/" });
    expect(await storedSecret()).toMatchObject({ value: expect.any(String) });
    expect(await call("export", {})).toMatchObject({ status: 200 });
  });
});

describe("the admin page", () => {
  test("warns when a Turnstile site key has no secret key", async () => {
    await site.settings.access.set("turnstileSiteKey", "site-key");
    expect(bannersOf(await call("admin", { type: "page_load", page: "/" }))).toEqual([
      { type: "banner", variant: "alert", description: expect.stringContaining("secret key") },
    ]);
  });

  test("shows the undecryptable Turnstile secret as an error banner, worded like the log", async () => {
    await site.settings.access.set("turnstileSiteKey", "site-key");
    site.settings.fail("turnstileSecretKey");
    expect(bannersOf(await call("admin", { type: "page_load", page: "/" }))).toEqual([
      {
        type: "banner",
        variant: "error",
        title: "Sign-ups are refused",
        description: "the Turnstile secret key cannot be decrypted (check EMDASH_ENCRYPTION_KEY)",
      },
    ]);
  });

  test("words the undecryptable Turnstile secret banner in the admin's language", async () => {
    await site.settings.access.set("turnstileSiteKey", "site-key");
    site.settings.fail("turnstileSecretKey");
    expect(bannersOf(await call("admin", { type: "page_load", page: "/" }, "fr"))).toEqual([
      {
        type: "banner",
        variant: "error",
        title: "Les inscriptions sont refusées",
        description: "la clé secrète Turnstile ne peut pas être déchiffrée (vérifiez EMDASH_ENCRYPTION_KEY)",
      },
    ]);
  });

  test("shows no banner for an undecryptable Turnstile secret without a site key, since sign-ups go through", async () => {
    site.settings.fail("turnstileSecretKey");
    expect(bannersOf(await call("admin", { type: "page_load", page: "/" }))).toEqual([]);
  });

  test.each([
    ["fr", "Liste d'attente"],
    ["fr-CA", "Liste d'attente"],
    ["de", "Waitlist"],
    [undefined, "Waitlist"],
  ])("follows the admin language %s, never the site's", async (uiLocale, title) => {
    i18n.config = { locales: ["fr", "en"], defaultLocale: "fr" };
    expect(blocksOf(await call("admin", { type: "page_load", page: "/" }, uiLocale))).toContainEqual({ type: "header", text: title });
  });

  test("opens on the Subscribers tab", async () => {
    const tabs = blocksOf(await call("admin", { type: "page_load", page: "/" })).find((block) => property(block, "type") === "tab");
    expect(property(tabs, "default_tab")).toBe(0);
    expect(property(listOf(property(tabs, "panels"))[0], "label")).toBe("Subscribers");
  });
});
