import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import type { TextSection } from "../../src/core/texts.js";
import { ACTION } from "../../src/plugin/admin/interactions.js";
import {
  ADMIN_PAGE,
  ADMIN_RENDER_TIMEOUT,
  address,
  copy,
  EMDASH_REQUEST,
  HOME,
  mailsTo,
  openAdminSession,
  putSettings,
  ROUTES,
  SITE_NAME,
  type Locale,
} from "./helpers.js";

/** Through the plugin's admin route, as a part's restore button posts it. */
const restoreTexts = async (request: APIRequestContext, locale: Locale, section: TextSection): Promise<void> => {
  await openAdminSession(request);
  const response = await request.post(ROUTES.admin, {
    data: { type: "block_action", action_id: ACTION.textsRestore, value: { locale, section }, page: "/" },
    headers: EMDASH_REQUEST,
  });
  expect(response.status()).toBe(200);
};

/** The tests share one server, so each leaves the seeded settings and the bundled texts behind it. */
test.afterEach(async ({ request }) => {
  await putSettings(request, { siteName: SITE_NAME });
  await restoreTexts(request, "en", "form");
  await restoreTexts(request, "de", "form");
});

const admin = copy("en");

/** Opens the Waitlist page on one of its tabs. */
const openTab = async (page: Page, tab: string): Promise<void> => {
  await page.goto(ADMIN_PAGE);
  await expect(page.getByRole("heading", { name: admin("admin.title"), exact: true })).toBeVisible({
    timeout: ADMIN_RENDER_TIMEOUT,
  });
  await page.getByRole("tab", { name: tab }).click();
};

const openPart = (page: Page, part: string) => page.getByRole("button", { name: part }).click();

const save = async (page: Page): Promise<void> => {
  await page.getByRole("button", { name: admin("admin.texts.save"), exact: true }).click();
};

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
  await page.getByLabel(text("form.emailLabel")).fill(email);
  await consent.check();
  await page.getByRole("button", { name: text("form.submit") }).click();
  await expect(page.getByRole("status")).toHaveText(text("form.success"));

  const subjects = (await mailsTo(request, email)).map((mail) => mail.subject);
  expect(subjects).toEqual([text("email.subject")]);
  expect(subjects[0]).toContain(siteName);
});

test("the Texts tab saves a part, the visitor form shows it, and restoring brings the original back", async ({ page }) => {
  // Two admin loads allowed `ADMIN_RENDER_TIMEOUT` each, then pages of the site, would not fit the default budget.
  test.slow();
  const label = `Join the list ${test.info().repeatEachIndex}`;
  const restore = admin("admin.texts.restore");

  await openAdminSession(page.request);
  await openTab(page, admin("admin.tab.texts"));
  await openPart(page, admin("admin.texts.section.form"));
  const button = page.getByLabel(admin("admin.texts.label.form.submit"), { exact: true });
  await expect(button).toHaveValue(copy("en")("form.submit"));
  await button.fill(label);
  await save(page);
  await expect(page.getByText(admin("admin.texts.saved"))).toBeVisible();
  await expect(page.getByLabel(admin("admin.texts.label.form.submit"), { exact: true })).toHaveValue(label);

  await page.goto(HOME.en);
  await expect(page.getByRole("button", { name: label })).toBeVisible();

  await openTab(page, admin("admin.tab.texts"));
  await openPart(page, admin("admin.texts.section.form"));
  await page.getByRole("button", { name: restore }).click();
  await page.getByRole("dialog").getByRole("button", { name: restore }).click();
  await expect(page.getByText(admin("admin.texts.restored"))).toBeVisible();
  await page.goto(HOME.en);
  await expect(page.getByRole("button", { name: copy("en")("form.submit") })).toBeVisible();
});

test("the Texts tab refuses an e-mail message without its links, naming the field", async ({ page }) => {
  test.slow();
  await openAdminSession(page.request);
  await openTab(page, admin("admin.tab.texts"));
  await openPart(page, admin("admin.texts.section.email"));
  await page.getByLabel(admin("admin.texts.label.email.body"), { exact: true }).fill("A body without its links");
  await save(page);
  await expect(page.getByText('Nothing saved: "Message" must contain {confirmUrl} and {unsubscribeUrl}.')).toBeVisible();
});

test("German starts from the English texts, and a German translation reaches the German form", async ({ page }) => {
  test.slow();
  const german = `Benachrichtigen ${test.info().repeatEachIndex}`;

  await page.goto(HOME.de);
  await expect(page.getByRole("button", { name: copy("de")("form.submit") })).toBeVisible();
  await expect(page.locator(".waitlist")).toHaveAttribute("lang", "en");

  await openAdminSession(page.request);
  await openTab(page, admin("admin.tab.texts"));
  await page.getByRole("combobox", { name: admin("admin.texts.language") }).click();
  await page.getByRole("option", { name: "German" }).click();
  await expect(page.getByText("No original texts in German")).toBeVisible();
  await openPart(page, admin("admin.texts.section.form"));
  const button = page.getByLabel(admin("admin.texts.label.form.submit"), { exact: true });
  await expect(button).toHaveValue(copy("en")("form.submit"));
  await button.fill(german);
  await save(page);
  await expect(page.getByText(admin("admin.texts.saved"))).toBeVisible();

  await page.goto(HOME.de);
  await expect(page.getByRole("button", { name: german })).toBeVisible();
  await expect(page.locator(".waitlist")).toHaveAttribute("lang", "de");
  await expect(page.getByLabel(copy("en")("form.emailLabel"))).toBeVisible();
  await page.goto(HOME.en);
  await expect(page.getByRole("button", { name: copy("en")("form.submit") })).toBeVisible();
});

test("the Settings tab saves a site name that the visitor form then shows", async ({ page }) => {
  test.slow();
  const siteName = `Typed ${test.info().repeatEachIndex}`;
  await openAdminSession(page.request);
  await openTab(page, admin("admin.tab.settings"));
  await page.getByLabel(admin("admin.settings.siteName"), { exact: true }).fill(siteName);
  await page.getByRole("button", { name: admin("admin.settings.save"), exact: true }).click();
  await expect(page.getByText(admin("admin.settings.saved"))).toBeVisible();
  await expect(page.getByLabel(admin("admin.settings.siteName"), { exact: true })).toHaveValue(siteName);

  await page.goto(HOME.en);
  await expect(page.getByRole("checkbox", { name: copy("en", siteName)("form.consent") })).toBeVisible();
});
