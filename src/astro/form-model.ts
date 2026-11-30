import { MAX_EMAIL_LENGTH } from "../core/email-address.js";
import { readFeedback, type FieldError } from "../core/feedback.js";
import { ROUTE_PREFIX } from "../core/links.js";
import { servedLocale } from "../core/locales.js";
import { safeReturnPath, SUBSCRIBE_FIELDS } from "../core/subscribe-form.js";
import { formatMessage, resolveMessages } from "../messages/index.js";
import type { ResolvedOptions } from "../options.js";
import type { Locale } from "./page-models.js";

export const TURNSTILE_SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js";

/**
 * Global functions the widget calls by name, from its `data-*-callback` attributes. `failed` re-enables the
 * button: a widget that cannot load must not lock the form, and the plugin rejects the missing token anyway.
 */
const TURNSTILE_CALLBACKS = {
  passed: "waitlistTurnstilePassed",
  pending: "waitlistTurnstilePending",
  failed: "waitlistTurnstileFailed",
} as const;

/** The button comes back on if the widget never answers; the plugin rejects the missing token anyway. */
const TURNSTILE_FALLBACK_MS = 10_000;

/** The anchor the form sits under, so the redirect lands back on it. */
export const FORM_ANCHOR = "waitlist";

export type FormFeedback = Readonly<{ ok: true; text: string } | { ok: false; field: FieldError; text: string }>;

export type FormModel = Readonly<{
  lang: Locale;
  action: string;
  fields: typeof SUBSCRIBE_FIELDS;
  maxEmailLength: number;
  returnTo: string;
  labels: Readonly<{ email: string; placeholder: string; consent: string; submit: string }>;
  feedback: FormFeedback | null;
  turnstile: Readonly<{
    siteKey: string;
    language: Locale;
    scriptUrl: string;
    fallbackMs: number;
    callbacks: typeof TURNSTILE_CALLBACKS;
  }> | null;
}>;

export type FormInput = Readonly<{ options: ResolvedOptions; url: URL; locale?: string; returnTo?: string }>;

export const formModel = ({ options, url, locale, returnTo }: FormInput): FormModel => {
  const lang = servedLocale(locale, options);
  const messages = resolveMessages(lang, options.messages);
  const outcome = readFeedback(url.searchParams);
  return {
    lang,
    action: `${ROUTE_PREFIX}/subscribe`,
    fields: SUBSCRIBE_FIELDS,
    maxEmailLength: MAX_EMAIL_LENGTH,
    returnTo: safeReturnPath(returnTo ?? `${url.pathname}#${FORM_ANCHOR}`),
    labels: {
      email: messages["form.emailLabel"],
      placeholder: messages["form.emailPlaceholder"],
      consent: formatMessage(messages["form.consent"], { siteName: options.siteName }),
      submit: messages["form.submit"],
    },
    feedback:
      outcome === null
        ? null
        : outcome.ok
          ? { ok: true, text: messages["form.success"] }
          : { ok: false, field: outcome.field, text: messages[`form.error.${outcome.field}`] },
    turnstile:
      options.turnstile === false
        ? null
        : {
            siteKey: options.turnstile.siteKey,
            language: lang,
            scriptUrl: TURNSTILE_SCRIPT_URL,
            fallbackMs: TURNSTILE_FALLBACK_MS,
            callbacks: TURNSTILE_CALLBACKS,
          },
  };
};
