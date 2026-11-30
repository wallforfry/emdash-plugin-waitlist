import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { expect } from "@playwright/test";
import { databaseFile, FIXTURE_DIR } from "./fixture-env.js";

/** `purgeSchedule` resolved from `fixtures/site/astro.config.mjs`, which leaves the default. */
export const CONFIGURED_SCHEDULE = "17 3 * * *";
/** Covers the server's own writes to the database, which SQLite serialises. */
const BUSY_TIMEOUT_MS = 5_000;
const POLL_TIMEOUT_MS = 10_000;

const PURGE_TASK = { plugin: "waitlist", task: "purge" } as const;

// EmDash exposes no cron API: these read and write its internal `_emdash_cron_tasks` table, and break if that changes.
const openDatabase = (name: string, readOnly: boolean): DatabaseSync =>
  new DatabaseSync(fileURLToPath(new URL(`../../${FIXTURE_DIR}/${databaseFile(name)}`, import.meta.url)), {
    readOnly,
    timeout: BUSY_TIMEOUT_MS,
  });

const storedPurgeSchedule = (name: string): unknown => {
  const database = openDatabase(name, true);
  const row = database
    .prepare("SELECT schedule FROM _emdash_cron_tasks WHERE plugin_id = ? AND task_name = ?")
    .get(PURGE_TASK.plugin, PURGE_TASK.task);
  database.close();
  return row;
};

export const storePurgeSchedule = (name: string, schedule: string): void => {
  const database = openDatabase(name, false);
  const { changes } = database
    .prepare("UPDATE _emdash_cron_tasks SET schedule = ? WHERE plugin_id = ? AND task_name = ?")
    .run(schedule, PURGE_TASK.plugin, PURGE_TASK.task);
  database.close();
  expect(changes).toBe(1);
};

export const expectConfiguredSchedule = (name: string) =>
  expect.poll(() => storedPurgeSchedule(name), { timeout: POLL_TIMEOUT_MS }).toEqual({ schedule: CONFIGURED_SCHEDULE });
