import { getI18nConfig, type PluginContext, type SettingField } from "emdash";
import { siteLanguages, type SiteLanguages } from "../core/locales.js";
import {
  DEFAULT_PENDING_TTL_DAYS,
  DEFAULT_PURGE_SCHEDULE,
  defaultSiteName,
  PENDING_TTL_DAYS_RANGE,
  unreadableTextLocales,
  isUnset,
  readRawSettings,
  readSettings,
  type SettingKey,
  type Settings,
  type StoredSettings,
} from "../core/settings.js";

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

export type LoadedSettings = Readonly<{
  settings: Settings;
  stored: StoredSettings;
  turnstileSecret: TurnstileSecret;
  /** The site name used while none is stored. */
  defaultSiteName: string;
  /** The languages whose stored texts could not be read this time: a later request may read them. */
  unreadableTexts: readonly string[];
  /** The languages whose stored texts were read but dropped as invalid: they stay so until discarded. */
  invalidTexts: readonly string[];
}>;

export type SettingsContext = Readonly<Pick<PluginContext, "settings" | "site" | "log">>;

/** The site's languages as EmDash's middleware recorded them from the Astro config. */
const languagesOf = (ctx: Pick<SettingsContext, "site">): SiteLanguages =>
  siteLanguages({ i18n: getI18nConfig(), siteLocale: ctx.site.locale });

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
  const languages = languagesOf(ctx);
  const [{ raw, unreadable }, turnstileSecret] = await Promise.all([
    readRawSettings((key) => ctx.settings.get<unknown>(key), languages.locales),
    readTurnstileSecret(ctx),
  ]);
  if (unreadable.length > 0) ctx.log.warn(`Unreadable waitlist settings, defaults used: ${unreadable.join(", ")}`);
  const site = { name: ctx.site.name, host: hostOf(ctx.site.url) };
  const { settings, stored, dropped } = readSettings(raw, {
    ...site,
    turnstileSecretSet: turnstileSecret.kind !== "unset",
    languages,
  });
  if (dropped.length > 0) ctx.log.warn(`Invalid waitlist settings, defaults used: ${dropped.join(", ")}`);
  return {
    settings,
    stored,
    turnstileSecret,
    defaultSiteName: defaultSiteName(site),
    unreadableTexts: unreadableTextLocales(unreadable),
    invalidTexts: unreadableTextLocales(dropped),
  };
};
