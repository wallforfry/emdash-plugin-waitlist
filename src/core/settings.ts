import { z } from "zod";
import { normalizeEmail } from "./email-address.js";
import { isVisitorMessageKey, validateTexts } from "./texts.js";
import type { TextOverrides } from "./texts.js";

export const LOCALES = ["en", "fr"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = LOCALES[0];

const orderingsOf = (pool: readonly Locale[]): readonly (readonly Locale[])[] =>
  pool.flatMap((first) => [[first], ...orderingsOf(pool.filter((locale) => locale !== first)).map((rest) => [first, ...rest])]);

/** Every value the `locales` setting accepts, shortest first: each language set in each order, the first being the default. */
export const LOCALE_CHOICES: readonly (readonly Locale[])[] = orderingsOf(LOCALES).toSorted((a, b) => a.length - b.length);

export const SETTING_KEYS = [
  "siteName",
  "locales",
  "replyTo",
  "pendingTtlDays",
  "purgeSchedule",
  "turnstileSiteKey",
  "turnstileSecretKey",
] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];

export type RawSettings = Readonly<Partial<Record<SettingKey | `messages.${Locale}`, unknown>>>;

/** The stored keys the reader takes. The Turnstile secret is not one: each adapter reads it apart. */
export const READ_SETTING_KEYS = [
  ...SETTING_KEYS.filter((key) => key !== "turnstileSecretKey"),
  ...LOCALES.map((locale) => `messages.${locale}` as const),
] as const;

export type SiteFacts = Readonly<{ name: string; host: string; turnstileSecretSet: boolean }>;

export type Settings = Readonly<{
  siteName: string;
  locales: readonly Locale[];
  defaultLocale: Locale;
  messages: Readonly<Partial<Record<Locale, TextOverrides>>>;
  pendingTtlDays: number;
  turnstile: false | Readonly<{ siteKey: string }>;
  replyTo?: string;
  purgeSchedule: string;
  turnstileSiteKeyWithoutSecret: boolean;
}>;

export const DEFAULT_PENDING_TTL_DAYS = 7;
export const PENDING_TTL_DAYS_RANGE: Readonly<{ min: number; max: number }> = { min: 1, max: 90 };
export const DEFAULT_PURGE_SCHEDULE = "17 3 * * *";
const CRON_FIELDS = 5;

export const emailAddressSchema = z.string().refine((value) => normalizeEmail(value) !== null, "must be a valid e-mail address");
export const pendingTtlDaysSchema = z.number().int().min(PENDING_TTL_DAYS_RANGE.min).max(PENDING_TTL_DAYS_RANGE.max);
export const purgeScheduleSchema = z
  .string()
  .refine((value) => value.trim().split(/\s+/).length === CRON_FIELDS, "must be a 5-field cron expression");

export const siteNameSchema = z.string().trim().min(1);
export const turnstileSiteKeySchema = z.string().trim().min(1);

export const turnstileSecretKeySchema = z.string().min(1);

export const localesSchema = z
  .string()
  .transform((value) => value.split(",").map((part) => part.trim()))
  .pipe(z.array(z.enum(LOCALES)).min(1))
  .refine((locales) => new Set(locales).size === locales.length, "must not repeat a language");

type Read<T> = Readonly<{ value: T | undefined; dropped: readonly string[] }>;

export const isUnset = (raw: unknown): boolean => raw === undefined || raw === null || raw === "";

const readField = <T>(key: string, raw: unknown, schema: z.ZodType<T>): Read<T> => {
  if (isUnset(raw)) {
    return { value: undefined, dropped: [] };
  }
  const parsed = schema.safeParse(raw);
  return parsed.success ? { value: parsed.data, dropped: [] } : { value: undefined, dropped: [key] };
};

const readMessages = (locale: Locale, raw: unknown): Read<TextOverrides> => {
  const key = `messages.${locale}`;
  const entries = z.record(z.string(), z.unknown()).safeParse(raw);
  if (isUnset(raw)) {
    return { value: undefined, dropped: [] };
  }
  if (!entries.success) {
    return { value: undefined, dropped: [key] };
  }
  const names = Object.keys(entries.data);
  const ignored = names.filter((name) => !isVisitorMessageKey(name)).map((name) => `${key}.${name}`);
  const validated = validateTexts(Object.fromEntries(Object.entries(entries.data).filter(([name]) => isVisitorMessageKey(name))));
  return validated.ok
    ? { value: validated.texts, dropped: ignored }
    : { value: undefined, dropped: [...ignored, key] };
};

const readSiteName = (raw: unknown, site: SiteFacts): Readonly<{ value: string; dropped: readonly string[] }> => {
  const field = readField("siteName", raw, siteNameSchema);
  return { value: field.value ?? (site.name.trim() || site.host), dropped: field.dropped };
};

/** Validates raw stored values field by field: an invalid one falls back to its default and is named in `dropped`. */
export const readSettings = (raw: RawSettings, site: SiteFacts): Readonly<{ settings: Settings; dropped: readonly string[] }> => {
  const siteName = readSiteName(raw.siteName, site);
  const locales = readField("locales", raw.locales, localesSchema);
  const replyTo = readField("replyTo", raw.replyTo, emailAddressSchema);
  const pendingTtlDays = readField("pendingTtlDays", raw.pendingTtlDays, pendingTtlDaysSchema);
  const purgeSchedule = readField("purgeSchedule", raw.purgeSchedule, purgeScheduleSchema);
  const siteKey = readField("turnstileSiteKey", raw.turnstileSiteKey, turnstileSiteKeySchema);
  const en = readMessages("en", raw["messages.en"]);
  const fr = readMessages("fr", raw["messages.fr"]);
  const servedLocales = locales.value ?? [DEFAULT_LOCALE];
  const normalizedReplyTo = replyTo.value === undefined ? null : normalizeEmail(replyTo.value);
  const turnstileOn = siteKey.value !== undefined && site.turnstileSecretSet;
  return {
    settings: {
      siteName: siteName.value,
      locales: servedLocales,
      defaultLocale: servedLocales[0] ?? DEFAULT_LOCALE,
      messages: {
        ...(en.value === undefined ? {} : { en: en.value }),
        ...(fr.value === undefined ? {} : { fr: fr.value }),
      },
      pendingTtlDays: pendingTtlDays.value ?? DEFAULT_PENDING_TTL_DAYS,
      turnstile: turnstileOn ? { siteKey: siteKey.value } : false,
      ...(normalizedReplyTo === null ? {} : { replyTo: normalizedReplyTo }),
      purgeSchedule: purgeSchedule.value ?? DEFAULT_PURGE_SCHEDULE,
      turnstileSiteKeyWithoutSecret: siteKey.value !== undefined && !site.turnstileSecretSet,
    },
    dropped: [siteName, locales, replyTo, pendingTtlDays, purgeSchedule, siteKey, en, fr].flatMap((read) => read.dropped),
  };
};

export type RawRead = Readonly<{ raw: RawSettings; unreadable: readonly string[] }>;

/** Reads each key on its own, so one value that cannot be read or decrypted leaves the others intact. */
export const readRawSettings = async (read: (key: string) => Promise<unknown>): Promise<RawRead> => {
  const results = await Promise.all(
    READ_SETTING_KEYS.map(async (key) => {
      try {
        return { key, ok: true, value: await read(key) } as const;
      } catch {
        return { key, ok: false } as const;
      }
    }),
  );
  return {
    raw: Object.fromEntries(results.flatMap((result) => (result.ok ? [[result.key, result.value]] : []))),
    unreadable: results.flatMap((result) => (result.ok ? [] : [result.key])),
  };
};
