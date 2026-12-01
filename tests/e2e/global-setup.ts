import { chromium, request } from "@playwright/test";
import { SERVERS, type FixtureServer } from "./fixture-env.js";
import { ADMIN_PAGE, copy, EMDASH_REQUEST, putSettings, seededSettings } from "./helpers.js";

/**
 * Finishes EmDash's setup, which creates the dev administrator (two concurrent calls on a fresh database race),
 * marks its welcome dialog as seen, so the admin pages open without it, and seeds the plugin settings.
 */
const prepareServer = async (server: FixtureServer): Promise<void> => {
  const context = await request.newContext({ baseURL: `http://localhost:${server.port}` });
  const statuses = [
    (await context.get("/_emdash/api/setup/dev-bypass?redirect=/")).status(),
    (await context.get("/_emdash/api/auth/dev-bypass")).status(),
    (await context.post("/_emdash/api/auth/me", { data: { action: "dismissWelcome" }, headers: EMDASH_REQUEST })).status(),
  ];
  if (statuses.some((status) => status !== 200)) {
    throw new Error(`EmDash setup failed on port ${server.port}: ${statuses.join(", ")}`);
  }
  await putSettings(context, seededSettings(server));
  await context.dispose();
};

/** The dev server compiles EmDash's admin bundle on its first visit, which takes longer than any test should wait. */
const warmUpAdmin = async ({ port }: FixtureServer): Promise<void> => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ baseURL: `http://localhost:${port}` });
  await context.request.get("/_emdash/api/auth/dev-bypass");
  const page = await context.newPage();
  await page.goto(ADMIN_PAGE);
  await page.getByRole("heading", { name: copy("en")("admin.title") }).waitFor({ timeout: 120_000 });
  await browser.close();
};

export default async function prepareServers(): Promise<void> {
  await Promise.all(Object.values(SERVERS).map(prepareServer));
  await Promise.all([SERVERS.site, SERVERS.settings].map(warmUpAdmin));
}
