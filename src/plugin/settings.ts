import type { PluginContext, SettingField } from "emdash";
import {
  DEFAULT_LOCALE,
  DEFAULT_PENDING_TTL_DAYS,
  DEFAULT_PURGE_SCHEDULE,
  PENDING_TTL_DAYS_RANGE,
  isUnset,
  LOCALE_CHOICES,
  readRawSettings,
  readSettings,
  type Locale,
  type SettingKey,
  type Settings,
} from "../core/settings.js";
import { resolveMessages } from "../messages/index.js";

const ADMIN_TEXTS = resolveMessages("en", undefined);

/** The language's name in English, the language of every EmDash admin label this plugin declares. */
export const localeLabel = (locale: Locale): string => ADMIN_TEXTS[`admin.texts.${locale}`];

const listFormat = new Intl.ListFormat("en", { type: "conjunction" });

/**
 * No field declares a `default`: EmDash's form would write it back on the first save, freezing the package's
 * defaults into storage. Each description states the default instead.
 */
export const SETTINGS_SCHEMA: Record<SettingKey, SettingField> = {
  siteName: {
    type: "string",
    label: "Site name",
    description: "Named in the form, the mail and the pages. Default: the EmDash site title, then the host name.",
  },
  locales: {
    type: "select",
    label: "Languages",
    description: `The languages offered; the first one is the default. Default: ${localeLabel(DEFAULT_LOCALE)}.`,
    options: LOCALE_CHOICES.map((choice) => ({ value: choice.join(","), label: listFormat.format(choice.map(localeLabel)) })),
  },
  replyTo: {
    type: "email",
    label: "Reply-to address",
    description: "Where replies to the confirmation mail go. Default: none.",
  },
  pendingTtlDays: {
    type: "number",
    label: "Days before an unconfirmed sign-up is purged",
    description: `From ${PENDING_TTL_DAYS_RANGE.min} to ${PENDING_TTL_DAYS_RANGE.max}. Default: ${DEFAULT_PENDING_TTL_DAYS}.`,
    ...PENDING_TTL_DAYS_RANGE,
  },
  purgeSchedule: {
    type: "string",
    label: "Purge schedule",
    description: `A 5-field cron expression, applied at the next sign-up or admin visit. Default: ${DEFAULT_PURGE_SCHEDULE}.`,
  },
  turnstileSiteKey: {
    type: "string",
    label: "Turnstile site key",
    description: "Turnstile is on when both keys are set. Default: empty, Turnstile off.",
  },
  turnstileSecretKey: {
    type: "secret",
    label: "Turnstile secret key",
    description: "Saving it requires EMDASH_ENCRYPTION_KEY. Default: none, Turnstile off.",
  },
};

/** `unreadable` is a value stored but impossible to decrypt. */
export type TurnstileSecret = Readonly<{ kind: "set"; value: string } | { kind: "unset" } | { kind: "unreadable" }>;

export const TURNSTILE_SECRET_UNREADABLE =
  "the Turnstile secret key cannot be decrypted (check EMDASH_ENCRYPTION_KEY)";

const UNSET: TurnstileSecret = { kind: "unset" };
const UNREADABLE: TurnstileSecret = { kind: "unreadable" };

export type LoadedSettings = Readonly<{ settings: Settings; turnstileSecret: TurnstileSecret }>;

export type SettingsContext = Readonly<Pick<PluginContext, "settings" | "site" | "log">>;

const readTurnstileSecret = async (ctx: SettingsContext): Promise<TurnstileSecret> => {
  try {
    const value = await ctx.settings.get<unknown>("turnstileSecretKey");
    if (isUnset(value)) return UNSET;
    return typeof value === "string" ? { kind: "set", value } : UNREADABLE;
  } catch {
    return UNREADABLE;
  }
};

const hostOf = (url: string): string => (URL.canParse(url) ? new URL(url).host : "");

/** Read on every call, so a change saved in the admin applies to the next request. */
export const loadSettings = async (ctx: SettingsContext): Promise<LoadedSettings> => {
  const [{ raw, unreadable }, turnstileSecret] = await Promise.all([
    readRawSettings((key) => ctx.settings.get<unknown>(key)),
    readTurnstileSecret(ctx),
  ]);
  if (unreadable.length > 0) ctx.log.warn(`Unreadable waitlist settings, defaults used: ${unreadable.join(", ")}`);
  const { settings, dropped } = readSettings(raw, {
    name: ctx.site.name,
    host: hostOf(ctx.site.url),
    turnstileSecretSet: turnstileSecret.kind !== "unset",
  });
  if (dropped.length > 0) ctx.log.warn(`Invalid waitlist settings, defaults used: ${dropped.join(", ")}`);
  return { settings, turnstileSecret };
};
