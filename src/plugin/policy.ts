import type { Policy } from "../core/subscribers.js";
import type { Settings } from "../core/settings.js";

const DAY_MS = 86_400_000;

export const COOLDOWN_MS = 10 * 60_000;
export const TURNSTILE_TIMEOUT_MS = 5_000;
export const EXPORT_LINK_TTL_MS = 5 * 60_000;

export const policyOf = (settings: Pick<Settings, "pendingTtlDays">, secret: string): Policy => ({
  secret,
  pendingTtlMs: settings.pendingTtlDays * DAY_MS,
  cooldownMs: COOLDOWN_MS,
});
