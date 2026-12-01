import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { PLUGIN_ID } from "../../src/core/links.js";
import { databaseFile, FIXTURE_DIR } from "./fixture-env.js";

/** Covers the server's own writes to the database, which SQLite serialises. */
const BUSY_TIMEOUT_MS = 5_000;

export const fixtureDatabasePath = (name: string): string =>
  fileURLToPath(new URL(`../../${FIXTURE_DIR}/${databaseFile(name)}`, import.meta.url));

/** Opens a fixture server's SQLite file, runs `use` on it and closes it. */
export const withFixtureDatabase = <T>(name: string, readOnly: boolean, use: (database: DatabaseSync) => T): T => {
  const database = new DatabaseSync(fixtureDatabasePath(name), { readOnly, timeout: BUSY_TIMEOUT_MS });
  try {
    return use(database);
  } finally {
    database.close();
  }
};

// EmDash exposes no storage API outside a plugin: these use its internal `_plugin_storage` table, and break if that
// changes. Its revision trigger fills `revision` on insert.
export const insertPluginDocument = (name: string, collection: string, id: string, data: unknown): void =>
  withFixtureDatabase(name, false, (database) => {
    database
      .prepare("INSERT INTO _plugin_storage (plugin_id, collection, id, data) VALUES (?, ?, ?, ?)")
      .run(PLUGIN_ID, collection, id, JSON.stringify(data));
  });

/** The parsed document, or undefined when none is stored. */
export const pluginDocument = (name: string, collection: string, id: string): unknown =>
  withFixtureDatabase(name, true, (database) => {
    const row = database
      .prepare("SELECT data FROM _plugin_storage WHERE plugin_id = ? AND collection = ? AND id = ?")
      .get(PLUGIN_ID, collection, id);
    const data = row?.["data"];
    return typeof data === "string" ? JSON.parse(data) : undefined;
  });
