import type { PluginContext, PluginHooks } from "emdash";
import { purgePending } from "../core/subscribers.js";
import type { ResolvedOptions } from "../options.js";
import { currentEnvironment, storeOf } from "./context.js";
import { policyOf } from "./policy.js";

export const PURGE_TASK = "purge";

const schedulePurge = (options: ResolvedOptions) => async (_event: unknown, ctx: PluginContext) => {
  if (ctx.cron === undefined) {
    ctx.log.warn("EmDash cron is unavailable: expired waitlist sign-ups will not be purged automatically");
    return;
  }
  await ctx.cron.schedule(PURGE_TASK, { schedule: options.purgeSchedule });
};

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
