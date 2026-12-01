import { isRecord } from "./record.js";
import {
  DEFAULT_PENDING_TTL_DAYS,
  DEFAULT_PURGE_SCHEDULE,
  PLAIN_SETTING_KEYS,
  SETTING_SCHEMAS,
  type PlainSettingKey,
} from "./settings.js";

/** What saving the admin's settings form does to storage, key by key. */
export type SettingsChange = Readonly<{
  set: Readonly<Partial<Record<PlainSettingKey | "turnstileSecretKey", string | number>>>;
  remove: readonly PlainSettingKey[];
}>;

export type SettingsRefusal = Readonly<{ field: PlainSettingKey | "turnstileSecretKey" | "form" }>;

export type SettingsSave = Readonly<{ ok: true; change: SettingsChange }> | Readonly<{ ok: false } & SettingsRefusal>;

/** The value each setting falls back to when nothing is stored. */
export type SettingDefaults = Readonly<{ siteName: string }>;

const defaultOf = (key: PlainSettingKey, defaults: SettingDefaults): string | number | undefined => {
  switch (key) {
    case "siteName":
      return defaults.siteName;
    case "pendingTtlDays":
      return DEFAULT_PENDING_TTL_DAYS;
    case "purgeSchedule":
      return DEFAULT_PURGE_SCHEDULE;
    default:
      return undefined;
  }
};

const typed = (raw: unknown): unknown => (typeof raw === "string" ? raw.trim() : raw);

type FieldOutcome = Readonly<{ kind: "set"; value: string | number } | { kind: "remove" } | { kind: "refused" }>;

/** A missing, empty or default value removes the key, so the stored settings hold only what the owner chose. */
const fieldOutcome = (key: PlainSettingKey, raw: unknown, defaults: SettingDefaults): FieldOutcome => {
  const value = typed(raw);
  if (value === undefined || value === null || value === "" || value === defaultOf(key, defaults)) return { kind: "remove" };
  const parsed = SETTING_SCHEMAS[key].safeParse(value);
  if (!parsed.success) return { kind: "refused" };
  return typeof value === "string" || typeof value === "number" ? { kind: "set", value } : { kind: "refused" };
};

/** The secret is write-only: an empty field keeps the stored one; removing it is a separate action. */
type SecretField = Readonly<{ ok: true; secret: string | null }> | Readonly<{ ok: false; field: "turnstileSecretKey" }>;

const secretField = (raw: unknown): SecretField => {
  if (raw === undefined || raw === null || raw === "") return { ok: true, secret: null };
  return typeof raw === "string" && raw.trim() !== "" ? { ok: true, secret: raw.trim() } : { ok: false, field: "turnstileSecretKey" };
};

/** Validates the submitted form with the reader's own rules. A refusal names the first invalid field and changes nothing. */
export const saveSettings = (submitted: unknown, defaults: SettingDefaults): SettingsSave => {
  if (!isRecord(submitted)) return { ok: false, field: "form" };
  const outcomes = PLAIN_SETTING_KEYS.map((key) => ({ key, outcome: fieldOutcome(key, submitted[key], defaults) }));
  const refused = outcomes.find(({ outcome }) => outcome.kind === "refused");
  if (refused !== undefined) return { ok: false, field: refused.key };
  const secret = secretField(submitted["turnstileSecretKey"]);
  if (!secret.ok) return secret;
  const set = Object.fromEntries(outcomes.flatMap(({ key, outcome }) => (outcome.kind === "set" ? [[key, outcome.value]] : [])));
  return {
    ok: true,
    change: {
      set: secret.secret === null ? set : { ...set, turnstileSecretKey: secret.secret },
      remove: outcomes.flatMap(({ key, outcome }) => (outcome.kind === "remove" ? [key] : [])),
    },
  };
};
