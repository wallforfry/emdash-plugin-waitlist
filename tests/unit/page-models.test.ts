import { describe, expect, test } from "vitest";
import { formModel, TURNSTILE_SCRIPT_URL } from "../../src/astro/form-model.js";
import { donePageModel, linkPageModel, PAGE_HEADERS } from "../../src/astro/page-models.js";
import { resolveOptions } from "../../src/options.js";

const options = resolveOptions({ siteName: "Acme", locales: ["en", "fr"] });
const query = (search: string) => new URLSearchParams(search);

describe("page headers", () => {
  test("keep the token out of caches and cross-origin referrers, yet let the page post to its own origin", () =>
    expect(PAGE_HEADERS).toEqual({ "Cache-Control": "no-store", "Referrer-Policy": "same-origin" }));
});

describe("linkPageModel", () => {
  test("posts the token and locale to the plugin route", () =>
    expect(linkPageModel("confirm", query("t=abc.def&l=fr"), options)).toEqual({
      lang: "fr",
      title: "Confirmez votre inscription - Acme",
      heading: "Confirmez votre inscription",
      lead: expect.stringContaining("Acme"),
      button: expect.any(String),
      action: "/_emdash/api/plugins/waitlist/confirm",
      stylesheet: null,
      fields: [
        { name: "token", value: "abc.def" },
        { name: "locale", value: "fr" },
      ],
    }));

  test("unsubscribe targets its own route and copy", () => {
    const model = linkPageModel("unsubscribe", query("t=x&l=en"), options);
    expect(model.action).toBe("/_emdash/api/plugins/waitlist/unsubscribe");
    expect(model.heading).toBe("Unsubscribe");
    expect(model.button).toBe("Unsubscribe");
  });

  test("an unknown or missing locale falls back to the default one", () => {
    expect(linkPageModel("confirm", query("t=x&l=de"), options).lang).toBe("en");
    expect(linkPageModel("confirm", query("t=x"), options).fields).toEqual([
      { name: "token", value: "x" },
      { name: "locale", value: "en" },
    ]);
  });

  test("a missing token posts an empty one, which the plugin answers as invalid", () =>
    expect(linkPageModel("confirm", query(""), options).fields[0]).toEqual({ name: "token", value: "" }));

  test("site overrides replace the bundled copy", () =>
    expect(
      linkPageModel(
        "confirm",
        query("l=en"),
        resolveOptions({ siteName: "Acme", messages: { en: { "confirm.title": "Last step" } } }),
      ).heading,
    ).toBe("Last step"));
});

describe("site stylesheet", () => {
  const styled = resolveOptions({ siteName: "Acme", stylesheet: "/waitlist.css" });
  test("every injected page links it", () => {
    expect(linkPageModel("confirm", query(""), styled).stylesheet).toBe("/waitlist.css");
    expect(linkPageModel("unsubscribe", query(""), styled).stylesheet).toBe("/waitlist.css");
    expect(donePageModel(query(""), styled).stylesheet).toBe("/waitlist.css");
  });
});

describe("donePageModel", () => {
  test.each([
    ["confirmed", "Thank you, your address is confirmed. We will write to you about Acme."],
    ["unsubscribed", "You are unsubscribed. We will not write to you again."],
    ["expired", "This link has expired. Please sign up again to get a new one."],
    ["invalid", "This link is not valid. Please use the link from the latest email you received."],
  ])("%s has its own message", (result, message) =>
    expect(donePageModel(query(`r=${result}&l=en`), options)).toEqual({
      lang: "en",
      title: "Acme",
      message,
      back: { label: "Back to the site", href: "/" },
      stylesheet: null,
    }));

  test.each(["", "r=", "r=deleted", "r=constructor", "r=toString"])("%s reads as invalid", (search) =>
    expect(donePageModel(query(search), options).message).toBe(
      "This link is not valid. Please use the link from the latest email you received.",
    ));

  test("speaks the requested locale", () => {
    const model = donePageModel(query("r=confirmed&l=fr"), options);
    expect(model.lang).toBe("fr");
    expect(model.message).toContain("Acme");
    expect(model.back.label).not.toBe("Back to the site");
  });

  test("a locale outside the configured ones falls back to the default", () =>
    expect(donePageModel(query("r=confirmed&l=fr"), resolveOptions({ siteName: "Acme", locales: ["en"] })).lang).toBe(
      "en",
    ));
});

describe("formModel", () => {
  const url = new URL("https://acme.test/fr/pricing?waitlist=error&field=email");

  test("posts to the subscribe route with the parser's field names", () => {
    const model = formModel({ options, url: new URL("https://acme.test/") });
    expect(model.action).toBe("/_emdash/api/plugins/waitlist/subscribe");
    expect(model.fields).toEqual({
      email: "email",
      consent: "consent",
      locale: "locale",
      returnTo: "returnTo",
      honeypot: "wl_hp_field",
      turnstile: "cf-turnstile-response",
    });
    expect(model.maxEmailLength).toBe(254);
    expect(model.feedback).toBeNull();
    expect(model.turnstile).toBeNull();
  });

  test("returns to the current path at the form's anchor by default", () =>
    expect(formModel({ options, url }).returnTo).toBe("/fr/pricing#waitlist"));

  test("keeps a same-origin returnTo and drops any other", () => {
    expect(formModel({ options, url, returnTo: "/thanks?a=1" }).returnTo).toBe("/thanks?a=1");
    expect(formModel({ options, url, returnTo: "https://evil.test/" }).returnTo).toBe("/");
  });

  test("uses the locale prop when configured, else the default", () => {
    expect(formModel({ options, url, locale: "fr" }).lang).toBe("fr");
    expect(formModel({ options, url, locale: "de" }).lang).toBe("en");
    expect(formModel({ options, url }).lang).toBe("en");
  });

  test("the consent text names the site", () =>
    expect(formModel({ options, url }).labels.consent).toContain("Acme"));

  test("shows the error of the rejected field", () =>
    expect(formModel({ options, url }).feedback).toEqual({
      ok: false,
      field: "email",
      text: "This email address does not look valid.",
    }));

  test("shows the success message", () =>
    expect(formModel({ options, url: new URL("https://acme.test/?waitlist=ok") }).feedback).toEqual({
      ok: true,
      text: "Almost done. Check your inbox and click the link to confirm your address.",
    }));

  test("ignores feedback it does not know", () => {
    expect(formModel({ options, url: new URL("https://acme.test/?waitlist=error&field=bot") }).feedback).toBeNull();
    expect(formModel({ options, url: new URL("https://acme.test/?waitlist=maybe") }).feedback).toBeNull();
  });

  test("carries the Turnstile widget settings only when enabled", () =>
    expect(
      formModel({
        options: resolveOptions({ siteName: "Acme", locales: ["en", "fr"], turnstile: { siteKey: "0x4AAA" } }),
        url,
        locale: "fr",
      }).turnstile,
    ).toEqual({
      siteKey: "0x4AAA",
      language: "fr",
      scriptUrl: TURNSTILE_SCRIPT_URL,
      fallbackMs: 10_000,
      callbacks: { passed: "waitlistTurnstilePassed", pending: "waitlistTurnstilePending", failed: "waitlistTurnstileFailed" },
    }));

  test("loads the widget from Cloudflare", () =>
    expect(TURNSTILE_SCRIPT_URL).toBe("https://challenges.cloudflare.com/turnstile/v0/api.js"));
});
