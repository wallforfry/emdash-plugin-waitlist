import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSettingsAccess, OptionsRepository } from "emdash";
import { runMigrations } from "emdash/db";
import { createDialect } from "emdash/db/sqlite";
import { Kysely } from "kysely";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { PLUGIN_ID } from "../../src/core/links.js";
import { importSettings } from "../../src/plugin/settings-import.js";
import { SETTINGS_SCHEMA } from "../../src/plugin/settings.js";

type Schema = ConstructorParameters<typeof OptionsRepository>[0] extends Kysely<infer D> ? D : never;

let folder = "";
let db: Kysely<Schema>;
let settings: ReturnType<typeof createSettingsAccess>;

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), "waitlist-import-"));
  db = new Kysely<Schema>({ dialect: createDialect({ url: `file:${join(folder, "emdash.db")}` }) });
  await runMigrations(db);
  settings = createSettingsAccess(new OptionsRepository(db), PLUGIN_ID, SETTINGS_SCHEMA, null);
});

afterEach(async () => {
  await db.destroy();
  rmSync(folder, { recursive: true, force: true });
});

describe("settings-import against EmDash's settings access", () => {
  test("fills an absent key and a key stored empty, and keeps a key already set", async () => {
    await settings.set("replyTo", "");
    await settings.set("purgeSchedule", "0 4 * * *");
    expect(
      await importSettings(settings, { siteName: "Acme", replyTo: "hi@acme.test", purgeSchedule: "0 5 * * *" }),
    ).toEqual({
      written: ["siteName", "replyTo"],
      skipped: [{ key: "purgeSchedule", reason: "already set" }],
      dropped: [],
    });
    expect([await settings.get("siteName"), await settings.get("replyTo"), await settings.get("purgeSchedule")]).toEqual([
      "Acme",
      "hi@acme.test",
      "0 4 * * *",
    ]);
  });
});
