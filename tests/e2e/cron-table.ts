import { expect } from "@playwright/test";
import { DEFAULT_PURGE_SCHEDULE } from "../../src/core/settings.js";
import { withFixtureDatabase } from "./fixture-database.js";

/** The default `purgeSchedule`: no server seeds that setting. */
export const CONFIGURED_SCHEDULE = DEFAULT_PURGE_SCHEDULE;
const POLL_TIMEOUT_MS = 10_000;

const PURGE_TASK = { plugin: "waitlist", task: "purge" } as const;

// EmDash exposes no cron API: these read and write its internal `_emdash_cron_tasks` table, and break if that changes.
const storedPurgeSchedule = (name: string): unknown =>
  withFixtureDatabase(name, true, (database) =>
    database
      .prepare("SELECT schedule FROM _emdash_cron_tasks WHERE plugin_id = ? AND task_name = ?")
      .get(PURGE_TASK.plugin, PURGE_TASK.task),
  );

export const storePurgeSchedule = (name: string, schedule: string): void => {
  const { changes } = withFixtureDatabase(name, false, (database) =>
    database
      .prepare("UPDATE _emdash_cron_tasks SET schedule = ? WHERE plugin_id = ? AND task_name = ?")
      .run(schedule, PURGE_TASK.plugin, PURGE_TASK.task),
  );
  expect(changes).toBe(1);
};

export const expectConfiguredSchedule = (name: string) =>
  expect.poll(() => storedPurgeSchedule(name), { timeout: POLL_TIMEOUT_MS }).toEqual({ schedule: CONFIGURED_SCHEDULE });
