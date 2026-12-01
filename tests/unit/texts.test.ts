import { describe, expect, test } from "vitest";
import { validateTexts, VISITOR_MESSAGE_KEYS } from "../../src/core/texts.js";

describe("validateTexts", () => {
  test("accepts a known key", () => expect(validateTexts({ "form.submit": "Go" })).toEqual({ ok: true, texts: { "form.submit": "Go" } }));
  test("removes empty values, which mean bundled text", () =>
    expect(validateTexts({ "form.submit": "", "form.success": "Thanks" })).toEqual({ ok: true, texts: { "form.success": "Thanks" } }));
  test("names an unknown key", () => {
    expect(validateTexts({ "nope.key": "x" })).toEqual({ ok: false, field: "nope.key", reason: "unknown-key" });
  });
  test("refuses an admin key", () => expect(validateTexts({ "admin.title": "x" })).toEqual({ ok: false, field: "admin.title", reason: "unknown-key" }));
  test("refuses a value of 5001 characters and accepts 5000", () => {
    expect(validateTexts({ "form.submit": "x".repeat(5001) })).toEqual({
      ok: false,
      field: "form.submit",
      reason: "too-long",
      max: 5000,
    });
    expect(validateTexts({ "form.submit": "x".repeat(5000) }).ok).toBe(true);
  });
  test("refuses an email.body missing a link and names the field", () => {
    expect(validateTexts({ "email.body": "Hi {confirmUrl}" })).toEqual({
      ok: false,
      field: "email.body",
      reason: "missing-links",
      missing: ["{unsubscribeUrl}"],
    });
    expect(validateTexts({ "email.body": "Hi" })).toMatchObject({ missing: ["{confirmUrl}", "{unsubscribeUrl}"] });
  });
  test("accepts an email.body holding both links", () =>
    expect(validateTexts({ "email.body": "{confirmUrl} {unsubscribeUrl}" }).ok).toBe(true));
  test("an empty email.body means bundled text", () => expect(validateTexts({ "email.body": "" })).toEqual({ ok: true, texts: {} }));
  test("refuses a non-object", () => {
    expect(validateTexts("x")).toEqual({ ok: false, field: "texts", reason: "not-an-object" });
    expect(validateTexts(["x"])).toEqual({ ok: false, field: "texts", reason: "not-an-object" });
  });
  test("refuses a value that is not text", () =>
    expect(validateTexts({ "form.submit": 3 })).toEqual({ ok: false, field: "form.submit", reason: "not-text" }));
  test("carries no wording in a refusal", () =>
    expect(Object.keys(validateTexts({ "email.body": "Hi" })).sort()).toEqual(["field", "missing", "ok", "reason"]));
  test("offers no admin key", () => expect(VISITOR_MESSAGE_KEYS.some((key) => key.startsWith("admin."))).toBe(false));
});
