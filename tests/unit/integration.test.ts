import type { AstroIntegration } from "astro";
import { describe, expect, expectTypeOf, test } from "vitest";
import waitlist from "../../src/index.js";
import { VIRTUAL_CONFIG_ID, virtualConfigPlugin } from "../../src/astro/virtual-config.js";
import { resolveOptions } from "../../src/options.js";
import { VERSION } from "../../src/version.js";

type Route = Readonly<{ pattern: string; entrypoint: string | URL; prerender?: boolean }>;

const runSetup = (integration: ReturnType<typeof waitlist>, integrations: readonly { name: string }[]) => {
  const routes: Route[] = [];
  const configs: unknown[] = [];
  integration.hooks["astro:config:setup"]({
    config: { integrations },
    injectRoute: (route) => routes.push(route),
    updateConfig: (config) => configs.push(config),
  });
  return { routes, configs };
};

const registered = (options: Parameters<typeof waitlist>[0]) => {
  const integration = waitlist(options);
  expect(integration.plugin.id).toBe("waitlist");
  return integration;
};

const EMDASH = [{ name: "emdash" }, { name: "emdash-plugin-waitlist" }];

describe("waitlist integration", () => {
  test("is an Astro integration", () => expectTypeOf(waitlist).returns.toMatchTypeOf<AstroIntegration>());

  test("describes the native plugin with the resolved options", () =>
    expect(waitlist({ siteName: "Acme" }).plugin).toEqual({
      id: "waitlist",
      version: VERSION,
      format: "native",
      entrypoint: "emdash-plugin-waitlist/plugin",
      options: resolveOptions({ siteName: "Acme" }),
    }));

  test("injects the three pages under the default base path, rendered on demand", () =>
    expect(runSetup(registered({ siteName: "Acme" }), EMDASH).routes).toEqual([
      { pattern: "/waitlist/confirm", entrypoint: "emdash-plugin-waitlist/pages/confirm.astro", prerender: false },
      { pattern: "/waitlist/unsubscribe", entrypoint: "emdash-plugin-waitlist/pages/unsubscribe.astro", prerender: false },
      { pattern: "/waitlist/done", entrypoint: "emdash-plugin-waitlist/pages/done.astro", prerender: false },
    ]));

  test("follows the configured base path", () =>
    expect(
      runSetup(registered({ siteName: "Acme", basePath: "/en/list" }), EMDASH).routes.map((route) => route.pattern),
    ).toEqual(["/en/list/confirm", "/en/list/unsubscribe", "/en/list/done"]));

  test("serves the options module and compiles the package's components", () => {
    const [config] = runSetup(registered({ siteName: "Acme" }), EMDASH).configs;
    expect(config).toMatchObject({
      vite: { ssr: { noExternal: ["emdash-plugin-waitlist"] }, plugins: [{ name: "emdash-plugin-waitlist:config" }] },
    });
  });

  test("throws when the plugin descriptor was never handed to EmDash", () =>
    expect(() => runSetup(waitlist({ siteName: "Acme" }), EMDASH)).toThrow(
      "emdash-plugin-waitlist: add `list.plugin` to emdash({ plugins })",
    ));

  test("throws when EmDash is not among the integrations", () =>
    expect(() => runSetup(registered({ siteName: "Acme" }), [{ name: "emdash-plugin-waitlist" }])).toThrow(
      "emdash-plugin-waitlist: add `list.plugin` to emdash({ plugins })",
    ));

  test("accepts the waitlist integration listed before EmDash", () =>
    expect(
      runSetup(registered({ siteName: "Acme" }), [...EMDASH].reverse()).routes.map((route) => route.pattern),
    ).toEqual(["/waitlist/confirm", "/waitlist/unsubscribe", "/waitlist/done"]));

  test("throws on invalid options when called", () =>
    expect(() => waitlist({ siteName: "" })).toThrow("Invalid waitlist options"));
});

describe("virtual config module", () => {
  const plugin = virtualConfigPlugin(resolveOptions({ siteName: "Acme", locales: ["fr"] }));

  test("resolves only its own id", () => {
    expect(plugin.resolveId(VIRTUAL_CONFIG_ID)).toBe(`\0${VIRTUAL_CONFIG_ID}`);
    expect(plugin.resolveId("virtual:other")).toBeUndefined();
    expect(plugin.load("virtual:other")).toBeUndefined();
  });

  test("exports the resolved options", async () => {
    const source = plugin.load(`\0${VIRTUAL_CONFIG_ID}`) ?? "";
    const module: unknown = await import(`data:text/javascript,${encodeURIComponent(source)}`);
    expect(module).toMatchObject({ options: resolveOptions({ siteName: "Acme", locales: ["fr"] }) });
  });
});
