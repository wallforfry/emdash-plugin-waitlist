import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { TURNSTILE_SCRIPT_URL } from "../../src/astro/form-model.js";
import { SUBSCRIBE_FIELDS } from "../../src/core/subscribe-form.js";
import { formatMessage, resolveMessages, type MessageKey } from "../../src/messages/index.js";
import {
  databaseFile,
  FIXTURE_DIR,
  TURNSTILE_ACCEPTED_TOKEN,
  TURNSTILE_REJECTED_TOKEN,
  TURNSTILE_TEST,
} from "./fixture-env.js";
import {
  ADMIN_PAGE,
  address,
  csvRow,
  EMDASH_REQUEST,
  exportedCsv,
  linksOfOnlyMail,
  mailsTo,
  openAdminSession,
  ROUTES,
  stubTurnstile,
} from "./helpers.js";

type Locale = "en" | "fr";

const SITE_NAME = "Fixture";
const HOME: Readonly<Record<Locale, string>> = { en: "/", fr: "/fr/" };
const SITE_STYLESHEET = "/waitlist-test.css";
/** The value `fixtures/site/public/waitlist-test.css` gives `--waitlist-accent`. */
const SITE_ACCENT = "rgb(0, 128, 0)";

const copy = (locale: Locale) => {
  const messages = resolveMessages(locale, {});
  return (key: MessageKey): string => formatMessage(messages[key], { siteName: SITE_NAME });
};

test.beforeEach(({ page }) => stubTurnstile(page, TURNSTILE_ACCEPTED_TOKEN));

const signUp = async (page: Page, email: string, locale: Locale): Promise<void> => {
  const text = copy(locale);
  await page.goto(HOME[locale]);
  await page.getByLabel(text("form.emailLabel")).fill(email);
  await page.getByRole("checkbox", { name: text("form.consent") }).check();
  await page.getByRole("button", { name: text("form.submit") }).click();
};

/** Same-origin form posts, as a browser sends them, without following the redirect. */
const postForm = (request: APIRequestContext, baseURL: string | undefined, path: string, form: Record<string, string>) =>
  request.post(path, { form, maxRedirects: 0, headers: { origin: baseURL ?? "" } });

const subscribeForm = (email: string, locale: Locale): Record<string, string> => ({
  [SUBSCRIBE_FIELDS.email]: email,
  [SUBSCRIBE_FIELDS.consent]: "on",
  [SUBSCRIBE_FIELDS.locale]: locale,
  [SUBSCRIBE_FIELDS.returnTo]: `${HOME[locale]}#waitlist`,
  [SUBSCRIBE_FIELDS.turnstile]: TURNSTILE_ACCEPTED_TOKEN,
});

const without = (form: Readonly<Record<string, string>>, field: string): Record<string, string> =>
  Object.fromEntries(Object.entries(form).filter(([name]) => name !== field));

const tokenOf = (link: string): string => new URL(link).searchParams.get("t") ?? "";

/** Subscribes and confirms through the plugin routes, leaving the browser free. */
const subscribeAndConfirm = async (request: APIRequestContext, baseURL: string | undefined, email: string) => {
  expect((await postForm(request, baseURL, ROUTES.subscribe, subscribeForm(email, "en"))).status()).toBe(303);
  const links = await linksOfOnlyMail(request, email);
  const confirmed = await postForm(request, baseURL, ROUTES.confirm, { token: tokenOf(links.confirm), locale: "en" });
  expect(confirmed.headers()["location"]).toBe("/waitlist/done?r=confirmed&l=en");
  return links;
};

