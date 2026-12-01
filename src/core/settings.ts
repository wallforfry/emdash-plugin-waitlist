import { z } from "zod";
import { normalizeEmail } from "./email-address.js";
import { isLocaleTag, type SiteLanguages } from "./locales.js";
import { isVisitorMessageKey, validateTexts } from "./texts.js";
import type { TextOverrides } from "./texts.js";

export const SETTING_KEYS = [
  "siteName",
  "replyTo",
  "pendingTtlDays",
  "purgeSchedule",
  "turnstileSiteKey",
  "turnstileSecretKey",
] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];

/** The settings the owner types in; the Turnstile secret is write-only and read apart by each adapter. */
export const PLAIN_SETTING_KEYS = SETTING_KEYS.filter(
  (key): key is Exclude<SettingKey, "turnstileSecretKey"> => key !== "turnstileSecretKey",
);
export type PlainSettingKey = (typeof PLAIN_SETTING_KEYS)[number];

const MESSAGES_PREFIX = "messages.";

/** Where one language's stored texts live; any site language has one. */
export const messagesKey = (locale: string): `messages.${string}` => `${MESSAGES_PREFIX}${locale}`;

/**
 * The languages whose stored texts are missing from the read, as named among keys that could not be read or were
 * dropped as invalid. Writing one of their parts would overwrite texts nobody has seen.
 */
export const unreadableTextLocales = (keys: readonly string[]): readonly string[] =>
  keys.flatMap((key) => {
    const locale = key.startsWith(MESSAGES_PREFIX) ? key.slice(MESSAGES_PREFIX.length) : "";
    return isLocaleTag(locale) ? [locale] : [];
  });

export type RawSettings = Readonly<Partial<Record<PlainSettingKey | `messages.${string}`, unknown>>>;

/** The stored keys the reader takes for these languages. */
export const readSettingKeys = (locales: readonly string[]): readonly string[] => [
  ...PLAIN_SETTING_KEYS,
  ...locales.map(messagesKey),
];

export type SiteFacts = Readonly<{ name: string; host: string; turnstileSecretSet: boolean; languages: SiteLanguages }>;

export type Settings = Readonly<{
  siteName: string;
  locales: readonly string[];
  defaultLocale: string;
  messages: Readonly<Record<string, TextOverrides>>;
  pendingTtlDays: number;
  turnstile: false | Readonly<{ siteKey: string }>;
  replyTo?: string;
  purgeSchedule: string;
  turnstileSiteKeyWithoutSecret: boolean;
}>;

/** The valid values actually stored, without the defaults: what the admin form shows and edits. */
export type StoredSettings = Readonly<{
  siteName?: string;
  replyTo?: string;
  pendingTtlDays?: number;
  purgeSchedule?: string;
  turnstileSiteKey?: string;
}>;

export const DEFAULT_PENDING_TTL_DAYS = 7;
export const PENDING_TTL_DAYS_RANGE: Readonly<{ min: number; max: number }> = { min: 1, max: 90 };
export const DEFAULT_PURGE_SCHEDULE = "17 3 * * *";
const CRON_FIELDS = 5;

/** One rule per typed setting, shared by the reader and the admin form. */
export const SETTING_SCHEMAS = {
  siteName: z.string().trim().min(1),
  replyTo: z.string().refine((value) => normalizeEmail(value) !== null, "must be a valid email address"),
  pendingTtlDays: z.number().int().min(PENDING_TTL_DAYS_RANGE.min).max(PENDING_TTL_DAYS_RANGE.max),
  purgeSchedule: z.string().refine((value) => value.trim().split(/\s+/).length === CRON_FIELDS, "must be a 5-field cron expression"),
  turnstileSiteKey: z.string().trim().min(1),
} as const satisfies Readonly<Record<PlainSettingKey, z.ZodType>>;

type Read<T> = Readonly<{ value: T | undefined; dropped: readonly string[] }>;

export const isUnset = (raw: unknown): boolean => raw === undefined || raw === null || raw === "";

const readField = <T>(key: string, raw: unknown, schema: z.ZodType<T>): Read<T> => {
  if (isUnset(raw)) return { value: undefined, dropped: [] };
  const parsed = schema.safeParse(raw);
  return parsed.success ? { value: parsed.data, dropped: [] } : { value: undefined, dropped: [key] };
};

