import { describe, expect, test } from "vitest";
import { resolveOptions } from "../../src/options.js";

describe("resolveOptions", () => {
  test("fills the base path default", () => expect(resolveOptions({})).toEqual({ basePath: "/waitlist" }));
  test("the result survives JSON.stringify unchanged", () => {
    const options = resolveOptions({ basePath: "/list", stylesheet: "/waitlist.css" });
    expect(JSON.parse(JSON.stringify(options))).toEqual(options);
  });
  test("a non-object throws", () => expect(() => resolveOptions(undefined)).toThrow(/Invalid waitlist options/));
  test("an unknown key throws", () => expect(() => resolveOptions({ bogus: 1 })).toThrow(/bogus/));
  test("basePath without leading slash or with trailing slash throws", () => {
    expect(() => resolveOptions({ basePath: "waitlist/" })).toThrow(/basePath/);
    expect(() => resolveOptions({ basePath: "/waitlist/" })).toThrow(/basePath/);
    expect(() => resolveOptions({ basePath: "/" })).toThrow(/basePath/);
  });
  test.each(["/\\evil.test", "/a\tb", "/a%2Fb", "/café", "/a b", "/a?b", "/..", "/a/./b"])("basePath %j is refused", (basePath) =>
    expect(() => resolveOptions({ basePath })).toThrow(/basePath/));
  test.each(["/waitlist", "/a/b-c_d.e~f", "/V2", "/.well"])("basePath %s is accepted", (basePath) =>
    expect(resolveOptions({ basePath }).basePath).toBe(basePath));
  test("stylesheet is kept when it is a same-origin path", () =>
    expect(resolveOptions({ stylesheet: "/styles/waitlist.css?v=2" }).stylesheet).toBe("/styles/waitlist.css?v=2"));
  test("stylesheet is omitted when absent", () => expect(Object.hasOwn(resolveOptions({}), "stylesheet")).toBe(false));
  test.each(["styles.css", "//cdn.test/a.css", "https://cdn.test/a.css", "/a\\b.css", "/a\nb.css", "/café.css", ""])(
    "stylesheet %j is refused",
    (stylesheet) => expect(() => resolveOptions({ stylesheet })).toThrow(/stylesheet/),
  );
  test("every invalid field is listed in one error", () =>
    expect(() => resolveOptions({ basePath: "x", stylesheet: "y" })).toThrow(/basePath[\s\S]*stylesheet/));
});

describe("0.1 options moved out of the integration", () => {
  test.each(["siteName", "pendingTtlDays", "turnstile", "replyTo", "purgeSchedule"])(
    "%s names its settings tab",
    (key) => expect(() => resolveOptions({ [key]: "x" })).toThrow(`${key} moved to the EmDash admin (Waitlist > Settings)`),
  );
  test("messages names the Texts tab", () =>
    expect(() => resolveOptions({ messages: {} })).toThrow("messages moved to the EmDash admin (Waitlist > Texts)"));
  test.each(["locales", "defaultLocale"])("%s points to the site's i18n config", (key) =>
    expect(() => resolveOptions({ [key]: "fr" })).toThrow(
      `${key} moved to the site's Astro config (i18n.locales and i18n.defaultLocale)`,
    ));
  test("a moved key is reported with the other invalid fields", () =>
    expect(() => resolveOptions({ siteName: "Acme", basePath: "x" })).toThrow(
      /siteName moved to the EmDash admin[\s\S]*basePath/,
    ));
});
