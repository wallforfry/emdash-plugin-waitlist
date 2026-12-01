import { describe, expect, test } from "vitest";
import pkg from "../../package.json" with { type: "json" };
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

  test("labels the admin page with a static name, since no setting is read yet", () =>
    expect(plugin.admin.pages).toEqual([{ path: "/", label: "Waiting list", icon: "envelope" }]));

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
