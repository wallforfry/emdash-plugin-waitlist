/** The languages the package ships copy for: its visitor texts and its admin page. */
export const BUNDLED_LOCALES = ["en", "fr"] as const;
export type BundledLocale = (typeof BUNDLED_LOCALES)[number];
export const FALLBACK_LOCALE: BundledLocale = "en";

/** EmDash's `LOCALE_CODE_PATTERN` (`emdash/src/i18n/config.ts`), which every Astro locale code it accepts matches. */
const LOCALE_TAG = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i;

export const isLocaleTag = (value: unknown): value is string => typeof value === "string" && LOCALE_TAG.test(value);

export type SiteLanguages = Readonly<{ locales: readonly string[]; defaultLocale: string }>;

/** What EmDash knows of the site's languages: its i18n config, else the single site locale. */
export type LanguageFacts = Readonly<{
  i18n: Readonly<{ locales: readonly string[]; defaultLocale: string }> | null;
  siteLocale: string | null | undefined;
}>;

const sameTag = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

const distinctTags = (tags: readonly string[]): readonly string[] =>
  tags.filter(isLocaleTag).filter((tag, index, all) => all.findIndex((other) => sameTag(other, tag)) === index);

const singleLocale = (siteLocale: string | null | undefined): string => {
  const trimmed = siteLocale?.trim() ?? "";
  return isLocaleTag(trimmed) ? (Intl.getCanonicalLocales(trimmed)[0] ?? FALLBACK_LOCALE) : FALLBACK_LOCALE;
};

/** The visitor languages and the default one. A tag EmDash would not accept is ignored. */
export const siteLanguages = ({ i18n, siteLocale }: LanguageFacts): SiteLanguages => {
  const locales = distinctTags(i18n?.locales ?? []);
  const defaultLocale = locales.find((locale) => sameTag(locale, i18n?.defaultLocale ?? "")) ?? locales[0];
  if (defaultLocale !== undefined) return { locales, defaultLocale };
  const single = singleLocale(siteLocale);
  return { locales: [single], defaultLocale: single };
};

/** The served language spelled as configured, matched without regard to case; else the default one. */
export const servedLocale = (requested: string | null | undefined, served: SiteLanguages): string =>
  served.locales.find((locale) => sameTag(locale, requested ?? "")) ?? served.defaultLocale;

/** The bundled copy for a tag, by its primary subtag: `fr-CA` reads French, `de` has none. */
export const bundledLocale = (tag: string | null | undefined): BundledLocale | undefined => {
  const primary = (tag ?? "").split("-")[0]?.toLowerCase();
  return BUNDLED_LOCALES.find((locale) => locale === primary);
};

/** The language of the admin page: the admin's own when bundled, else English. */
export const adminLocale = (uiLocale: string | null | undefined): BundledLocale => bundledLocale(uiLocale) ?? FALLBACK_LOCALE;