test.describe("sign-up form", () => {
  test("renders one form, a hidden honeypot and the Turnstile widget", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("form")).toHaveCount(1);
    const honeypot = page.locator(`[aria-hidden="true"] input[name="${SUBSCRIBE_FIELDS.honeypot}"]`);
    await expect(honeypot).toHaveCount(1);
    await expect(honeypot).toHaveAttribute("tabindex", "-1");
    await expect(honeypot).not.toBeInViewport();
    await expect(page.locator(`script[src="${TURNSTILE_SCRIPT_URL}"]`)).toHaveCount(1);
    await expect(page.locator(".cf-turnstile")).toHaveAttribute("data-sitekey", TURNSTILE_TEST.siteKey);
  });

  test("a second sign-up with the same address is silent", async ({ page, request }) => {
    const email = address("twice");
    const text = copy("en");
    await signUp(page, email, "en");
    await expect(page.getByRole("status")).toHaveText(text("form.success"));
    await signUp(page, email, "en");
    await expect(page.getByRole("status")).toHaveText(text("form.success"));
    expect(await mailsTo(request, email)).toHaveLength(1);
  });

  test("an unticked consent box blocks the submission in the browser", async ({ page }) => {
    const text = copy("en");
    await page.goto("/");
    await page.getByLabel(text("form.emailLabel")).fill(address("unticked"));
    await page.getByRole("button", { name: text("form.submit") }).click();
    const consent = page.getByRole("checkbox", { name: text("form.consent") });
    expect(await consent.evaluate((box: HTMLInputElement) => box.validity.valueMissing)).toBe(true);
    expect(new URL(page.url()).search).toBe("");
  });

  test("a post without consent is refused by the plugin", async ({ page, request, baseURL }) => {
    const form = without(subscribeForm(address("no-consent"), "en"), SUBSCRIBE_FIELDS.consent);
    const response = await postForm(request, baseURL, ROUTES.subscribe, form);
    expect(response.headers()["location"]).toBe("/?waitlist=error&field=consent#waitlist");
    await page.goto(response.headers()["location"] ?? "");
    await expect(page.getByRole("alert")).toHaveText(copy("en")("form.error.consent"));
  });

  test("a post without a Turnstile token is refused", async ({ page, request, baseURL }) => {
    const email = address("no-token");
    const form = without(subscribeForm(email, "en"), SUBSCRIBE_FIELDS.turnstile);
    const response = await postForm(request, baseURL, ROUTES.subscribe, form);
    expect(response.status()).toBe(303);
    expect(response.headers()["location"]).toBe("/?waitlist=error&field=captcha#waitlist");
    await page.goto(response.headers()["location"] ?? "");
    await expect(page.getByRole("alert")).toHaveText(copy("en")("form.error.captcha"));
    expect(await mailsTo(request, email)).toHaveLength(0);
  });

  test("a token refused by siteverify shows the captcha error", async ({ page, request }) => {
    const email = address("refused");
    await page.unrouteAll();
    await stubTurnstile(page, TURNSTILE_REJECTED_TOKEN);
    await signUp(page, email, "en");
    await expect(page).toHaveURL(/\?waitlist=error&field=captcha#waitlist$/);
    await expect(page.getByRole("alert")).toHaveText(copy("en")("form.error.captcha"));
    expect(await mailsTo(request, email)).toHaveLength(0);
  });
});

