import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createHooks, createPurgeScheduler, PURGE_TASK, type SchedulingContext } from "../../src/plugin/hooks.js";
import { createSecretSource } from "../../src/plugin/secret.js";
import { fakeSite } from "./fake-context.js";

type Task = Readonly<{ name: string; schedule: string }>;
type Line = Readonly<{ level: string; message: string }>;

const SCHEDULE = "0 4 * * *";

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
    await ensurePurgeScheduled(context(), SCHEDULE);
    expect(scheduled).toEqual([{ name: PURGE_TASK, schedule: "0 4 * * *" }]);
  });

  test("leaves a purge already on the configured schedule alone", async () => {
    tasks.set(PURGE_TASK, { name: PURGE_TASK, schedule: "0 4 * * *" });
    await ensurePurgeScheduled(context(), SCHEDULE);
    expect(scheduled).toEqual([]);
  });

  test("reschedules a purge whose schedule changed", async () => {
    tasks.set(PURGE_TASK, { name: PURGE_TASK, schedule: "17 3 * * *" });
    await ensurePurgeScheduled(context(), SCHEDULE);
    expect(scheduled).toEqual([{ name: PURGE_TASK, schedule: "0 4 * * *" }]);
  });

  test("ignores the other tasks of the plugin", async () => {
    tasks.set("other", { name: "other", schedule: "0 4 * * *" });
    await ensurePurgeScheduled(context(), SCHEDULE);
    expect(scheduled).toEqual([{ name: PURGE_TASK, schedule: "0 4 * * *" }]);
  });

  test("warns when cron is unavailable", async () => {
    await ensurePurgeScheduled({ log }, SCHEDULE);
    expect(lines).toEqual([{ level: "warn", message: expect.stringContaining("cron is unavailable") }]);
  });

  test("warns once per process when cron stays unavailable", async () => {
    await ensurePurgeScheduled({ log }, SCHEDULE);
    await ensurePurgeScheduled({ log }, SCHEDULE);
    expect(lines).toEqual([{ level: "warn", message: expect.stringContaining("cron is unavailable") }]);
  });

  test("logs every failure, not only the first", async () => {
    const failing = context(fakeCron({ list: async () => Promise.reject(new Error("no table")) }));
    await ensurePurgeScheduled(failing, SCHEDULE);
    await ensurePurgeScheduled(failing, SCHEDULE);
    expect(lines.map((line) => line.level)).toEqual(["error", "error"]);
  });

  test.each([
    ["listing", { list: async () => Promise.reject(new Error("no table")) }],
    ["scheduling", { schedule: async () => Promise.reject(new Error("no table")) }],
  ])("a failure while %s is logged, never thrown", async (_phase, overrides) => {
    await expect(ensurePurgeScheduled(context(fakeCron(overrides)), SCHEDULE)).resolves.toBeUndefined();
    expect(lines).toEqual([{ level: "error", message: expect.stringContaining("purge") }]);
  });
});

const PENDING = {
  email: "late@example.test",
  locale: "en",
  status: "pending",
  createdAt: "2020-01-01T00:00:00.000Z",
  confirmedAt: null,
  confirmTokenHash: "h",
} as const;

describe("createHooks", () => {
  afterEach(() => vi.unstubAllEnvs());

  const run = async (site: ReturnType<typeof fakeSite>) => {
    const { cron } = createHooks(createSecretSource());
    if (typeof cron !== "function") throw new Error("no cron handler");
    await cron({ name: PURGE_TASK, scheduledAt: "2026-12-01T03:17:00.000Z" }, site.request({}));
  };

  test("the purge is skipped and logged when no signing secret can be had", async () => {
    vi.stubEnv("WAITLIST_SECRET", "");
    const site = fakeSite();
    await site.store.compareAndSet("late", null, PENDING);
    await run(site);
    expect(site.store.all()).toHaveLength(1);
    expect(site.lines).toEqual([{ level: "error", message: expect.stringContaining("Waitlist purge skipped: WAITLIST_SECRET") }]);
  });

  test("the purge follows the pending days from the settings", async () => {
    vi.stubEnv("WAITLIST_SECRET", "w".repeat(32));
    const site = fakeSite();
    const tenDaysAgo = new Date(Date.now() - 10 * 86_400_000).toISOString();
    await site.store.compareAndSet("recent", null, { ...PENDING, createdAt: tenDaysAgo });
    await site.store.compareAndSet("late", null, PENDING);
    await site.settings.access.set("pendingTtlDays", 30);
    await run(site);
    expect(site.store.all().map((entry) => entry.id)).toEqual(["recent"]);
  });

  test("install schedules the purge on the schedule from the settings", async () => {
    const site = fakeSite();
    await site.settings.access.set("purgeSchedule", "5 4 * * *");
    const install = createHooks(createSecretSource())["plugin:install"];
    if (typeof install !== "function") throw new Error("no install handler");
    await install({}, { ...site.request({}), cron: fakeCron() });
    expect(scheduled).toEqual([{ name: PURGE_TASK, schedule: "5 4 * * *" }]);
  });
});
