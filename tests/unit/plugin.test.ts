import { describe, expect, test } from "vitest";
import pkg from "../../package.json" with { type: "json" };
import { readSettings, SETTING_KEYS } from "../../src/core/settings.js";
import { createPlugin } from "../../src/plugin/index.js";

const plugin = createPlugin({ basePath: "/waitlist" });
const route = (name: string) => {
  const found = plugin.routes[name];
  if (found === undefined) throw new Error(`no route ${name}`);
  return { public: found.public, methods: found.methods, response: found.response, body: found.request?.body };
};

describe("createPlugin", () => {
  test("declares the waitlist plugin at the package version", () => {
    expect(plugin.id).toBe("waitlist");
    expect(plugin.version).toBe(pkg.version);
    expect(plugin.capabilities).toEqual(["email:send"]);
    expect(Object.keys(plugin.storage)).toEqual(["subscribers", "meta"]);
  });

  test("labels the admin pages with static names, since no setting is read yet", () =>
    expect(plugin.admin.pages).toEqual([
      { path: "/", label: "Waiting list", icon: "envelope" },
      { path: "/texts", label: "Texts", icon: "text" },
    ]));

  test("contributes the waiting list form block to the editor", () =>
    expect(plugin.admin.portableTextBlocks).toEqual([
      {
        type: "waitlistForm",
        label: "Waiting list form",
        icon: "envelope",
        category: "Forms",
        description: "Sign-up form for the waiting list",
        fields: [
          {
            type: "select",
            action_id: "locale",
            label: "Language",
            options: [
              { value: "default", label: "Site default" },
              { value: "en", label: "English" },
              { value: "fr", label: "French" },
            ],
            initial_value: "default",
          },
          { type: "text_input", action_id: "returnTo", label: "Return path", placeholder: "/thanks" },
        ],
      },
    ]));

  test("declares one admin setting per setting key, none with a default", () => {
    const schema = plugin.admin.settingsSchema ?? {};
    expect(Object.keys(schema)).toEqual([...SETTING_KEYS]);
    Object.values(schema).forEach((field) => {
      expect(field).not.toHaveProperty("default");
      expect(field.description).toMatch(/Default: /);
    });
  });

  test("offers the four language choices, the first one being the default", () =>
    expect(plugin.admin.settingsSchema?.["locales"]).toMatchObject({
      type: "select",
      description: "The languages offered; the first one is the default. Default: English.",
      options: [
        { value: "en", label: "English" },
        { value: "fr", label: "French" },
        { value: "en,fr", label: "English and French" },
        { value: "fr,en", label: "French and English" },
      ],
    }));

  test("every language choice is one the reader accepts", () => {
    const field = plugin.admin.settingsSchema?.["locales"];
    const values = field?.type === "select" ? field.options.map((option) => option.value) : [];
    expect(values).toHaveLength(4);
    values.forEach((locales) =>
      expect(readSettings({ locales }, { name: "Acme", host: "acme.test", turnstileSecretSet: false }).dropped).toEqual([]),
    );
  });

  test("the purge delay field states and enforces the range the reader accepts", () => {
    const field = plugin.admin.settingsSchema?.["pendingTtlDays"];
    expect(field).toMatchObject({ type: "number", min: 1, max: 90, description: "From 1 to 90. Default: 7." });
    const dropped = (pendingTtlDays: number) =>
      readSettings({ pendingTtlDays }, { name: "Acme", host: "acme.test", turnstileSecretSet: false }).dropped;
    expect([dropped(1), dropped(90), dropped(0), dropped(91)]).toEqual([[], [], ["pendingTtlDays"], ["pendingTtlDays"]]);
  });

  test("keeps the Turnstile secret key encrypted", () =>
    expect(plugin.admin.settingsSchema?.["turnstileSecretKey"]?.type).toBe("secret"));

  test("registers the purge on install and activate, and the cron handler", () =>
    expect(Object.keys(plugin.hooks).sort()).toEqual(["cron", "plugin:activate", "plugin:install"]));

  test.each(["subscribe", "confirm", "unsubscribe"])("%s is a public form POST answering raw", (name) =>
    expect(route(name)).toEqual({ public: true, methods: ["POST"], response: "raw", body: "form-data" }));

  test("export-download is a public GET answering raw", () =>
    expect(route("export-download")).toEqual({ public: true, methods: ["GET"], response: "raw", body: "none" }));

  test("export, import and admin are private", () => {
    expect(route("export")).toEqual({ public: undefined, methods: ["GET"], response: "raw", body: "none" });
    expect(route("import")).toEqual({ public: undefined, methods: ["POST"], response: undefined, body: "json" });
    expect(route("admin")).toEqual({ public: undefined, methods: ["POST"], response: undefined, body: "json" });
  });

  test("every route declares its methods, so no GET reaches a state-changing handler", () =>
    Object.values(plugin.routes).forEach((definition) => expect(definition.methods).toBeDefined()));

  test("invalid options fail at creation", () =>
    expect(() => createPlugin({ siteName: "Acme" })).toThrow(/siteName moved to the EmDash admin/));
});
