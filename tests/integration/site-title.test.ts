import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OptionsRepository } from "emdash";
import { runMigrations } from "emdash/db";
import { createDialect } from "emdash/db/sqlite";
import { Kysely } from "kysely";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { loadPageSettings, siteOptionsFrom } from "../../src/astro/settings.js";
import { loadSettings } from "../../src/plugin/settings.js";
import { fakeSite } from "../unit/fake-context.js";

type Schema = ConstructorParameters<typeof OptionsRepository>[0] extends Kysely<infer D> ? D : never;

let folder = "";
let db: Kysely<Schema>;
let options: OptionsRepository;

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), "waitlist-title-"));
  db = new Kysely<Schema>({ dialect: createDialect({ url: `file:${join(folder, "emdash.db")}` }) });
  await runMigrations(db);
  options = new OptionsRepository(db);
});

afterEach(async () => {
  await db.destroy();
  rmSync(folder, { recursive: true, force: true });
});

/** EmDash sets `ctx.site.name` from this pair, General title first (emdash-runtime.ts, resolveSiteTitle). */
const pluginSideName = async (title: string) => {
  const site = fakeSite();
  const ctx = site.request({});
  return (await loadSettings({ ...ctx, site: { ...ctx.site, name: title } })).settings.siteName;
};

const siteTitleFrom = async (reader: OptionsRepository): Promise<string> => (await siteOptionsFrom(reader)).title;

const pageSideName = async () =>
  (
    await loadPageSettings(async () => undefined, {
      name: await siteTitleFrom(options),
      host: "acme.test",
      turnstileSecretSet: false,
      languages: { locales: ["en"], defaultLocale: "en" },
    })
  ).siteName;

describe("the default site name, read from EmDash's options table", () => {
  test("only the setup wizard's title is set: both sides use it", async () => {
    await options.set("emdash:site_title", "Setup Title");
    expect(await siteTitleFrom(options)).toBe("Setup Title");
    expect(await pageSideName()).toBe(await pluginSideName("Setup Title"));
    expect(await pageSideName()).toBe("Setup Title");
  });

  test("the General settings title wins over the setup one", async () => {
    await options.set("emdash:site_title", "Setup Title");
    await options.set("site:title", "General Title");
    expect(await siteTitleFrom(options)).toBe("General Title");
  });

  test("an empty General title falls back to the setup one", async () => {
    await options.set("emdash:site_title", "Setup Title");
    await options.set("site:title", "");
    expect(await siteTitleFrom(options)).toBe("Setup Title");
  });

  test("no title at all names the site after its host", async () =>
    expect(await pageSideName()).toBe("acme.test"));

  test("the site locale is the one EmDash gives the plugin as ctx.site.locale", async () => {
    expect((await siteOptionsFrom(options)).locale).toBeUndefined();
    await options.set("emdash:locale", "fr");
    expect((await siteOptionsFrom(options)).locale).toBe("fr");
  });
});
