import { describe, expect, test } from "vitest";
import { normalizeEmail } from "../../src/core/email-address.js";
import { parseSubscribeForm, safeReturnPath, type FormEntry } from "../../src/core/subscribe-form.js";

const config = { locales: ["en", "fr"], defaultLocale: "en", turnstile: false } as const;
const form = (fields: Readonly<Record<string, string>>): readonly FormEntry[] =>
  Object.entries(fields).map(([name, value]) => ({ name, value }));
const valid = { email: "a@b.fr", consent: "on" };

describe("normalizeEmail", () => {
  test("trims and lowercases", () => expect(normalizeEmail("  Jane@Example.COM ")).toBe("jane@example.com"));
  test("accepts 254 chars, refuses 255", () => {
    const at = (length: number): string => `${"a".repeat(length - "@b.fr".length)}@b.fr`;
    expect(normalizeEmail(at(254))).not.toBeNull();
    expect(normalizeEmail(at(255))).toBeNull();
  });
  test.each(["", "not-an-address", "a b@c.fr", "a@b", "a@b.fr\r\nBcc: x@y.fr", "a,b@c.fr"])(
    "refuses %j",
    (raw) => expect(normalizeEmail(raw)).toBeNull(),
  );
});

describe("parseSubscribeForm", () => {
  test("accepts a complete form", () =>
    expect(parseSubscribeForm(form({ ...valid, locale: "fr", returnTo: "/fr/#w" }), config)).toEqual({
      ok: true,
      request: { email: "a@b.fr", locale: "fr", returnTo: "/fr/#w", anchor: "waitlist", source: "default", turnstileToken: null },
    }));
  test("normalises the address", () =>
    expect(parseSubscribeForm(form({ ...valid, email: " A@B.FR " }), config)).toMatchObject({
      ok: true,
      request: { email: "a@b.fr" },
    }));
  test("invalid address is an email error with a usable returnTo and locale", () =>
    expect(parseSubscribeForm(form({ email: "x", consent: "on", locale: "fr", returnTo: "//evil.test" }), config)).toEqual({
      ok: false,
      field: "email",
      returnTo: "/",
      locale: "fr",
      anchor: "waitlist",
    }));
  test("missing consent", () =>
    expect(parseSubscribeForm(form({ email: "a@b.fr" }), config)).toEqual({
      ok: false,
      field: "consent",
      returnTo: "/",
      locale: "en",
      anchor: "waitlist",
    }));
  test("consent must be exactly on", () =>
    expect(parseSubscribeForm(form({ email: "a@b.fr", consent: "yes" }), config)).toMatchObject({
      ok: false,
      field: "consent",
    }));
  test("turnstile on with an empty token is a captcha error", () =>
    expect(parseSubscribeForm(form(valid), { ...config, turnstile: true })).toMatchObject({
      ok: false,
      field: "captcha",
    }));
  test("turnstile on keeps the token", () =>
    expect(
      parseSubscribeForm(form({ ...valid, "cf-turnstile-response": "tok" }), { ...config, turnstile: true }),
    ).toMatchObject({ ok: true, request: { turnstileToken: "tok" } }));
  test("unknown locale falls back to the default", () =>
    expect(parseSubscribeForm(form({ ...valid, locale: "de" }), config)).toMatchObject({
      ok: true,
      request: { locale: "en" },
    }));
  test("filled honeypot is a bot", () =>
    expect(parseSubscribeForm(form({ ...valid, wl_hp_field: "http://spam" }), config)).toEqual({
      ok: false,
      field: "bot",
    }));
  test("carries the sanitised form anchor, so the redirect names the submitted form", () => {
    expect(parseSubscribeForm(form({ ...valid, wl_form: "waitlist-abc" }), config)).toMatchObject({
      ok: true,
      request: { anchor: "waitlist-abc" },
    });
    expect(parseSubscribeForm(form({ email: "x", wl_form: "w<l>" }), config)).toMatchObject({
      ok: false,
      field: "email",
      anchor: "wl",
    });
  });
  test("carries the sanitised source", () =>
    expect(parseSubscribeForm(form({ ...valid, wl_source: "=Beta 2" }), config)).toMatchObject({
      ok: true,
      request: { source: "beta2" },
    }));
  test("empty form reports the email first", () =>
    expect(parseSubscribeForm([], config)).toMatchObject({ ok: false, field: "email" }));
});

describe("safeReturnPath", () => {
  test.each([
    undefined,
    "",
    "//evil.test",
    "https://evil.test/",
    "/\\evil.test",
    "javascript:alert(1)",
    "evil",
    "/a\\b",
    "/a\nb",
    "/a\rb",
    "/a\u0000b",
    "/a\u007fb",
    "/a\tb",
    "/caf\u00e9",
    "/a\u2028b",
    `/${"a".repeat(2048)}`,
  ])("collapses %j to the root", (raw) => expect(safeReturnPath(raw)).toBe("/"));
  test.each(["/", "/fr/?a=1#waitlist", "/blog/post", "/caf%C3%A9", `/${"a".repeat(2047)}`])("keeps %s", (raw) =>
    expect(safeReturnPath(raw)).toBe(raw),
  );
});
