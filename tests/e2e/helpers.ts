import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { TURNSTILE_SCRIPT_URL } from "../../src/astro/form-model.js";
import { ROUTE_PREFIX } from "../../src/core/links.js";
import { SUBSCRIBE_FIELDS } from "../../src/core/subscribe-form.js";
import { formatMessage, resolveMessages, type MessageKey } from "../../src/messages/index.js";
import { TURNSTILE_ACCEPTED_TOKEN, TURNSTILE_TEST, type FixtureServer } from "./fixture-env.js";

export const ROUTES = {
  subscribe: `${ROUTE_PREFIX}/subscribe`,
  confirm: `${ROUTE_PREFIX}/confirm`,
  unsubscribe: `${ROUTE_PREFIX}/unsubscribe`,
  export: `${ROUTE_PREFIX}/export`,
  exportDownload: `${ROUTE_PREFIX}/export-download`,
  import: `${ROUTE_PREFIX}/import`,
  admin: `${ROUTE_PREFIX}/admin`,
} as const;

export const ADMIN_PAGE = "/_emdash/admin/plugins/waitlist/";
const SETTINGS_API = "/_emdash/api/admin/plugins/waitlist/settings";

/** The fixture site's languages, from its Astro i18n config; only en and fr have bundled copy. */
export type Locale = "en" | "fr" | "de";

/** `siteName` in the settings every server is seeded with. */
export const SITE_NAME = "Fixture";
export const HOME: Readonly<Record<Locale, string>> = { en: "/", fr: "/fr/", de: "/de/" };

/** The bundled copy of `locale`, as the fixture renders it. */
export const copy = (locale: Locale, siteName = SITE_NAME) => {
  const messages = resolveMessages(locale, {});
  return (key: MessageKey): string => formatMessage(messages[key], { siteName });
};

/** EmDash refuses a state-changing API call from a script without this header. */
export const EMDASH_REQUEST = { "x-emdash-request": "1" } as const;

/** Unique per project, worker and repetition: the tests of one project share the server's database. */
export const address = (name: string): string => {
  const { project, workerIndex, repeatEachIndex } = test.info();
  return `${name}-${project.name}-${workerIndex}-${repeatEachIndex}@example.com`;
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;

/** Opens an administrator session in `request`; `global-setup.ts` has finished EmDash's setup. */
export const openAdminSession = async (request: APIRequestContext): Promise<void> => {
  expect((await request.get("/_emdash/api/auth/dev-bypass")).ok()).toBe(true);
};

/**
 * Every load of the admin evaluates the dev server's pre-bundled EmDash admin, 17 MB of unminified script followed
 * by a 37 MB inline source map, which no warm-up caches: about 3 s on an idle laptop, 8 s on a GitHub runner.
 */
export const ADMIN_RENDER_TIMEOUT = 30_000;

export type SettingValues = Readonly<Record<string, string | number | null>>;

/** Writes plugin settings through the admin settings API, as the admin's settings form does; `null` clears a key. */
export const putSettings = async (request: APIRequestContext, values: SettingValues): Promise<void> => {
  await openAdminSession(request);
  const response = await request.put(SETTINGS_API, { data: { values }, headers: EMDASH_REQUEST });
  expect(response.status(), await response.text()).toBe(200);
};

/** The settings each server starts its tests with. */
export const seededSettings = ({ turnstile }: FixtureServer): SettingValues => ({
  siteName: SITE_NAME,
  ...(turnstile ? { turnstileSiteKey: TURNSTILE_TEST.siteKey, turnstileSecretKey: TURNSTILE_TEST.secretKey } : {}),
});

export type Mail = Readonly<{ subject: string; text: string }>;

/** In development, EmDash's console provider keeps every mail sent; reading them takes an admin session. */
export const mailsTo = async (request: APIRequestContext, email: string): Promise<readonly Mail[]> => {
  await openAdminSession(request);
  const body: unknown = await (await request.get("/_emdash/api/dev/emails")).json();
  const items = isRecord(body) && isRecord(body["data"]) ? body["data"]["items"] : undefined;
  return (Array.isArray(items) ? items : []).flatMap((item: unknown) => {
    const message = isRecord(item) ? item["message"] : undefined;
    if (!isRecord(message) || message["to"] !== email) return [];
    const { subject, text } = message;
    return typeof subject === "string" && typeof text === "string" ? [{ subject, text }] : [];
  });
};

export type MailLinks = Readonly<{ confirm: string; unsubscribe: string }>;

/** The confirm and unsubscribe links of the only mail sent to `email`. */
export const linksOfOnlyMail = async (request: APIRequestContext, email: string): Promise<MailLinks> => {
  const mails = await mailsTo(request, email);
  expect(mails).toHaveLength(1);
  const links = mails[0]?.text.match(/https?:\/\/\S+/g) ?? [];
  const confirm = links.find((link) => new URL(link).pathname === "/waitlist/confirm");
  const unsubscribe = links.find((link) => new URL(link).pathname === "/waitlist/unsubscribe");
  if (confirm === undefined || unsubscribe === undefined) throw new Error(`Links missing from ${links.join(" ")}`);
  return { confirm, unsubscribe };
};

/** The export through the administrator session of `request`. */
export const exportedCsv = async (request: APIRequestContext): Promise<string> => {
  await openAdminSession(request);
  const response = await request.get(ROUTES.export, { headers: EMDASH_REQUEST });
  expect(response.status()).toBe(200);
  return response.text();
};

export const csvRow = (csv: string, email: string): string | undefined =>
  csv.split("\r\n").find((line) => line.startsWith(`${email},`));

/** Replaces the widget script: each widget gets its hidden token field and calls its callback, as after a solved challenge. */
export const stubTurnstile = (page: Page, token: string) =>
  page.route(TURNSTILE_SCRIPT_URL, (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `for (const widget of document.querySelectorAll(".cf-turnstile")) {
        const field = document.createElement("input");
        field.type = "hidden";
        field.name = "cf-turnstile-response";
        field.value = ${JSON.stringify(token)};
        widget.append(field);
        window[widget.dataset.callback]?.();
      }`,
    }),
  );

/** Same-origin form posts, as a browser sends them, without following the redirect. */
export const postForm = (
  request: APIRequestContext,
  baseURL: string | undefined,
  path: string,
  form: Readonly<Record<string, string>>,
) => request.post(path, { form: { ...form }, maxRedirects: 0, headers: { origin: baseURL ?? "" } });

export const subscribeForm = (email: string, locale: Locale): Readonly<Record<string, string>> => ({
  [SUBSCRIBE_FIELDS.email]: email,
  [SUBSCRIBE_FIELDS.consent]: "on",
  [SUBSCRIBE_FIELDS.locale]: locale,
  [SUBSCRIBE_FIELDS.returnTo]: `${HOME[locale]}#waitlist`,
  [SUBSCRIBE_FIELDS.turnstile]: TURNSTILE_ACCEPTED_TOKEN,
});

export const tokenOf = (link: string): string => new URL(link).searchParams.get("t") ?? "";

/** Subscribes and confirms through the plugin routes, leaving the browser free. */
export const subscribeAndConfirm = async (request: APIRequestContext, baseURL: string | undefined, email: string) => {
  expect((await postForm(request, baseURL, ROUTES.subscribe, subscribeForm(email, "en"))).status()).toBe(303);
  const links = await linksOfOnlyMail(request, email);
  const confirmed = await postForm(request, baseURL, ROUTES.confirm, { token: tokenOf(links.confirm), locale: "en" });
  expect(confirmed.headers()["location"]).toBe("/waitlist/done?r=confirmed&l=en");
  return links;
};