test.describe("double opt-in", () => {
  for (const locale of ["en", "fr"] as const) {
    test(`in ${locale}: GET pages change nothing, the confirm button confirms, the unsubscribe button deletes`, async ({
      page,
      request,
    }) => {
      const email = address(`optin-${locale}`);
      const text = copy(locale);
      await signUp(page, email, locale);
      await expect(page).toHaveURL(new RegExp(`${HOME[locale]}\\?waitlist=ok#waitlist$`));
      await expect(page.getByRole("status")).toHaveText(text("form.success"));

      expect((await mailsTo(request, email)).map((mail) => mail.subject)).toEqual([text("email.subject")]);
      const links = await linksOfOnlyMail(request, email);

      await page.goto(links.confirm);
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(page.getByRole("heading", { name: text("confirm.title") })).toBeVisible();
      expect(csvRow(await exportedCsv(request), email)).toBeUndefined();

      await page.getByRole("button", { name: text("confirm.button") }).click();
      await expect(page).toHaveURL(new RegExp(`/waitlist/done\\?r=confirmed&l=${locale}$`));
      await expect(page.getByRole("status")).toHaveText(text("done.confirmed"));
      expect(csvRow(await exportedCsv(request), email)?.split(",").at(-1)).toBe(links.unsubscribe);

      await page.goto(links.unsubscribe);
      await expect(page.getByRole("heading", { name: text("unsubscribe.title") })).toBeVisible();
      expect(csvRow(await exportedCsv(request), email)).toBeDefined();

      await page.getByRole("button", { name: text("unsubscribe.button") }).click();
      await expect(page.getByRole("status")).toHaveText(text("done.unsubscribed"));
      expect(csvRow(await exportedCsv(request), email)).toBeUndefined();
    });
  }

  test("the plugin routes answer 303 with the outcome in Location", async ({ request, baseURL }) => {
    const email = address("locations");
    const subscribed = await postForm(request, baseURL, ROUTES.subscribe, subscribeForm(email, "en"));
    expect(subscribed.status()).toBe(303);
    expect(subscribed.headers()["location"]).toBe("/?waitlist=ok#waitlist");

    const links = await linksOfOnlyMail(request, email);
    const confirmed = await postForm(request, baseURL, ROUTES.confirm, { token: tokenOf(links.confirm), locale: "en" });
    expect(confirmed.status()).toBe(303);
    expect(confirmed.headers()["location"]).toBe("/waitlist/done?r=confirmed&l=en");

    const unsubscribed = await postForm(request, baseURL, ROUTES.unsubscribe, {
      token: tokenOf(links.unsubscribe),
      locale: "fr",
    });
    expect(unsubscribed.status()).toBe(303);
    expect(unsubscribed.headers()["location"]).toBe("/waitlist/done?r=unsubscribed&l=fr");
    expect(csvRow(await exportedCsv(request), email)).toBeUndefined();
  });

  test("a garbage confirm token ends on the invalid link page", async ({ page }) => {
    const text = copy("en");
    await page.goto("/waitlist/confirm?t=garbage&l=en");
    await page.getByRole("button", { name: text("confirm.button") }).click();
    await expect(page).toHaveURL(/\/waitlist\/done\?r=invalid&l=en$/);
    await expect(page.getByRole("status")).toHaveText(text("done.invalid"));
  });
});

