import {
  LINK_FIELDS,
  LINK_RESULTS,
  PAGE_PARAMS,
  ROUTE_PREFIX,
  type LinkPage,
  type LinkResult,
} from "../core/links.js";
import { formatMessage, resolveMessages } from "../messages/index.js";
import type { Messages } from "../messages/index.js";
import type { ResolvedOptions } from "../options.js";

/**
 * The confirm and unsubscribe pages carry a token in their URL. `no-referrer` would also make the browser send
 * `Origin: null` with the page's own form post, which EmDash's CSRF check rejects.
 */
export const PAGE_HEADERS = { "Cache-Control": "no-store", "Referrer-Policy": "same-origin" } as const;

export type Locale = ResolvedOptions["locales"][number];

/** The requested locale when the site serves it, else the default one. */
export const pageLocale = (requested: string | null | undefined, options: ResolvedOptions): Locale =>
  options.locales.find((locale) => locale === requested) ?? options.defaultLocale;

const localized = (requested: string | null, options: ResolvedOptions) => {
  const lang = pageLocale(requested, options);
  const messages = resolveMessages(lang, options.messages);
  const format = (key: keyof Messages) => formatMessage(messages[key], { siteName: options.siteName });
  return { lang, format };
};

export type LinkPageModel = Readonly<{
  lang: Locale;
  title: string;
  heading: string;
  lead: string;
  button: string;
  action: string;
  stylesheet: string | null;
  fields: readonly Readonly<{ name: string; value: string }>[];
}>;

/** A GET page that changes nothing: one button posting the token back to the plugin. */
export const linkPageModel = (page: LinkPage, params: URLSearchParams, options: ResolvedOptions): LinkPageModel => {
  const { lang, format } = localized(params.get(PAGE_PARAMS.locale), options);
  const heading = format(`${page}.title`);
  return {
    lang,
    title: `${heading} - ${options.siteName}`,
    heading,
    lead: format(`${page}.lead`),
    button: format(`${page}.button`),
    action: `${ROUTE_PREFIX}/${page}`,
    stylesheet: options.stylesheet ?? null,
    fields: [
      { name: LINK_FIELDS.token, value: params.get(PAGE_PARAMS.token) ?? "" },
      { name: LINK_FIELDS.locale, value: lang },
    ],
  };
};

export type DonePageModel = Readonly<{
  lang: Locale;
  title: string;
  message: string;
  back: Readonly<{ label: string; href: string }>;
  stylesheet: string | null;
}>;

const linkResult = (raw: string | null): LinkResult =>
  LINK_RESULTS.find((result) => result === raw) ?? "invalid";

export const donePageModel = (params: URLSearchParams, options: ResolvedOptions): DonePageModel => {
  const { lang, format } = localized(params.get(PAGE_PARAMS.locale), options);
  return {
    lang,
    title: options.siteName,
    message: format(`done.${linkResult(params.get(PAGE_PARAMS.result))}`),
    back: { label: format("done.back"), href: "/" },
    stylesheet: options.stylesheet ?? null,
  };
};
