import { describe, expect, test } from "vitest";
import { resolveOptions } from "../../src/options.js";

describe("resolveOptions", () => {
  test("fills every default", () =>
    expect(resolveOptions({ siteName: "Acme" })).toEqual({
      siteName: "Acme",
      locales: ["en", "fr"],
      defaultLocale: "en",
      messages: {},
      pendingTtlDays: 7,
      turnstile: false,
      basePath: "/waitlist",
      purgeSchedule: "17 3 * * *",
    }));
  test("the default locale follows the first locale when omitted", () =>
    expect(resolveOptions({ siteName: "Acme", locales: ["fr"] }).defaultLocale).toBe("fr"));
  test("the result survives JSON.stringify unchanged", () => {
    const options = resolveOptions({ siteName: "Acme", replyTo: " Hi@Example.com ", turnstile: { siteKey: "k" } });
    expect(JSON.parse(JSON.stringify(options))).toEqual(options);
    expect(options.replyTo).toBe("hi@example.com");
  });
  test("missing siteName throws and names it", () => expect(() => resolveOptions({})).toThrow(/siteName/));
  test("a non-object throws", () => expect(() => resolveOptions(undefined)).toThrow(/Invalid waitlist options/));
  test("defaultLocale outside locales throws", () =>
    expect(() => resolveOptions({ siteName: "A", locales: ["en"], defaultLocale: "fr" })).toThrow(/defaultLocale/));
  test("basePath without leading slash or with trailing slash throws", () => {
    expect(() => resolveOptions({ siteName: "A", basePath: "waitlist/" })).toThrow(/basePath/);
    expect(() => resolveOptions({ siteName: "A", basePath: "/waitlist/" })).toThrow(/basePath/);
    expect(() => resolveOptions({ siteName: "A", basePath: "/" })).toThrow(/basePath/);
  });
  test("pendingTtlDays must be an integer from 1 to 90", () =>
    [0, 91, 1.5].forEach((pendingTtlDays) =>
      expect(() => resolveOptions({ siteName: "A", pendingTtlDays })).toThrow(/pendingTtlDays/),
    ));
  test("replyTo must be an e-mail address", () =>
    expect(() => resolveOptions({ siteName: "A", replyTo: "nope" })).toThrow(/replyTo/));
  test("purgeSchedule must have five fields", () =>
    expect(() => resolveOptions({ siteName: "A", purgeSchedule: "* * *" })).toThrow(/purgeSchedule/));
  test("an unknown message key throws", () =>
    expect(() => resolveOptions({ siteName: "A", messages: { en: { bogus: "x" } } })).toThrow(/messages/));
  test("every invalid field is listed in one error", () =>
    expect(() => resolveOptions({ pendingTtlDays: 0, basePath: "x" })).toThrow(
      /siteName[\s\S]*pendingTtlDays[\s\S]*basePath/,
    ));
});