test.describe("injected pages", () => {
  for (const path of ["/waitlist/confirm?t=x&l=en", "/waitlist/unsubscribe?t=x&l=en", "/waitlist/done?r=confirmed&l=en"]) {
    test(`${new URL(path, "http://host").pathname} is uncached, keeps its referrer same-origin and links the site stylesheet last`, async ({
      page,
    }) => {
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      expect(response?.headers()["cache-control"]).toBe("no-store");
      expect(response?.headers()["referrer-policy"]).toBe("same-origin");
      await expect(page.locator('meta[name="referrer"]')).toHaveAttribute("content", "same-origin");
      const stylesheet = page.locator(`head link[rel="stylesheet"][href="${SITE_STYLESHEET}"]`);
      await expect(stylesheet).toHaveCount(1);
      const linkedAfterDefaults = await stylesheet.evaluate(
        (link) => (document.querySelector("head style")?.compareDocumentPosition(link) ?? 0) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
      expect(linkedAfterDefaults).not.toBe(0);
      await expect(page.locator(".waitlist-button")).toHaveCSS("background-color", SITE_ACCENT);
    });
  }
});

test.describe("export and import", () => {
  test("refuse anonymous callers and bad signatures", async ({ playwright, baseURL }) => {
    const anonymous = await playwright.request.newContext({ baseURL: baseURL ?? "" });
    expect((await anonymous.get(ROUTES.export)).status()).toBe(401);
    expect((await anonymous.post(ROUTES.admin, { data: { type: "page_load" }, headers: EMDASH_REQUEST })).status()).toBe(
      401,
    );
    const farFuture = String(Date.now() + 60_000);
    expect((await anonymous.get(`${ROUTES.exportDownload}?exp=${farFuture}&sig=forged`)).status()).toBe(403);
    expect((await anonymous.get(ROUTES.exportDownload)).status()).toBe(403);
    await anonymous.dispose();
  });

  test("the export keeps its CSV headers through EmDash", async ({ request }) => {
    await openAdminSession(request);
    const response = await request.get(ROUTES.export, { headers: EMDASH_REQUEST });
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("text/csv; charset=utf-8");
    expect(response.headers()["content-disposition"]).toBe('attachment; filename="waitlist.csv"');
    expect(await response.text()).toMatch(/^email,locale,createdAt,confirmedAt,unsubscribeUrl\r\n/);
  });

  test("an invalid import answers 400 with its issues", async ({ request }) => {
    await openAdminSession(request);
    const response = await request.post(ROUTES.import, { data: [{ email: "not-an-address" }], headers: EMDASH_REQUEST });
    expect(response.status()).toBe(400);
    const body: unknown = await response.json();
    expect(body).toMatchObject({
      error: { code: "VALIDATION_ERROR", details: { issues: expect.arrayContaining([expect.objectContaining({ path: [0, "email"] })]) } },
    });
  });
});

test.describe("admin", () => {
  test("refuses the admin page without a session", async ({ page }) => {
    await page.goto(ADMIN_PAGE);
    await expect(page).toHaveURL(/\/_emdash\/admin\/login/);
  });

  test("lists subscribers with their status, and its CSV download holds the confirmed one", async ({
    page,
    request,
    playwright,
    baseURL,
  }) => {
    const confirmed = address("admin-confirmed");
    const pending = address("admin-pending");
    await subscribeAndConfirm(request, baseURL, confirmed);
    expect((await postForm(request, baseURL, ROUTES.subscribe, subscribeForm(pending, "en"))).status()).toBe(303);

    await openAdminSession(page.request);
    await page.goto(ADMIN_PAGE);
    const text = copy("en");
    const welcome = page.getByRole("dialog", { name: /Welcome to EmDash/ });
    await page.getByRole("heading", { name: text("admin.title") }).or(welcome).first().waitFor();
    if (await welcome.isVisible()) await welcome.getByRole("button", { name: "Close" }).click();

    await expect(page.getByRole("row", { name: new RegExp(confirmed) })).toContainText(text("admin.confirmed"));
    await expect(page.getByRole("row", { name: new RegExp(pending) })).toContainText(text("admin.pending"));

    const href = await page.getByRole("link", { name: text("admin.download") }).getAttribute("href");
    const anonymous = await playwright.request.newContext();
    const download = await anonymous.get(href ?? "");
    expect(download.status()).toBe(200);
    expect(download.headers()["content-type"]).toBe("text/csv; charset=utf-8");
    const csv = await download.text();
    expect(csvRow(csv, confirmed)).toBeDefined();
    expect(csvRow(csv, pending)).toBeUndefined();
    await anonymous.dispose();
  });

  test("schedules the purge on install", async ({ request }) => {
    // The first request boots EmDash's runtime, which runs `plugin:install`.
    expect((await request.get("/")).ok()).toBe(true);
    const database = new DatabaseSync(
      fileURLToPath(new URL(`../../${FIXTURE_DIR}/${databaseFile("e2e-site")}`, import.meta.url)),
      { readOnly: true },
    );
    const rows = database
      .prepare("SELECT task_name, schedule FROM _emdash_cron_tasks WHERE plugin_id = ?")
      .all("waitlist");
    database.close();
    expect(rows).toEqual([{ task_name: "purge", schedule: "17 3 * * *" }]);
  });
});
