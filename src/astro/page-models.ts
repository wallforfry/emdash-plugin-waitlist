import {
  LINK_FIELDS,
  LINK_RESULTS,
  PAGE_PARAMS,
  ROUTE_PREFIX,
  type LinkPage,
  type LinkResult,
} from "../core/links.js";
import { servedLocale } from "../core/locales.js";
import type { Settings } from "../core/settings.js";
import { formatMessage, resolveMessages, shownLocale } from "../messages/index.js";
import type { Messages } from "../messages/index.js";
import type { BuildOptions } from "../options.js";

/**
 * The confirm and unsubscribe pages carry a token in their URL. `no-referrer` would also make the browser send
 * `Origin: null` with the page's own form post, which EmDash's CSRF check rejects.
 */
export const PAGE_HEADERS = { "Cache-Control": "no-store", "Referrer-Policy": "same-origin" } as const;

const localized = (requested: string | null, settings: Settings) => {
  const locale = servedLocale(requested, settings);
  const messages = resolveMessages(locale, settings.messages);
  const format = (key: keyof Messages) => formatMessage(messages[key], { siteName: settings.siteName });
  return { locale, lang: shownLocale(locale, settings.messages), format };
};

export type LinkPageModel = Readonly<{
  lang: string;
  title: string;
  heading: string;
  lead: string;
  button: string;
  action: string;
  stylesheet: string | null;
  fields: readonly Readonly<{ name: string; value: string }>[];
}>;

/** A GET page that changes nothing: one button posting the token back to the plugin. */
export const linkPageModel = (
  page: LinkPage,
  params: URLSearchParams,
  settings: Settings,
  options: BuildOptions,
): LinkPageModel => {
  const { locale, lang, format } = localized(params.get(PAGE_PARAMS.locale), settings);
  const heading = format(`${page}.title`);
  return {
    lang,
    title: `${heading} - ${settings.siteName}`,
    heading,
    lead: format(`${page}.lead`),
    button: format(`${page}.button`),
    action: `${ROUTE_PREFIX}/${page}`,
    stylesheet: options.stylesheet ?? null,
    fields: [
      { name: LINK_FIELDS.token, value: params.get(PAGE_PARAMS.token) ?? "" },
      { name: LINK_FIELDS.locale, value: locale },
    ],
  };
};

export type DonePageModel = Readonly<{
  lang: string;
  title: string;
  message: string;
  back: Readonly<{ label: string; href: string }>;
  stylesheet: string | null;
}>;

const linkResult = (raw: string | null): LinkResult =>
  LINK_RESULTS.find((result) => result === raw) ?? "invalid";

export const donePageModel = (params: URLSearchParams, settings: Settings, options: BuildOptions): DonePageModel => {
  const { lang, format } = localized(params.get(PAGE_PARAMS.locale), settings);
  return {
    lang,
    title: settings.siteName,
    message: format(`done.${linkResult(params.get(PAGE_PARAMS.result))}`),
    back: { label: format("done.back"), href: "/" },
    stylesheet: options.stylesheet ?? null,
  };
};
