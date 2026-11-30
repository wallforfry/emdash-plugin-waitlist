import { describe, expect, test } from "vitest";
import { resolveOptions } from "../../src/options.js";

describe("resolveOptions", () => {
  test("fills every default", () =>
    expect(resolveOptions({ siteName: "Acme" })).toEqual({
      siteName: "Acme",
      locales: ["en"],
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
  test.each(["/\\evil.test", "/a\tb", "/a%2Fb", "/caf\u00e9", "/a b", "/a?b", "/..", "/a/./b"])("basePath %j is refused", (basePath) =>
    expect(() => resolveOptions({ siteName: "A", basePath })).toThrow(/basePath/));
  test.each(["/waitlist", "/a/b-c_d.e~f", "/V2", "/.well"])("basePath %s is accepted", (basePath) =>
    expect(resolveOptions({ siteName: "A", basePath }).basePath).toBe(basePath));
  test("pendingTtlDays must be an integer from 1 to 90", () =>
    [0, 91, 1.5].forEach((pendingTtlDays) =>
      expect(() => resolveOptions({ siteName: "A", pendingTtlDays })).toThrow(/pendingTtlDays/),
    ));
  test("replyTo must be an e-mail address", () =>
    expect(() => resolveOptions({ siteName: "A", replyTo: "nope" })).toThrow(/replyTo/));
  test("stylesheet is kept when it is a same-origin path", () =>
    expect(resolveOptions({ siteName: "A", stylesheet: "/styles/waitlist.css?v=2" }).stylesheet).toBe(
      "/styles/waitlist.css?v=2",
    ));
  test("stylesheet is omitted when absent", () =>
    expect(Object.hasOwn(resolveOptions({ siteName: "A" }), "stylesheet")).toBe(false));
  test.each(["styles.css", "//cdn.test/a.css", "https://cdn.test/a.css", "/a\\b.css", "/a\nb.css", "/caf\u00e9.css", ""])(
    "stylesheet %j is refused",
    (stylesheet) => expect(() => resolveOptions({ siteName: "A", stylesheet })).toThrow(/stylesheet/),
  );
  test("purgeSchedule must have five fields", () =>
    expect(() => resolveOptions({ siteName: "A", purgeSchedule: "* * *" })).toThrow(/purgeSchedule/));
  test("an unknown message key throws", () =>
    expect(() => resolveOptions({ siteName: "A", messages: { en: { bogus: "x" } } })).toThrow(/messages/));
  test("an email.body override keeping both links is accepted", () =>
    expect(
      resolveOptions({ siteName: "A", messages: { fr: { "email.body": "Oui : {confirmUrl}\nNon : {unsubscribeUrl}" } } })
        .messages.fr?.["email.body"],
    ).toBe("Oui : {confirmUrl}\nNon : {unsubscribeUrl}"));
  test.each<[string, string, RegExp]>([
    ["en", "Hello {unsubscribeUrl}", /messages\.en\.email\.body: must contain \{confirmUrl\}$/m],
    ["fr", "Bonjour {confirmUrl}", /messages\.fr\.email\.body: must contain \{unsubscribeUrl\}$/m],
    ["en", "Hello", /messages\.en\.email\.body: must contain \{confirmUrl\} and \{unsubscribeUrl\}$/m],
  ])("an %s email.body override without a link throws and names it", (locale, body, message) =>
    expect(() => resolveOptions({ siteName: "A", messages: { [locale]: { "email.body": body } } })).toThrow(message));
  test("other overrides need no placeholder", () =>
    expect(resolveOptions({ siteName: "A", messages: { en: { "email.subject": "Hi" } } }).messages.en).toEqual({
      "email.subject": "Hi",
    }));
  test("every invalid field is listed in one error", () =>
    expect(() => resolveOptions({ pendingTtlDays: 0, basePath: "x" })).toThrow(
      /siteName[\s\S]*pendingTtlDays[\s\S]*basePath/,
    ));
});
