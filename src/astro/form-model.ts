import { MAX_EMAIL_LENGTH } from "../core/email-address.js";
import { DEFAULT_FORM_ANCHOR, formAnchor, readFeedback, type FieldError } from "../core/feedback.js";
import { ROUTE_PREFIX } from "../core/links.js";
import { servedLocale } from "../core/locales.js";
import type { Settings } from "../core/settings.js";
import { formSource } from "../core/sources.js";
import { safeReturnPath, SUBSCRIBE_FIELDS } from "../core/subscribe-form.js";
import { formatMessage, resolveMessages, shownLocale } from "../messages/index.js";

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

export type FormFeedback = Readonly<{ ok: true; text: string } | { ok: false; field: FieldError; text: string }>;

export type FormModel = Readonly<{
  /** Id of the element the form sits under, so the redirect lands back on it. */
  anchor: string;
  /** Which list the sign-up joins, stored with the address. */
  source: string;
  /** The site language the form posts, so the e-mail and the pages follow it. */
  locale: string;
  /** The language of the text shown, English for a site language with no texts yet. */
  lang: string;
  action: string;
  fields: typeof SUBSCRIBE_FIELDS;
  maxEmailLength: number;
  returnTo: string;
  labels: Readonly<{ email: string; placeholder: string; consent: string; submit: string }>;
  feedback: FormFeedback | null;
  turnstile: Readonly<{
    siteKey: string;
    language: string;
    scriptUrl: string;
    fallbackMs: number;
    callbacks: typeof TURNSTILE_CALLBACKS;
  }> | null;
}>;

export type FormInput = Readonly<{
  settings: Settings;
  url: URL;
  locale?: string;
  returnTo?: string;
  anchor?: string;
  source?: string;
  consent?: string;
}>;

/** A named instance sends the visitor back to itself; the default one keeps a custom path untouched, as in 0.1. */
const returnPath = (url: URL, anchor: string, requested: string | undefined): string => {
  if (requested === undefined) return safeReturnPath(`${url.pathname}#${anchor}`);
  const keptAsIs = anchor === DEFAULT_FORM_ANCHOR || requested.includes("#");
  return safeReturnPath(keptAsIs ? requested : `${requested}#${anchor}`);
};

export const formModel = ({ settings, url, locale, returnTo, anchor: requested, source, consent }: FormInput): FormModel => {
  const anchor = formAnchor(requested);
  const served = servedLocale(locale, settings);
  const lang = shownLocale(served, settings.messages);
  const messages = resolveMessages(served, settings.messages);
  const outcome = readFeedback(url.searchParams, anchor);
  return {
    anchor,
    source: formSource(source),
    locale: served,
    lang,
    action: `${ROUTE_PREFIX}/subscribe`,
    fields: SUBSCRIBE_FIELDS,
    maxEmailLength: MAX_EMAIL_LENGTH,
    returnTo: returnPath(url, anchor, returnTo),
    labels: {
      email: messages["form.emailLabel"],
      placeholder: messages["form.emailPlaceholder"],
      consent: formatMessage(consent ?? messages["form.consent"], { siteName: settings.siteName }),
      submit: messages["form.submit"],
    },
    feedback:
      outcome === null
        ? null
        : outcome.ok
          ? { ok: true, text: messages["form.success"] }
          : { ok: false, field: outcome.field, text: messages[`form.error.${outcome.field}`] },
    turnstile:
      settings.turnstile === false
        ? null
        : {
            siteKey: settings.turnstile.siteKey,
            language: lang,
            scriptUrl: TURNSTILE_SCRIPT_URL,
            fallbackMs: TURNSTILE_FALLBACK_MS,
            callbacks: TURNSTILE_CALLBACKS,
          },
  };
};
