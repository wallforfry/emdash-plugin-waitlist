import { describe, expect, test } from "vitest";
import { en } from "../../src/messages/en.js";
import { fr } from "../../src/messages/fr.js";
import {
  saveSection,
  sectionKeys,
  sectionOf,
  TEXT_SECTIONS,
  validateTexts,
  VISITOR_MESSAGE_KEYS,
  withoutSection,
} from "../../src/core/texts.js";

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

describe("sections", () => {
  test("every visitor text belongs to exactly one section, in the catalog order", () => {
    expect(TEXT_SECTIONS.flatMap(sectionKeys)).toEqual(VISITOR_MESSAGE_KEYS);
    VISITOR_MESSAGE_KEYS.forEach((key) => expect(sectionOf(key)).toBeDefined());
  });
  test("the confirmation e-mail holds its subject and body", () => expect(sectionKeys("email")).toEqual(["email.subject", "email.body"]));
  test("withoutSection removes only that section's keys", () =>
    expect(withoutSection({ "form.submit": "Go", "email.subject": "Hi", "done.back": "Back" }, "form")).toEqual({
      "email.subject": "Hi",
      "done.back": "Back",
    }));
});

const BODY = "Hello {confirmUrl} {unsubscribeUrl}";

describe("saveSection", () => {
  test("writes only the values that differ from the bundled text", () =>
    expect(saveSection({}, "form", { "form.submit": "Join", "form.success": fr["form.success"] }, fr)).toEqual({
      ok: true,
      texts: { "form.submit": "Join" },
    }));

  test("an emptied field goes back to the original", () =>
    expect(saveSection({ "form.submit": "Join", "form.success": "Done" }, "form", { "form.submit": "" }, en)).toEqual({
      ok: true,
      texts: { "form.success": "Done" },
    }));

  test("a field set back to the bundled text is no longer stored", () =>
    expect(saveSection({ "form.submit": "Join" }, "form", { "form.submit": en["form.submit"] }, en)).toEqual({ ok: true, texts: {} }));

  test("leaves the other sections as they are", () =>
    expect(saveSection({ "email.subject": "Hi", "form.submit": "Old" }, "form", { "form.submit": "New" }, en)).toEqual({
      ok: true,
      texts: { "email.subject": "Hi", "form.submit": "New" },
    }));

  test("an invalid e-mail body refuses the whole section and names the field", () =>
    expect(saveSection({ "email.subject": "Hi" }, "email", { "email.subject": "New", "email.body": "No links" }, en)).toEqual({
      ok: false,
      field: "email.body",
      reason: "missing-links",
      missing: ["{confirmUrl}", "{unsubscribeUrl}"],
    }));

  test("keeps the 5000 characters limit", () =>
    expect(saveSection({}, "done", { "done.back": "x".repeat(5001) }, en)).toMatchObject({ ok: false, reason: "too-long" }));

  test("refuses a key of another section", () =>
    expect(saveSection({}, "form", { "email.body": BODY }, en)).toEqual({ ok: false, field: "email.body", reason: "unknown-key" }));

  test("refuses values that are not an object", () =>
    expect(saveSection({}, "form", null, en)).toEqual({ ok: false, field: "texts", reason: "not-an-object" }));
});
