import { expect, test } from "@playwright/test";
import { TURNSTILE_SCRIPT_URL } from "../../src/astro/form-model.js";
import { address, copy, csvRow, exportedCsv, linksOfOnlyMail } from "./helpers.js";

const text = copy("en");

test("signs up and confirms without JavaScript when Turnstile is off", async ({ page, request }) => {
  const email = address("no-js");
  await page.goto("/");
  await expect(page.locator(`script[src="${TURNSTILE_SCRIPT_URL}"]`)).toHaveCount(0);
  await expect(page.locator(".cf-turnstile")).toHaveCount(0);

  await page.getByLabel(text("form.emailLabel")).fill(email);
  await page.getByRole("checkbox", { name: text("form.consent") }).check();
  await page.getByRole("button", { name: text("form.submit") }).click();
  await expect(page).toHaveURL(/\/\?waitlist=ok#waitlist$/);
  await expect(page.getByRole("status")).toHaveText(text("form.success"));

  await page.goto((await linksOfOnlyMail(request, email)).confirm);
  await page.getByRole("button", { name: text("confirm.button") }).click();
  await expect(page.getByRole("status")).toHaveText(text("done.confirmed"));
  expect(csvRow(await exportedCsv(request), email)).toBeDefined();
});
