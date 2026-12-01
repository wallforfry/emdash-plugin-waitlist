import { describe, expect, test } from "vitest";
import { saveSettings } from "../../src/core/settings-form.js";

const DEFAULTS = { siteName: "Acme" };

const FULL = {
  siteName: "Zephyr",
  replyTo: "hello@zephyr.test",
  pendingTtlDays: 14,
  purgeSchedule: "0 4 * * 1",
  turnstileSiteKey: "site-key",
};

describe("saveSettings", () => {
  test("writes every value the owner typed", () =>
    expect(saveSettings(FULL, DEFAULTS)).toEqual({ ok: true, change: { set: FULL, remove: [] } }));

  test("trims what it writes", () =>
    expect(saveSettings({ ...FULL, siteName: "  Zephyr  " }, DEFAULTS)).toMatchObject({ change: { set: { siteName: "Zephyr" } } }));

  test("an empty, missing or default value removes its key, so the default keeps following the package", () =>
    expect(
      saveSettings({ siteName: "Acme", replyTo: "", pendingTtlDays: 7, purgeSchedule: " 17 3 * * * " }, DEFAULTS),
    ).toEqual({
      ok: true,
      change: { set: {}, remove: ["siteName", "replyTo", "pendingTtlDays", "purgeSchedule", "turnstileSiteKey"] },
    }));

  test.each([
    ["replyTo", "not an address"],
    ["pendingTtlDays", 0],
    ["pendingTtlDays", 91],
    ["pendingTtlDays", 1.5],
    ["pendingTtlDays", "14"],
    ["purgeSchedule", "* * *"],
    ["siteName", 3],
  ])("refuses %s %j with the reader's rule, and changes nothing", (field, value) =>
    expect(saveSettings({ ...FULL, [field]: value }, DEFAULTS)).toEqual({ ok: false, field }));

  test("accepts the bounds of the purge delay", () => {
    expect(saveSettings({ pendingTtlDays: 1 }, DEFAULTS)).toMatchObject({ change: { set: { pendingTtlDays: 1 } } });
    expect(saveSettings({ pendingTtlDays: 90 }, DEFAULTS)).toMatchObject({ change: { set: { pendingTtlDays: 90 } } });
  });

  test("the secret is write-only: an empty or missing field keeps it", () => {
    expect(saveSettings({ ...FULL, turnstileSecretKey: "" }, DEFAULTS)).toEqual({ ok: true, change: { set: FULL, remove: [] } });
    expect(saveSettings(FULL, DEFAULTS)).toMatchObject({ change: { set: expect.not.objectContaining({ turnstileSecretKey: expect.anything() }) } });
  });

  test("a typed secret is written, and is never removed by a save", () => {
    const saved = saveSettings({ ...FULL, turnstileSecretKey: " secret " }, DEFAULTS);
    expect(saved).toEqual({ ok: true, change: { set: { ...FULL, turnstileSecretKey: "secret" }, remove: [] } });
  });

  test("refuses a secret that is not text", () =>
    expect(saveSettings({ ...FULL, turnstileSecretKey: 3 }, DEFAULTS)).toEqual({ ok: false, field: "turnstileSecretKey" }));

  test("refuses values that are not an object", () => expect(saveSettings(null, DEFAULTS)).toEqual({ ok: false, field: "form" }));
});
