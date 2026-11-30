import { chromium, request } from "@playwright/test";
import { PORTS } from "./fixture-env.js";
import { ADMIN_PAGE, copy } from "./helpers.js";

const EMDASH_REQUEST = { "x-emdash-request": "1" } as const;

/**
 * Finishes EmDash's setup, which creates the dev administrator (two concurrent calls on a fresh database race),
 * and marks its welcome dialog as seen, so the admin pages open without it.
 */
const prepareServer = async (port: number): Promise<void> => {
  const context = await request.newContext({ baseURL: `http://localhost:${port}` });
  const statuses = [
    (await context.get("/_emdash/api/setup/dev-bypass?redirect=/")).status(),
    (await context.get("/_emdash/api/auth/dev-bypass")).status(),
    (await context.post("/_emdash/api/auth/me", { data: { action: "dismissWelcome" }, headers: EMDASH_REQUEST })).status(),
  ];
  await context.dispose();
  if (statuses.some((status) => status !== 200)) {
    throw new Error(`EmDash setup failed on port ${port}: ${statuses.join(", ")}`);
  }
};

/** The dev server compiles EmDash's admin bundle on its first visit, which takes longer than any test should wait. */
const warmUpAdmin = async (port: number): Promise<void> => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ baseURL: `http://localhost:${port}` });
  await context.request.get("/_emdash/api/auth/dev-bypass");
  const page = await context.newPage();
  await page.goto(ADMIN_PAGE);
  await page.getByRole("heading", { name: copy("en")("admin.title") }).waitFor({ timeout: 120_000 });
  await browser.close();
};

export default async function prepareServers(): Promise<void> {
  await Promise.all([PORTS.site, PORTS.noJs, PORTS.purgeDrift].map(prepareServer));
  await warmUpAdmin(PORTS.site);
}
