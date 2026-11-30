import { beforeEach, describe, expect, test } from "vitest";
import { resolveOptions } from "../../src/options.js";
import { createPurgeScheduler, PURGE_TASK, type SchedulingContext } from "../../src/plugin/hooks.js";

type Task = Readonly<{ name: string; schedule: string }>;
type Line = Readonly<{ level: string; message: string }>;

const OPTIONS = resolveOptions({ siteName: "Acme", purgeSchedule: "0 4 * * *" });

let tasks: Map<string, Task>;
let scheduled: Task[];
let lines: Line[];
let ensurePurgeScheduled: ReturnType<typeof createPurgeScheduler>;

beforeEach(() => {
  ensurePurgeScheduled = createPurgeScheduler();
  tasks = new Map();
  scheduled = [];
  lines = [];
});

const record = (level: string) => (message: string) => void lines.push({ level, message });
const log = { debug: record("debug"), info: record("info"), warn: record("warn"), error: record("error") };

const fakeCron = (overrides: Partial<NonNullable<SchedulingContext["cron"]>> = {}) => ({
  schedule: async (name: string, opts: Readonly<{ schedule: string }>) => {
    const task = { name, schedule: opts.schedule };
    scheduled.push(task);
    tasks.set(name, task);
  },
  cancel: async (name: string) => void tasks.delete(name),
  list: async () => [...tasks.values()].map((task) => ({ ...task, nextRunAt: "2026-12-01T04:00:00.000Z", lastRunAt: null })),
  ...overrides,
});

const context = (cron = fakeCron()): SchedulingContext => ({ cron, log });

describe("ensurePurgeScheduled", () => {
  test("schedules the purge when it is absent", async () => {
    await ensurePurgeScheduled(context(), OPTIONS);
    expect(scheduled).toEqual([{ name: PURGE_TASK, schedule: "0 4 * * *" }]);
  });

  test("leaves a purge already on the configured schedule alone", async () => {
    tasks.set(PURGE_TASK, { name: PURGE_TASK, schedule: "0 4 * * *" });
    await ensurePurgeScheduled(context(), OPTIONS);
    expect(scheduled).toEqual([]);
  });

  test("reschedules a purge whose schedule changed", async () => {
    tasks.set(PURGE_TASK, { name: PURGE_TASK, schedule: "17 3 * * *" });
    await ensurePurgeScheduled(context(), OPTIONS);
    expect(scheduled).toEqual([{ name: PURGE_TASK, schedule: "0 4 * * *" }]);
  });

  test("ignores the other tasks of the plugin", async () => {
    tasks.set("other", { name: "other", schedule: "0 4 * * *" });
    await ensurePurgeScheduled(context(), OPTIONS);
    expect(scheduled).toEqual([{ name: PURGE_TASK, schedule: "0 4 * * *" }]);
  });

  test("warns when cron is unavailable", async () => {
    await ensurePurgeScheduled({ log }, OPTIONS);
    expect(lines).toEqual([{ level: "warn", message: expect.stringContaining("cron is unavailable") }]);
  });

  test("warns once per process when cron stays unavailable", async () => {
    await ensurePurgeScheduled({ log }, OPTIONS);
    await ensurePurgeScheduled({ log }, OPTIONS);
    expect(lines).toEqual([{ level: "warn", message: expect.stringContaining("cron is unavailable") }]);
  });

  test("logs every failure, not only the first", async () => {
    const failing = context(fakeCron({ list: async () => Promise.reject(new Error("no table")) }));
    await ensurePurgeScheduled(failing, OPTIONS);
    await ensurePurgeScheduled(failing, OPTIONS);
    expect(lines.map((line) => line.level)).toEqual(["error", "error"]);
  });

  test.each([
    ["listing", { list: async () => Promise.reject(new Error("no table")) }],
    ["scheduling", { schedule: async () => Promise.reject(new Error("no table")) }],
  ])("a failure while %s is logged, never thrown", async (_phase, overrides) => {
    await expect(ensurePurgeScheduled(context(fakeCron(overrides)), OPTIONS)).resolves.toBeUndefined();
    expect(lines).toEqual([{ level: "error", message: expect.stringContaining("purge") }]);
  });
});
