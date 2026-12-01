import { expect, test, type APIRequestContext } from "@playwright/test";
import { validateTexts } from "../../src/core/texts.js";
import { resolveMessages } from "../../src/messages/index.js";
import { refusalMessage, TEXTS_ACTION, TEXTS_PAGE } from "../../src/plugin/texts-page.js";
import {
  ADMIN_RENDER_TIMEOUT,
  address,
  copy,
  EMDASH_REQUEST,
  mailsTo,
  openAdminSession,
  putSettings,
  ROUTES,
  SITE_NAME,
  TEXTS_ADMIN_PAGE,
} from "./helpers.js";

/** Through the plugin's admin route, as the Texts page's reset button posts it. */
const resetEnglishTexts = async (request: APIRequestContext): Promise<void> => {
  await openAdminSession(request);
  const response = await request.post(ROUTES.admin, {
    data: { type: "block_action", action_id: TEXTS_ACTION.reset, value: "en", page: TEXTS_PAGE },
    headers: EMDASH_REQUEST,
  });
  expect(response.status()).toBe(200);
};

/** The tests share one server, so each leaves the seeded settings and the bundled texts behind it. */
test.afterEach(async ({ request }) => {
  await putSettings(request, { siteName: SITE_NAME });
  await resetEnglishTexts(request);
});

test("a site name saved through the settings API shows in the next form and mail, with no restart", async ({
  page,
  request,
}) => {
  const siteName = `Renamed ${test.info().repeatEachIndex}`;
  const text = copy("en", siteName);
  const email = address("renamed");
  await putSettings(request, { siteName });

  await page.goto("/");
  const consent = page.getByRole("checkbox", { name: text("form.consent") });
  expect(text("form.consent")).toContain(siteName);
  await page.getByLabel(text("form.emailLabel")).fill(email);
  await consent.check();
  await page.getByRole("button", { name: text("form.submit") }).click();
  await expect(page.getByRole("status")).toHaveText(text("form.success"));

  const subjects = (await mailsTo(request, email)).map((mail) => mail.subject);
  expect(subjects).toEqual([text("email.subject")]);
  expect(subjects[0]).toContain(siteName);
});

const bodyRefusal = (body: string): string => {
  const validated = validateTexts({ "email.body": body });
  if (validated.ok) throw new Error(`${body} is a valid mail body`);
  return refusalMessage(resolveMessages("en", undefined), "en", validated);
};

test("the Texts page saves a button label, and refuses a mail body without its links", async ({ page }) => {
  // One admin load allowed `ADMIN_RENDER_TIMEOUT`, then a page of the site, would not fit the default 30 s budget.
  test.slow();
  const admin = copy("en");
  const label = `Join the list ${test.info().repeatEachIndex}`;
  const body = "A body without its links";

  await openAdminSession(page.request);
  await page.goto(TEXTS_ADMIN_PAGE);
  await expect(page.getByRole("heading", { name: admin("admin.texts.title"), exact: true })).toBeVisible({
    timeout: ADMIN_RENDER_TIMEOUT,
  });
  await page.getByLabel(admin("admin.texts.label.form.submit")).fill(label);
  await page.getByRole("button", { name: admin("admin.texts.save") }).click();
  await expect(page.getByText(admin("admin.texts.saved"))).toBeVisible();

  await page.getByLabel(admin("admin.texts.label.email.body")).fill(body);
  await page.getByRole("button", { name: admin("admin.texts.save") }).click();
  await expect(page.getByText(bodyRefusal(body))).toBeVisible();

  await page.goto("/");
  await expect(page.getByRole("button", { name: label })).toBeVisible();
});
