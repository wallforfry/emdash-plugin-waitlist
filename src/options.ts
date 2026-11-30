import { z } from "zod";
import { normalizeEmail } from "./core/email-address.js";
import { safeReturnPath } from "./core/subscribe-form.js";
import { MESSAGE_KEYS } from "./messages/keys.js";
import type { MessageKey } from "./messages/keys.js";

const LOCALES = ["en", "fr"] as const;
type Locale = (typeof LOCALES)[number];

/** URL-safe segments only, none made of dots alone, so the path is used verbatim in a Location header. */
const BASE_PATH = /^(?:\/(?!\.+(?:\/|$))[A-Za-z0-9._~-]+)+$/;
const CRON_FIELDS = 5;

/** Without the first link nobody can confirm, without the second the mail has no way out. */
const MAIL_LINKS = ["{confirmUrl}", "{unsubscribeUrl}"] as const;

const messageOverrides = z.partialRecord(z.enum(MESSAGE_KEYS), z.string()).superRefine((overrides, ctx) => {
  const body = overrides["email.body"];
  const missing = body === undefined ? [] : MAIL_LINKS.filter((link) => !body.includes(link));
  if (missing.length > 0) {
    ctx.addIssue({ code: "custom", path: ["email.body"], message: `must contain ${missing.join(" and ")}` });
  }
});

const optionsSchema = z
  .strictObject({
    siteName: z.string().trim().min(1),
    locales: z.array(z.enum(LOCALES)).min(1).default(["en"]),
    defaultLocale: z.enum(LOCALES).optional(),
    messages: z.strictObject({ en: messageOverrides.optional(), fr: messageOverrides.optional() }).default({}),
    pendingTtlDays: z.number().int().min(1).max(90).default(7),
    turnstile: z.union([z.literal(false), z.strictObject({ siteKey: z.string().min(1) })]).default(false),
    replyTo: z
      .string()
      .refine((value) => normalizeEmail(value) !== null, "must be a valid e-mail address")
      .optional(),
    basePath: z
      .string()
      .regex(BASE_PATH, "must be slash-separated segments of letters, digits and . _ ~ -, with no trailing slash")
      .default("/waitlist"),
    stylesheet: z
      .string()
      .refine(
        (value) => safeReturnPath(value) === value,
        "must be a same-origin absolute path of printable ASCII, such as /waitlist.css",
      )
      .optional(),
    purgeSchedule: z
      .string()
      .refine((value) => value.trim().split(/\s+/).length === CRON_FIELDS, "must be a 5-field cron expression")
      .default("17 3 * * *"),
  })
  .superRefine((value, ctx) => {
    if (value.defaultLocale !== undefined && !value.locales.includes(value.defaultLocale)) {
      ctx.addIssue({ code: "custom", path: ["defaultLocale"], message: "must be one of locales" });
    }
  });

export type WaitlistOptions = z.input<typeof optionsSchema>;

export type ResolvedOptions = Readonly<{
  siteName: string;
  locales: readonly Locale[];
  defaultLocale: Locale;
  messages: Readonly<Partial<Record<Locale, Readonly<Partial<Record<MessageKey, string>>>>>>;
  pendingTtlDays: number;
  turnstile: false | Readonly<{ siteKey: string }>;
  replyTo?: string;
  basePath: string;
  stylesheet?: string;
  purgeSchedule: string;
}>;

const formatIssue = (issue: z.core.$ZodIssue): string =>
  `${issue.path.length > 0 ? issue.path.join(".") : "options"}: ${issue.message}`;

/** Validates the integration options and fills defaults. Throws one Error listing every invalid field. */
export const resolveOptions = (input: unknown): ResolvedOptions => {
  const parsed = optionsSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error(`Invalid waitlist options:\n${parsed.error.issues.map(formatIssue).join("\n")}`);
  }
  const { replyTo, stylesheet, defaultLocale, messages, ...rest } = parsed.data;
  const normalizedReplyTo = replyTo === undefined ? null : normalizeEmail(replyTo);
  return {
    ...rest,
    messages: {
      ...(messages.en === undefined ? {} : { en: messages.en }),
      ...(messages.fr === undefined ? {} : { fr: messages.fr }),
    },
    defaultLocale: defaultLocale ?? rest.locales[0] ?? "en",
    ...(normalizedReplyTo === null ? {} : { replyTo: normalizedReplyTo }),
    ...(stylesheet === undefined ? {} : { stylesheet }),
  };
};
