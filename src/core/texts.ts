import { MESSAGE_KEYS } from "../messages/keys.js";
import type { MessageKey } from "../messages/keys.js";

export type VisitorMessageKey = Exclude<MessageKey, `admin.${string}`>;

export const MAX_TEXT_LENGTH = 5000;

export const VISITOR_MESSAGE_KEYS = MESSAGE_KEYS.filter((key): key is VisitorMessageKey => !key.startsWith("admin."));

export type TextOverrides = Readonly<Partial<Record<VisitorMessageKey, string>>>;

/** Without the first link nobody can confirm, without the second the mail has no way out. */
const MAIL_LINKS = ["{confirmUrl}", "{unsubscribeUrl}"] as const;

export type MailLink = (typeof MAIL_LINKS)[number];

/** Why a language's texts are refused, as data: each adapter words it in its own language. */
export type TextsRefusal = Readonly<
  | { field: "texts"; reason: "not-an-object" }
  | { field: string; reason: "unknown-key" }
  | { field: VisitorMessageKey; reason: "not-text" }
  | { field: VisitorMessageKey; reason: "too-long"; max: number }
  | { field: "email.body"; reason: "missing-links"; missing: readonly MailLink[] }
>;

export type TextsValidation = Readonly<{ ok: true; texts: TextOverrides }> | Readonly<{ ok: false } & TextsRefusal>;

export const isVisitorMessageKey = (key: string): key is VisitorMessageKey =>
  VISITOR_MESSAGE_KEYS.some((visitorKey) => visitorKey === key);

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const refusalOf = (key: string, value: unknown): TextsRefusal | undefined => {
  if (!isVisitorMessageKey(key)) return { field: key, reason: "unknown-key" };
  if (value === undefined) return undefined;
  if (typeof value !== "string") return { field: key, reason: "not-text" };
  if (value.length > MAX_TEXT_LENGTH) return { field: key, reason: "too-long", max: MAX_TEXT_LENGTH };
  if (key !== "email.body" || value === "") return undefined;
  const missing = MAIL_LINKS.filter((link) => !value.includes(link));
  return missing.length > 0 ? { field: key, reason: "missing-links", missing } : undefined;
};

const nonEmptyEntries = (texts: Readonly<Record<string, unknown>>): TextOverrides =>
  Object.fromEntries(VISITOR_MESSAGE_KEYS.flatMap((key) => {
    const value = texts[key];
    return typeof value === "string" && value !== "" ? [[key, value]] : [];
  }));

/** Validates one language's texts. Empty values are removed: they mean "bundled text". */
export const validateTexts = (input: unknown): TextsValidation => {
  if (!isRecord(input)) return { ok: false, field: "texts", reason: "not-an-object" };
  const refusal = Object.entries(input)
    .map(([key, value]) => refusalOf(key, value))
    .find((found) => found !== undefined);
  return refusal === undefined ? { ok: true, texts: nonEmptyEntries(input) } : { ok: false, ...refusal };
};
