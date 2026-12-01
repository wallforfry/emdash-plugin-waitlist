import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSettingsAccess, OptionsRepository, resolvePluginEncryptionKeys } from "emdash";
import { runMigrations } from "emdash/db";
import { createDialect } from "emdash/db/sqlite";
import { Kysely } from "kysely";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { loadPageSettings, turnstileSecretStored } from "../../src/astro/settings.js";
import { PLUGIN_ID } from "../../src/core/links.js";
import { loadSettings, SETTINGS_SCHEMA } from "../../src/plugin/settings.js";
import { fakeSite } from "../unit/fake-context.js";

type Schema = ConstructorParameters<typeof OptionsRepository>[0] extends Kysely<infer D> ? D : never;

const SECRET = "turnstile-secret-value";

const encryptionKey = () => `emdash_enc_v1_${randomBytes(32).toString("base64url")}`;

let folder = "";
let db: Kysely<Schema>;
let options: OptionsRepository;

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), "waitlist-turnstile-"));
  db = new Kysely<Schema>({ dialect: createDialect({ url: `file:${join(folder, "emdash.db")}` }) });
  await runMigrations(db);
  options = new OptionsRepository(db);
});

afterEach(async () => {
  await db.destroy();
  rmSync(folder, { recursive: true, force: true });
});

/** EmDash's own settings access, under the given `EMDASH_ENCRYPTION_KEY`, or none. */
const settingsUnder = async (key: string | undefined) =>
  createSettingsAccess(
    options,
    PLUGIN_ID,
    SETTINGS_SCHEMA,
    await resolvePluginEncryptionKeys(key === undefined ? {} : { EMDASH_ENCRYPTION_KEY: key }),
  );

const saveTurnstile = async (): Promise<string> => {
  const key = encryptionKey();
  const settings = await settingsUnder(key);
  await settings.set("turnstileSiteKey", "site-key");
  await settings.set("turnstileSecretKey", SECRET);
  return key;
};

const pluginSide = async (key: string | undefined) => {
  const ctx = fakeSite().request({});
  return loadSettings({ ...ctx, settings: await settingsUnder(key) });
};

const pageSide = async (key: string | undefined) => {
  const settings = await settingsUnder(key);
  return loadPageSettings((name) => settings.get(name), {
    name: "Acme",
    host: "acme.test",
    turnstileSecretSet: await turnstileSecretStored(options),
    languages: { locales: ["en"], defaultLocale: "en" },
  });
};

describe("a Turnstile secret saved under an encryption key that is later lost", () => {
  test("under the same key, the plugin reads it back and Turnstile is on", async () => {
    const key = await saveTurnstile();
    const plugin = await pluginSide(key);
    expect(plugin.turnstileSecret).toEqual({ kind: "set", value: SECRET });
    expect((await pageSide(key)).turnstile).toEqual({ siteKey: "site-key" });
  });

  test.each([
    ["absent", undefined],
    ["changed", encryptionKey()],
  ])("with the key %s, both sides fail closed and neither exposes the secret", async (_name, key) => {
    await saveTurnstile();

    const plugin = await pluginSide(key);
    expect(plugin.turnstileSecret).toEqual({ kind: "unreadable" });
    expect(plugin.settings.turnstile).toEqual({ siteKey: "site-key" });
    expect(JSON.stringify(plugin)).not.toContain(SECRET);

    const page = await pageSide(key);
    expect(page.turnstile).toEqual({ siteKey: "site-key" });
    expect(page.turnstileSiteKeyWithoutSecret).toBe(false);
    expect(JSON.stringify(page)).not.toContain(SECRET);
  });

  test("the stored row is EmDash's encrypted envelope, not the secret", async () => {
    await saveTurnstile();
    expect(JSON.stringify(await options.get(`plugin:${PLUGIN_ID}:settings:turnstileSecretKey`))).not.toContain(SECRET);
  });
});
