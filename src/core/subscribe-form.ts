import { normalizeEmail } from "./email-address.js";
import { formAnchor, type FieldError } from "./feedback.js";
import { servedLocale } from "./locales.js";
import { formSource } from "./sources.js";

export type FormEntry = Readonly<{ name: string; value: string }>;

export type SubscribeRequest = Readonly<{
  email: string;
  locale: string;
  returnTo: string;
  anchor: string;
  source: string;
  turnstileToken: string | null;
}>;

export type SubscribeFormConfig = Readonly<{
  locales: readonly string[];
  defaultLocale: string;
  turnstile: boolean;
}>;

export type SubscribeFormResult = Readonly<
  | { ok: true; request: SubscribeRequest }
  | { ok: false; field: FieldError; returnTo: string; locale: string; anchor: string }
  | { ok: false; field: "bot" }
>;

/** Field names of the sign-up form; Turnstile injects its own field under that name. */
export const SUBSCRIBE_FIELDS = {
  email: "email",
  consent: "consent",
  locale: "locale",
  returnTo: "returnTo",
  anchor: "wl_form",
  source: "wl_source",
  honeypot: "wl_hp_field",
  turnstile: "cf-turnstile-response",
} as const;

/** Value a checked checkbox without a `value` attribute submits. */
export const CONSENT_VALUE = "on";
const BACKSLASH = 0x5c;
const FIRST_PRINTABLE = 0x20;
const LAST_PRINTABLE = 0x7e;
const MAX_RETURN_PATH_LENGTH = 2048;

/** Printable ASCII only: a Location header cannot carry anything else. */
const isUnsafeChar = (char: string): boolean => {
  const code = char.charCodeAt(0);
  return code < FIRST_PRINTABLE || code > LAST_PRINTABLE || code === BACKSLASH;
};

/** Same-origin absolute path only; anything else collapses to the site root. */
export const safeReturnPath = (raw: string | undefined): string => {
  if (raw === undefined || !raw.startsWith("/") || raw.startsWith("//")) return "/";
  if (raw.length > MAX_RETURN_PATH_LENGTH) return "/";
  return [...raw].some(isUnsafeChar) ? "/" : raw;
};

/** Value of the first field of that name, or "" when the form has none. */
export const formValue = (entries: readonly FormEntry[], name: string): string =>
  entries.find((entry) => entry.name === name)?.value ?? "";

export const parseSubscribeForm = (
  entries: readonly FormEntry[],
  config: SubscribeFormConfig,
): SubscribeFormResult => {
  if (formValue(entries, SUBSCRIBE_FIELDS.honeypot) !== "") return { ok: false, field: "bot" };

  const locale = servedLocale(formValue(entries, SUBSCRIBE_FIELDS.locale), config);
  const returnTo = safeReturnPath(formValue(entries, SUBSCRIBE_FIELDS.returnTo));
  const anchor = formAnchor(formValue(entries, SUBSCRIBE_FIELDS.anchor));
  const fail = (field: FieldError): SubscribeFormResult => ({ ok: false, field, returnTo, locale, anchor });

  const email = normalizeEmail(formValue(entries, SUBSCRIBE_FIELDS.email));
  if (email === null) return fail("email");
  if (formValue(entries, SUBSCRIBE_FIELDS.consent) !== CONSENT_VALUE) return fail("consent");
  const token = formValue(entries, SUBSCRIBE_FIELDS.turnstile);
  if (config.turnstile && token === "") return fail("captcha");

  return {
    ok: true,
    request: {
      email,
      locale,
      returnTo,
      anchor,
      source: formSource(formValue(entries, SUBSCRIBE_FIELDS.source)),
      turnstileToken: token === "" ? null : token,
    },
  };
};
