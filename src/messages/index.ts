import { bundledLocale, type BundledLocale } from "../core/locales.js";
import type { TextOverrides } from "../core/texts.js";
import { en } from "./en.js";
import { fr } from "./fr.js";
import type { Messages } from "./keys.js";

export { MESSAGE_KEYS } from "./keys.js";
export type { MessageKey, Messages } from "./keys.js";

/** Stored visitor texts, keyed by the exact site language they were written for. */
export type MessageOverrides = Readonly<Record<string, TextOverrides>>;

const CATALOGS: Readonly<Record<BundledLocale, Messages>> = { en, fr };

/** The bundled copy for a language, matched on its primary subtag; English when the package has none. */
export const bundledMessages = (locale: string): Messages => CATALOGS[bundledLocale(locale) ?? "en"];

/** For one language: its own overrides, then the bundled copy for it, then the bundled English. */
export const resolveMessages = (locale: string, overrides: MessageOverrides): Messages => ({
  ...bundledMessages(locale),
  ...(Object.hasOwn(overrides, locale) ? overrides[locale] : {}),
});

/**
 * The language visitors actually read for a site language, for `lang` attributes and the Turnstile widget: the
 * language itself when it has bundled copy or texts of its own, else English, whose copy is shown instead.
 */
export const shownLocale = (locale: string, overrides: MessageOverrides): string =>
  bundledLocale(locale) !== undefined || Object.keys(overrides[locale] ?? {}).length > 0 ? locale : "en";

/** Replaces `{name}` with its value; unknown placeholders stay untouched. */
export const formatMessage = (
  template: string,
  values: Readonly<Record<string, string | number>>,
): string =>
  template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : whole,
  );
