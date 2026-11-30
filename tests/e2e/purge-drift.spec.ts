import { expect, test } from "@playwright/test";
import { expectConfiguredSchedule, storePurgeSchedule } from "./cron-table.js";
import { PURGE_DRIFT_DATABASE } from "./fixture-env.js";
import { address, EMDASH_REQUEST, openAdminSession, postForm, ROUTES, subscribeForm } from "./helpers.js";

/**
 * Any sign-up or admin call reconciles the schedule, so these tests are the only traffic of their server and run
 * on one worker (`playwright.config.ts`): another request would restore the schedule for the route under test.
 */
const DRIFTED_SCHEDULE = "0 5 * * *";

test("a sign-up restores a purge schedule that drifted", async ({ request, baseURL }) => {
  expect((await request.get("/")).ok()).toBe(true);
  storePurgeSchedule(PURGE_DRIFT_DATABASE, DRIFTED_SCHEDULE);
  const signUp = await postForm(request, baseURL, ROUTES.subscribe, subscribeForm(address("drifted-purge"), "en"));
  expect(signUp.status()).toBe(303);
  await expectConfiguredSchedule(PURGE_DRIFT_DATABASE);
});

test("an admin page load restores a purge schedule that drifted", async ({ request }) => {
  await openAdminSession(request);
  storePurgeSchedule(PURGE_DRIFT_DATABASE, DRIFTED_SCHEDULE);
  const load = await request.post(ROUTES.admin, { data: { type: "page_load" }, headers: EMDASH_REQUEST });
  expect(load.status()).toBe(200);
  await expectConfiguredSchedule(PURGE_DRIFT_DATABASE);
});