const readMessages = (key: string, raw: unknown): Read<TextOverrides> => {
  const entries = z.record(z.string(), z.unknown()).safeParse(raw);
  if (isUnset(raw)) return { value: undefined, dropped: [] };
  if (!entries.success) return { value: undefined, dropped: [key] };
  const ignored = Object.keys(entries.data).filter((name) => !isVisitorMessageKey(name)).map((name) => `${key}.${name}`);
  const validated = validateTexts(Object.fromEntries(Object.entries(entries.data).filter(([name]) => isVisitorMessageKey(name))));
  return validated.ok ? { value: validated.texts, dropped: ignored } : { value: undefined, dropped: [...ignored, key] };
};

type MessagesRead = Readonly<{ messages: Readonly<Record<string, TextOverrides>>; dropped: readonly string[] }>;

const readAllMessages = (raw: RawSettings): MessagesRead => {
  const reads = Object.entries(raw).flatMap(([key, value]) => {
    const locale = key.startsWith(MESSAGES_PREFIX) ? key.slice(MESSAGES_PREFIX.length) : "";
    return isLocaleTag(locale) ? [{ locale, read: readMessages(key, value) }] : [];
  });
  return {
    messages: Object.fromEntries(reads.flatMap(({ locale, read }) => (read.value === undefined ? [] : [[locale, read.value]]))),
    dropped: reads.flatMap(({ read }) => read.dropped),
  };
};

type StoredRead = Readonly<{ stored: StoredSettings; dropped: readonly string[] }>;

const readStored = (raw: RawSettings): StoredRead => {
  const siteName = readField("siteName", raw.siteName, SETTING_SCHEMAS.siteName);
  const replyTo = readField("replyTo", raw.replyTo, SETTING_SCHEMAS.replyTo);
  const pendingTtlDays = readField("pendingTtlDays", raw.pendingTtlDays, SETTING_SCHEMAS.pendingTtlDays);
  const purgeSchedule = readField("purgeSchedule", raw.purgeSchedule, SETTING_SCHEMAS.purgeSchedule);
  const siteKey = readField("turnstileSiteKey", raw.turnstileSiteKey, SETTING_SCHEMAS.turnstileSiteKey);
  return {
    stored: {
      ...(siteName.value === undefined ? {} : { siteName: siteName.value }),
      ...(replyTo.value === undefined ? {} : { replyTo: replyTo.value }),
      ...(pendingTtlDays.value === undefined ? {} : { pendingTtlDays: pendingTtlDays.value }),
      ...(purgeSchedule.value === undefined ? {} : { purgeSchedule: purgeSchedule.value }),
      ...(siteKey.value === undefined ? {} : { turnstileSiteKey: siteKey.value }),
    },
    dropped: [siteName, replyTo, pendingTtlDays, purgeSchedule, siteKey].flatMap((read) => read.dropped),
  };
};

/** The name used when none is stored: EmDash's site title, else the host. */
export const defaultSiteName = (site: Pick<SiteFacts, "name" | "host">): string => site.name.trim() || site.host;

export type ReadResult = Readonly<{ settings: Settings; stored: StoredSettings; dropped: readonly string[] }>;

/** Validates raw stored values field by field: an invalid one falls back to its default and is named in `dropped`. */
export const readSettings = (raw: RawSettings, site: SiteFacts): ReadResult => {
  const { stored, dropped } = readStored(raw);
  const texts = readAllMessages(raw);
  const replyTo = stored.replyTo === undefined ? null : normalizeEmail(stored.replyTo);
  const siteKey = stored.turnstileSiteKey;
  return {
    settings: {
      siteName: stored.siteName ?? defaultSiteName(site),
      locales: site.languages.locales,
      defaultLocale: site.languages.defaultLocale,
      messages: texts.messages,
      pendingTtlDays: stored.pendingTtlDays ?? DEFAULT_PENDING_TTL_DAYS,
      turnstile: siteKey !== undefined && site.turnstileSecretSet ? { siteKey } : false,
      ...(replyTo === null ? {} : { replyTo }),
      purgeSchedule: stored.purgeSchedule ?? DEFAULT_PURGE_SCHEDULE,
      turnstileSiteKeyWithoutSecret: siteKey !== undefined && !site.turnstileSecretSet,
    },
    stored,
    dropped: [...dropped, ...texts.dropped],
  };
};

export type RawRead = Readonly<{ raw: RawSettings; unreadable: readonly string[] }>;

/** Reads each key on its own, so one value that cannot be read or decrypted leaves the others intact. */
export const readRawSettings = async (read: (key: string) => Promise<unknown>, locales: readonly string[]): Promise<RawRead> => {
  const results = await Promise.all(
    readSettingKeys(locales).map(async (key) => {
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
