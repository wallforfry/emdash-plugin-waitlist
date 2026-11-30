import type { PluginContext, PluginHooks } from "emdash";
import { purgePending } from "../core/subscribers.js";
import type { ResolvedOptions } from "../options.js";
import { currentEnvironment, storeOf } from "./context.js";
import { policyOf } from "./policy.js";

export const PURGE_TASK = "purge";

export type SchedulingContext = Readonly<Pick<PluginContext, "cron" | "log">>;

export type PurgeScheduler = (ctx: SchedulingContext, options: ResolvedOptions) => Promise<void>;

/**
 * EmDash runs the install and activate hooks once per database, so a changed `purgeSchedule`, or a cron
 * that was unavailable then, is reconciled here on later requests too. Never throws: it must not block one.
 * EmDash leaves `ctx.cron` undefined for the life of the process when its runtime cannot reschedule, so that
 * warning is logged once per scheduler, unlike the list and schedule failures, which may be transient.
 */
export const createPurgeScheduler = (): PurgeScheduler => {
  let warnedUnavailable = false;
  return async ({ cron, log }, options) => {
    if (cron === undefined) {
      if (warnedUnavailable) return;
      warnedUnavailable = true;
      log.warn("EmDash cron is unavailable: expired waitlist sign-ups will not be purged automatically");
      return;
    }
    try {
      const current = (await cron.list()).find((task) => task.name === PURGE_TASK);
      if (current?.schedule === options.purgeSchedule) return;
      await cron.schedule(PURGE_TASK, { schedule: options.purgeSchedule });
    } catch (error) {
      log.error(`Could not schedule the waitlist purge: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
};

/** One per process, shared by the hooks and the routes. */
export const ensurePurgeScheduled = createPurgeScheduler();

const schedulePurge = (options: ResolvedOptions) => (_event: unknown, ctx: PluginContext) =>
  ensurePurgeScheduled(ctx, options);

export const createHooks = (options: ResolvedOptions): PluginHooks => ({
  "plugin:install": schedulePurge(options),
  "plugin:activate": schedulePurge(options),
  cron: async (event, ctx) => {
    if (event.name !== PURGE_TASK) return;
    const environment = currentEnvironment();
    if (!environment.ok) {
      ctx.log.error(`Waitlist purge skipped: ${environment.reason}`);
      return;
    }
    const purged = await purgePending(storeOf(ctx), policyOf(options, environment.secret), { now: new Date() });
    ctx.log.info("Purged expired waitlist sign-ups", { purged });
  },
});
