import { z } from "zod";
import type { MovedOptionKey } from "./core/settings-import.js";
import { safeReturnPath } from "./core/subscribe-form.js";

/** URL-safe segments only, none made of dots alone, so the path is used verbatim in a Location header. */
const BASE_PATH = /^(?:\/(?!\.+(?:\/|$))[A-Za-z0-9._~-]+)+$/;

const optionsSchema = z.strictObject({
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
});

export type WaitlistOptions = Readonly<{ basePath?: string; stylesheet?: string }>;

export type BuildOptions = Readonly<{ basePath: string; stylesheet?: string }>;

const SETTINGS = "Settings";

/** The 0.1 options that now live in the admin, with the admin page that replaces each. */
const MOVED: Readonly<Record<MovedOptionKey, Readonly<{ page: string; hint: string }>>> = {
  siteName: { page: SETTINGS, hint: "" },
  locales: { page: SETTINGS, hint: "" },
  defaultLocale: { page: SETTINGS, hint: ": the first of locales is the default" },
  messages: { page: "Texts", hint: "" },
  pendingTtlDays: { page: SETTINGS, hint: "" },
  turnstile: { page: SETTINGS, hint: ": turnstileSiteKey and turnstileSecretKey" },
  replyTo: { page: SETTINGS, hint: "" },
  purgeSchedule: { page: SETTINGS, hint: "" },
};

const isMovedKey = (key: string): key is MovedOptionKey => Object.hasOwn(MOVED, key);

const movedLine = (key: MovedOptionKey): string =>
  `${key} moved to the EmDash admin (Plugins > Waiting list > ${MOVED[key].page})${MOVED[key].hint}`;

const formatIssue = (issue: z.core.$ZodIssue): string =>
  `${issue.path.length > 0 ? issue.path.join(".") : "options"}: ${issue.message}`;

const anyRecord = z.record(z.string(), z.unknown());

/** Validates the integration options and fills defaults. Throws one Error listing every invalid or moved field. */
export const resolveOptions = (input: unknown): BuildOptions => {
  const record = anyRecord.safeParse(input);
  const moved = record.success ? Object.keys(record.data).filter(isMovedKey) : [];
  const kept = record.success
    ? Object.fromEntries(Object.entries(record.data).filter(([key]) => !isMovedKey(key)))
    : input;
  const parsed = optionsSchema.safeParse(kept);
  const problems = [...moved.map(movedLine), ...(parsed.success ? [] : parsed.error.issues.map(formatIssue))];
  if (!parsed.success || problems.length > 0) {
    throw new Error(`Invalid waitlist options:\n${problems.join("\n")}`);
  }
  const { basePath, stylesheet } = parsed.data;
  return { basePath, ...(stylesheet === undefined ? {} : { stylesheet }) };
};
