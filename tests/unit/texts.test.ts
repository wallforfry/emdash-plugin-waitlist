import { describe, expect, test } from "vitest";
import { validateTexts, VISITOR_MESSAGE_KEYS } from "../../src/core/texts.js";

describe("validateTexts", () => {
  test("accepts a known key", () => expect(validateTexts({ "form.submit": "Go" })).toEqual({ ok: true, texts: { "form.submit": "Go" } }));
  test("removes empty values, which mean bundled text", () =>
    expect(validateTexts({ "form.submit": "", "form.success": "Thanks" })).toEqual({ ok: true, texts: { "form.success": "Thanks" } }));
  test("names an unknown key", () => {
    const result = validateTexts({ "nope.key": "x" });
    expect(result).toMatchObject({ ok: false, field: "nope.key" });
  });
  test("refuses an admin key", () => expect(validateTexts({ "admin.title": "x" })).toMatchObject({ ok: false, field: "admin.title" }));
  test("refuses a value of 5001 characters and accepts 5000", () => {
    expect(validateTexts({ "form.submit": "x".repeat(5001) })).toEqual({
      ok: false,
      field: "form.submit",
      reason: "must be at most 5000 characters",
    });
    expect(validateTexts({ "form.submit": "x".repeat(5000) }).ok).toBe(true);
  });
  test("refuses an email.body missing a link and names the field", () => {
    expect(validateTexts({ "email.body": "Hi {confirmUrl}" })).toMatchObject({ ok: false, field: "email.body" });
    expect(validateTexts({ "email.body": "Hi {unsubscribeUrl}" })).toMatchObject({ ok: false, field: "email.body" });
  });
  test("accepts an email.body holding both links", () =>
    expect(validateTexts({ "email.body": "{confirmUrl} {unsubscribeUrl}" }).ok).toBe(true));
  test("an empty email.body means bundled text", () => expect(validateTexts({ "email.body": "" })).toEqual({ ok: true, texts: {} }));
  test("refuses a non-object", () => expect(validateTexts("x")).toMatchObject({ ok: false, field: "texts" }));
  test("offers no admin key", () => expect(VISITOR_MESSAGE_KEYS.some((key) => key.startsWith("admin."))).toBe(false));
});
