import { describe, expect, test } from "vitest";
import { buildConfirmationEmail } from "../../src/core/confirmation-email.js";
import { resolveMessages } from "../../src/messages/index.js";

const base = {
  to: "a@b.test",
  siteUrl: "https://example.test",
  basePath: "/waitlist",
  locale: "en",
  confirmToken: "tok-c",
  unsubscribeToken: "tok-u",
  messages: resolveMessages("en", undefined),
  siteName: "Example",
  days: 7,
} as const;

describe("buildConfirmationEmail", () => {
  const email = buildConfirmationEmail(base);

  test("is addressed to the subscriber", () => expect(email.to).toBe("a@b.test"));

  test("carries both absolute links", () => {
    expect(email.text).toContain("https://example.test/waitlist/confirm?t=tok-c&l=en");
    expect(email.text).toContain("https://example.test/waitlist/unsubscribe?t=tok-u&l=en");
  });

  test("fills the site name and validity", () => {
    expect(email.subject).toBe("Confirm your subscription to Example");
    expect(email.text).toContain("valid for 7 days");
    expect(email.text).not.toMatch(/\{\w+\}/);
  });

  test("url-encodes the token and locale", () => {
    const encoded = buildConfirmationEmail({ ...base, confirmToken: "a+b/c", unsubscribeToken: "d e", locale: "f&r" });
    expect(encoded.text).toContain("/waitlist/confirm?t=a%2Bb%2Fc&l=f%26r");
    expect(encoded.text).toContain("/waitlist/unsubscribe?t=d%20e&l=f%26r");
  });

  test("survives a siteUrl with a trailing slash", () => {
    const slashed = buildConfirmationEmail({ ...base, siteUrl: "https://example.test/" });
    expect(slashed.text).toContain("https://example.test/waitlist/confirm?t=tok-c&l=en");
    expect(slashed.text).not.toContain("test//waitlist");
  });

  test("keeps the subject on one line whatever the site name holds", () => {
    const injected = buildConfirmationEmail({ ...base, siteName: "A\r\nBcc: x@y.test" });
    expect(injected.subject).not.toMatch(/[\r\n]/);
    expect(injected.subject).toContain("A Bcc: x@y.test");
  });

  test("includes replyTo only when given", () => {
    expect("replyTo" in email).toBe(false);
    expect(buildConfirmationEmail({ ...base, replyTo: "hi@example.test" }).replyTo).toBe("hi@example.test");
  });

  test("uses the French copy", () => {
    const fr = buildConfirmationEmail({ ...base, locale: "fr", messages: resolveMessages("fr", undefined) });
    expect(fr.subject).not.toBe(email.subject);
    expect(fr.text).toContain("/waitlist/confirm?t=tok-c&l=fr");
  });

  test("has neither em dash nor middle dot", () =>
    expect(`${email.subject}${email.text}`).not.toMatch(/[\u2014\u00b7]/));
});
