import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { databaseFile, FIXTURE_DIR } from "./fixture-env.js";
import {
  ADMIN_PAGE,
  address,
  copy,
  csvRow,
  EMDASH_REQUEST,
  openAdminSession,
  postForm,
  ROUTES,
  subscribeAndConfirm,
  subscribeForm,
} from "./helpers.js";

/** `LIST_PAGE_SIZE` of `src/core/subscribers.ts`: one full page of newer rows pushes ours to the next one. */
const ADMIN_PAGE_SIZE = 25;
const MAX_PAGES = 20;
/** The table's pagination button, rendered by `@emdash-cms/blocks`. */
const LOAD_MORE = "Load more";

/** Imports confirmed rows newer than any sign-up so far, so the rows under test cannot be on the first page. */
const importNewerRows = async (request: APIRequestContext, count: number): Promise<void> => {
  const later = new Date(Date.now() + 60_000).toISOString();
  const rows = Array.from({ length: count }, (_, index) => ({
    email: address(`filler-${index}`),
    locale: "en",
    createdAt: later,
    confirmedAt: later,
  }));
  await openAdminSession(request);
  const response = await request.post(ROUTES.import, { data: rows, headers: EMDASH_REQUEST });
  expect(response.status()).toBe(200);
};

const isAdminPageLoad = (url: string, method: string): boolean =>
  method === "POST" && new URL(url).pathname === ROUTES.admin;

/** Pages through the subscribers table, newest first, until the row of `email` shows; other workers keep adding rows. */
const revealRow = async (page: Page, email: string, pagesLeft = MAX_PAGES): Promise<Locator> => {
  const row = page.getByRole("row", { name: email });
  if ((await row.count()) > 0) return row;
  if (pagesLeft === 0) throw new Error(`${email} not found in ${MAX_PAGES} admin pages`);
  const firstRow = page.getByRole("row").nth(1);
  const shown = await firstRow.textContent();
  const loaded = page.waitForResponse((response) => isAdminPageLoad(response.url(), response.request().method()));
  await page.getByRole("button", { name: LOAD_MORE }).click();
  await loaded;
  await expect(firstRow).not.toHaveText(shown ?? "");
  return revealRow(page, email, pagesLeft - 1);
};

/**
 * Every load of the admin evaluates the dev server's pre-bundled EmDash admin, 17 MB of unminified script followed
 * by a 37 MB inline source map, which no warm-up caches: about 3 s on an idle laptop, 8 s on a GitHub runner.
 */
const ADMIN_RENDER_TIMEOUT = 30_000;

const openAdminPage = async (page: Page): Promise<void> => {
  await page.goto(ADMIN_PAGE);
  await expect(page.getByRole("heading", { name: copy("en")("admin.title") })).toBeVisible({
    timeout: ADMIN_RENDER_TIMEOUT,
  });
  await expect(page.getByRole("row").nth(1)).toBeVisible();
};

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
  // Two admin loads, each allowed `ADMIN_RENDER_TIMEOUT`, would not fit the default 30 s test budget.
  test.slow();
  const text = copy("en");
  const confirmed = address("admin-confirmed");
  const pending = address("admin-pending");
  await subscribeAndConfirm(request, baseURL, confirmed);
  expect((await postForm(request, baseURL, ROUTES.subscribe, subscribeForm(pending, "en"))).status()).toBe(303);
  await importNewerRows(request, ADMIN_PAGE_SIZE);

  await openAdminSession(page.request);
  await openAdminPage(page);
  await expect(page.getByRole("row", { name: confirmed })).toHaveCount(0);
  await expect(await revealRow(page, confirmed)).toContainText(text("admin.confirmed"));
  await openAdminPage(page);
  await expect(await revealRow(page, pending)).toContainText(text("admin.pending"));

  const href = await page.getByRole("link", { name: text("admin.download") }).getAttribute("href");
  if (href === null) throw new Error("The download link has no href");
  const anonymous = await playwright.request.newContext();
  const download = await anonymous.get(href);
  expect(download.status()).toBe(200);
  expect(download.headers()["content-type"]).toBe("text/csv; charset=utf-8");
  const csv = await download.text();
  expect(csvRow(csv, confirmed)).toBeDefined();
  expect(csvRow(csv, pending)).toBeUndefined();
  await anonymous.dispose();
});

/** `purgeSchedule` resolved from `fixtures/site/astro.config.mjs`, which leaves the default. */
const CONFIGURED_SCHEDULE = "17 3 * * *";
const DRIFTED_SCHEDULE = "0 5 * * *";
/** Covers the server's own writes to the database, which SQLite serialises. */
const BUSY_TIMEOUT_MS = 5_000;

const PURGE_TASK = { plugin: "waitlist", task: "purge" } as const;

// EmDash exposes no cron API: these read and write its internal `_emdash_cron_tasks` table, and break if that changes.
const openSiteDatabase = (readOnly: boolean): DatabaseSync =>
  new DatabaseSync(fileURLToPath(new URL(`../../${FIXTURE_DIR}/${databaseFile("e2e-site")}`, import.meta.url)), {
    readOnly,
    timeout: BUSY_TIMEOUT_MS,
  });

const storedPurgeSchedule = (): unknown => {
  const database = openSiteDatabase(true);
  const row = database
    .prepare("SELECT schedule FROM _emdash_cron_tasks WHERE plugin_id = ? AND task_name = ?")
    .get(PURGE_TASK.plugin, PURGE_TASK.task);
  database.close();
  return row;
};

const storePurgeSchedule = (schedule: string): void => {
  const database = openSiteDatabase(false);
  const { changes } = database
    .prepare("UPDATE _emdash_cron_tasks SET schedule = ? WHERE plugin_id = ? AND task_name = ?")
    .run(schedule, PURGE_TASK.plugin, PURGE_TASK.task);
  database.close();
  expect(changes).toBe(1);
};

/**
 * Other workers drift the shared schedule too, each one reconciling it right after; polling waits out a drift
 * of theirs, and still fails when nothing reconciles one.
 */
const expectConfiguredSchedule = () =>
  expect.poll(storedPurgeSchedule).toEqual({ schedule: CONFIGURED_SCHEDULE });

test("schedules the purge on install", async ({ request }) => {
  // The first request boots EmDash's runtime, which runs `plugin:install`.
  expect((await request.get("/")).ok()).toBe(true);
  await expectConfiguredSchedule();
});

test("a sign-up restores a purge schedule that drifted", async ({ request, baseURL }) => {
  expect((await request.get("/")).ok()).toBe(true);
  storePurgeSchedule(DRIFTED_SCHEDULE);
  const signUp = await postForm(request, baseURL, ROUTES.subscribe, subscribeForm(address("drifted-purge"), "en"));
  expect(signUp.status()).toBe(303);
  await expectConfiguredSchedule();
});

test("an admin page load restores a purge schedule that drifted", async ({ request }) => {
  await openAdminSession(request);
  storePurgeSchedule(DRIFTED_SCHEDULE);
  const load = await request.post(ROUTES.admin, { data: { type: "page_load" }, headers: EMDASH_REQUEST });
  expect(load.status()).toBe(200);
  await expectConfiguredSchedule();
});
