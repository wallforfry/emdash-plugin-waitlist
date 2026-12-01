import { z } from "zod";
import {
  emailAddressSchema,
  LOCALES,
  localesSchema,
  pendingTtlDaysSchema,
  purgeScheduleSchema,
  siteNameSchema,
  turnstileSecretKeySchema,
  turnstileSiteKeySchema,
  type Locale,
} from "./settings.js";
import { isRecord } from "./record.js";
import { isVisitorMessageKey, validateTexts } from "./texts.js";

/** One stored key the 0.1 options would fill: the value to write, or why it cannot be written. */
export type Proposal = Readonly<{ key: string; ok: true; value: unknown } | { key: string; ok: false; reason: string }>;

export type ImportPlan = Readonly<{ proposals: readonly Proposal[]; dropped: readonly string[] }>;

/** The 0.1 `waitlist()` options that moved to the admin settings. */
export const MOVED_OPTION_KEYS = [
  "siteName",
  "locales",
  "defaultLocale",
  "messages",
  "pendingTtlDays",
  "turnstile",
  "replyTo",
  "purgeSchedule",
] as const;
export type MovedOptionKey = (typeof MOVED_OPTION_KEYS)[number];

const IMPORTED_KEYS: readonly string[] = [...MOVED_OPTION_KEYS, "turnstileSecretKey"];

const isLocale = (value: string): value is Locale => LOCALES.some((locale) => locale === value);

const accept = (key: string, value: unknown): readonly Proposal[] => [{ key, ok: true, value }];

const refuse = (key: string, reason: string): readonly Proposal[] => [{ key, ok: false, reason }];

const propose = (key: string, raw: unknown, schema: z.ZodType): readonly Proposal[] => {
  if (raw === undefined || raw === null) return [];
  const parsed = schema.safeParse(raw);
  return parsed.success ? accept(key, parsed.data) : refuse(key, parsed.error.issues.map((issue) => issue.message).join("; "));
};

/** The default language goes first, which is how the `locales` setting says which one it is. */
const proposeLocales = (locales: unknown, defaultLocale: unknown): readonly Proposal[] => {
  if (locales === undefined || locales === null) return [];
  const list = z.array(z.string()).safeParse(locales);
  if (!list.success) return refuse("locales", "must be a list of languages");
  const first = defaultLocale ?? list.data[0];
  if (first === undefined) return refuse("locales", "locales is empty");
  if (typeof first !== "string" || !list.data.includes(first)) {
    return refuse("locales", "defaultLocale must be one of locales");
  }
  const ordered = [first, ...list.data.filter((locale) => locale !== first)].join(",");
  const parsed = localesSchema.safeParse(ordered);
  return parsed.success ? accept("locales", ordered) : refuse("locales", parsed.error.issues.map((issue) => issue.message).join("; "));
};

const proposeSiteKey = (turnstile: unknown): readonly Proposal[] => {
  if (turnstile === undefined || turnstile === null || turnstile === false) return [];
  const shape = z.object({ siteKey: z.unknown() }).safeParse(turnstile);
  return shape.success
    ? propose("turnstileSiteKey", shape.data.siteKey, turnstileSiteKeySchema)
    : refuse("turnstileSiteKey", "turnstile must be false or { siteKey }");
};

const proposeTexts = (locale: Locale, raw: unknown): ImportPlan => {
  const key = `messages.${locale}`;
  const entries = isRecord(raw) ? Object.entries(raw) : [];
  const validated = validateTexts(isRecord(raw) ? Object.fromEntries(entries.filter(([name]) => isVisitorMessageKey(name))) : raw);
  const dropped = entries.filter(([name]) => !isVisitorMessageKey(name)).map(([name]) => `${key}.${name}`);
  if (!validated.ok) return { proposals: refuse(key, `${validated.field}: ${validated.reason}`), dropped };
  return { proposals: Object.keys(validated.texts).length === 0 ? [] : accept(key, validated.texts), dropped };
};

const planTexts = (messages: unknown): ImportPlan => {
  if (messages === undefined || messages === null) return { proposals: [], dropped: [] };
  if (!isRecord(messages)) return { proposals: refuse("messages", "must be an object keyed by language"), dropped: [] };
  const perLocale = LOCALES.filter((locale) => messages[locale] !== undefined).map((locale) => proposeTexts(locale, messages[locale]));
  return {
    proposals: perLocale.flatMap((plan) => plan.proposals),
    dropped: [
      ...perLocale.flatMap((plan) => plan.dropped),
      ...Object.keys(messages).filter((name) => !isLocale(name)).map((name) => `messages.${name}`),
    ],
  };
};

/**
 * Validates the 0.1 `WaitlistOptions` against the rules `readSettings` applies, and names what would be stored. Any
 * other top-level key is dropped, `basePath` and `stylesheet` included: they stay `waitlist()` options.
 */
export const planImport = (options: Readonly<Record<string, unknown>>): ImportPlan => {
  const texts = planTexts(options.messages);
  return {
    proposals: [
      ...propose("siteName", options.siteName, siteNameSchema),
      ...proposeLocales(options.locales, options.defaultLocale),
      ...propose("replyTo", options.replyTo, emailAddressSchema),
      ...propose("pendingTtlDays", options.pendingTtlDays, pendingTtlDaysSchema),
      ...propose("purgeSchedule", options.purgeSchedule, purgeScheduleSchema),
      ...proposeSiteKey(options.turnstile),
      ...propose("turnstileSecretKey", options.turnstileSecretKey, turnstileSecretKeySchema),
      ...texts.proposals,
    ],
    dropped: [...Object.keys(options).filter((key) => !IMPORTED_KEYS.includes(key)), ...texts.dropped],
  };
};
