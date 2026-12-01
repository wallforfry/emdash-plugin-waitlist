import type { PluginContext, PluginHooks } from "emdash";
import { purgePending } from "../core/subscribers.js";
import { storeOf } from "./context.js";
import { policyOf } from "./policy.js";
import { SECRET_FAILURE_LOG, type SecretSource } from "./secret.js";
import { loadSettings } from "./settings.js";

export const PURGE_TASK = "purge";

export type SchedulingContext = Readonly<Pick<PluginContext, "cron" | "log">>;

export type PurgeScheduler = (ctx: SchedulingContext, schedule: string) => Promise<void>;

/**
 * EmDash runs the install and activate hooks once per database, so a changed `purgeSchedule`, or a cron
 * that was unavailable then, is reconciled here on later requests too. Never throws: it must not block one.
 * EmDash leaves `ctx.cron` undefined for the life of the process when its runtime cannot reschedule, so that
 * warning is logged once per scheduler, unlike the list and schedule failures, which may be transient.
 */
export const createPurgeScheduler = (): PurgeScheduler => {
  let warnedUnavailable = false;
  return async ({ cron, log }, schedule) => {
    if (cron === undefined) {
      if (warnedUnavailable) return;
      warnedUnavailable = true;
      log.warn("EmDash cron is unavailable: expired waitlist sign-ups will not be purged automatically");
      return;
    }
    try {
      const current = (await cron.list()).find((task) => task.name === PURGE_TASK);
      if (current?.schedule === schedule) return;
      await cron.schedule(PURGE_TASK, { schedule });
    } catch (error) {
      log.error(`Could not schedule the waitlist purge: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
};

/** One per process, shared by the hooks and the routes. */
export const ensurePurgeScheduled = createPurgeScheduler();

const schedulePurge = async (_event: unknown, ctx: PluginContext) =>
  ensurePurgeScheduled(ctx, (await loadSettings(ctx)).settings.purgeSchedule);

export const createHooks = (secrets: SecretSource): PluginHooks => ({
  "plugin:install": schedulePurge,
  "plugin:activate": schedulePurge,
  cron: async (event, ctx) => {
    if (event.name !== PURGE_TASK) return;
    const secret = await secrets.signing(ctx);
    if (!secret.ok) {
      ctx.log.error(`Waitlist purge skipped: ${SECRET_FAILURE_LOG[secret.reason]}`);
      return;
    }
    const { settings } = await loadSettings(ctx);
    const purged = await purgePending(storeOf(ctx), policyOf(settings, secret.secret), { now: new Date() });
    ctx.log.info("Purged expired waitlist sign-ups", { purged });
  },
});
