import { z } from "zod";
import { MESSAGE_KEYS } from "../messages/keys.js";
import type { MessageKey } from "../messages/keys.js";

type VisitorMessageKey = Exclude<MessageKey, `admin.${string}`>;

export const MAX_TEXT_LENGTH = 5000;

export const VISITOR_MESSAGE_KEYS = MESSAGE_KEYS.filter((key): key is VisitorMessageKey => !key.startsWith("admin."));

export type TextOverrides = Readonly<Partial<Record<VisitorMessageKey, string>>>;

export type TextsValidation =
  | Readonly<{ ok: true; texts: TextOverrides }>
  | Readonly<{ ok: false; field: string; reason: string }>;

/** Without the first link nobody can confirm, without the second the mail has no way out. */
const MAIL_LINKS = ["{confirmUrl}", "{unsubscribeUrl}"] as const;

export const isVisitorMessageKey = (key: string): key is VisitorMessageKey =>
  VISITOR_MESSAGE_KEYS.some((visitorKey) => visitorKey === key);

const textsSchema = z.partialRecord(z.enum(VISITOR_MESSAGE_KEYS), z.string().max(MAX_TEXT_LENGTH, `must be at most ${MAX_TEXT_LENGTH} characters`)).superRefine((texts, ctx) => {
  const body = texts["email.body"];
  const missing = body === undefined || body === "" ? [] : MAIL_LINKS.filter((link) => !body.includes(link));
  if (missing.length > 0) {
    ctx.addIssue({ code: "custom", path: ["email.body"], message: `must contain ${missing.join(" and ")}` });
  }
});

const nonEmptyEntries = (texts: Readonly<Record<string, string | undefined>>): TextOverrides =>
  Object.fromEntries(VISITOR_MESSAGE_KEYS.flatMap((key) => {
    const value = texts[key];
    return value === undefined || value === "" ? [] : [[key, value]];
  }));

const firstIssue = (issue: z.core.$ZodIssue): Readonly<{ field: string; reason: string }> =>
  issue.code === "unrecognized_keys"
    ? { field: issue.keys.join(", "), reason: "is not an editable text" }
    : { field: issue.path.map(String).join(".") || "texts", reason: issue.message };

/** Validates one language's texts. Empty values are removed: they mean "bundled text". */
export const validateTexts = (input: unknown): TextsValidation => {
  const parsed = textsSchema.safeParse(input);
  if (parsed.success) {
    return { ok: true, texts: nonEmptyEntries(parsed.data) };
  }
  const [issue] = parsed.error.issues;
  return { ok: false, ...(issue === undefined ? { field: "texts", reason: "is invalid" } : firstIssue(issue)) };
};
