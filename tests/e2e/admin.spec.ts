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

const openAdminPage = async (page: Page): Promise<void> => {
  await page.goto(ADMIN_PAGE);
  await expect(page.getByRole("heading", { name: copy("en")("admin.title") })).toBeVisible();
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

test("schedules the purge on install", async ({ request }) => {
  // The first request boots EmDash's runtime, which runs `plugin:install`.
  expect((await request.get("/")).ok()).toBe(true);
  // EmDash exposes no cron API: this reads its internal `_emdash_cron_tasks` table, and breaks if that changes.
  const database = new DatabaseSync(
    fileURLToPath(new URL(`../../${FIXTURE_DIR}/${databaseFile("e2e-site")}`, import.meta.url)),
    { readOnly: true },
  );
  const purge = database
    .prepare("SELECT schedule FROM _emdash_cron_tasks WHERE plugin_id = ? AND task_name = ?")
    .get("waitlist", "purge");
  database.close();
  expect(purge).toEqual({ schedule: "17 3 * * *" });
});
