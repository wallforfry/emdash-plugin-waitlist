import { MESSAGE_KEYS } from "../messages/keys.js";
import { isRecord } from "./record.js";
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

const firstRefusal = (input: Readonly<Record<string, unknown>>, accepts: (key: string) => boolean): TextsRefusal | undefined =>
  Object.entries(input)
    .map(([key, value]) => (accepts(key) ? refusalOf(key, value) : { field: key, reason: "unknown-key" as const }))
    .find((found) => found !== undefined);

/** Validates one language's texts. Empty values are removed: they mean "bundled text". */
export const validateTexts = (input: unknown): TextsValidation => {
  if (!isRecord(input)) return { ok: false, field: "texts", reason: "not-an-object" };
  const refusal = firstRefusal(input, isVisitorMessageKey);
  return refusal === undefined ? { ok: true, texts: nonEmptyEntries(input) } : { ok: false, ...refusal };
};

/** The parts of the visitor journey, each edited apart in the admin. */
export const TEXT_SECTIONS = ["form", "email", "confirm", "unsubscribe", "done"] as const;
export type TextSection = (typeof TEXT_SECTIONS)[number];

export const isTextSection = (value: unknown): value is TextSection => TEXT_SECTIONS.some((section) => section === value);

export const sectionOf = (key: VisitorMessageKey): TextSection | undefined =>
  TEXT_SECTIONS.find((section) => key.startsWith(`${section}.`));

export const sectionKeys = (section: TextSection): readonly VisitorMessageKey[] =>
  VISITOR_MESSAGE_KEYS.filter((key) => sectionOf(key) === section);

const inSection = (section: TextSection) => (key: string): boolean => isVisitorMessageKey(key) && sectionOf(key) === section;

/** The stored texts without those of one section. */
export const withoutSection = (stored: TextOverrides, section: TextSection): TextOverrides =>
  Object.fromEntries(Object.entries(stored).filter(([key]) => !inSection(section)(key)));

export type SectionSave = Readonly<{ ok: true; texts: TextOverrides }> | Readonly<{ ok: false } & TextsRefusal>;

/**
 * The language's texts after saving one section. Only a value that differs from the bundled one is kept, so a later
 * change to the bundled copy still reaches the fields left as they were; an emptied field goes back to it, and a field
 * not submitted keeps what is stored.
 */
export const saveSection = (
  stored: TextOverrides,
  section: TextSection,
  submitted: unknown,
  bundled: Readonly<Record<VisitorMessageKey, string>>,
): SectionSave => {
  if (!isRecord(submitted)) return { ok: false, field: "texts", reason: "not-an-object" };
  const refusal = firstRefusal(submitted, inSection(section));
  if (refusal !== undefined) return { ok: false, ...refusal };
  const kept = sectionKeys(section).flatMap((key) => {
    const value = Object.hasOwn(submitted, key) ? submitted[key] : stored[key];
    return typeof value === "string" && value !== "" && value !== bundled[key] ? [[key, value]] : [];
  });
  return { ok: true, texts: { ...withoutSection(stored, section), ...Object.fromEntries(kept) } };
};
