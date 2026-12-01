/** The languages the package ships copy for: its visitor texts and its admin page. */
const BUNDLED_LOCALES = ["en", "fr"] as const;
export type BundledLocale = (typeof BUNDLED_LOCALES)[number];
const FALLBACK_LOCALE: BundledLocale = "en";

/** EmDash's `LOCALE_CODE_PATTERN` (`emdash/src/i18n/config.ts`), which every Astro locale code it accepts matches. */
const LOCALE_TAG = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i;

/** ICU refuses some tags the pattern lets through, such as `en-12`, and every `Intl` API then throws on them. */
const canonicalTag = (tag: string): string | undefined => {
  try {
    return Intl.getCanonicalLocales(tag)[0];
  } catch (error) {
    if (error instanceof RangeError) return undefined;
    throw error;
  }
};

export const isLocaleTag = (value: unknown): value is string =>
  typeof value === "string" && LOCALE_TAG.test(value) && canonicalTag(value) !== undefined;

export type SiteLanguages = Readonly<{ locales: readonly string[]; defaultLocale: string }>;

/** What EmDash knows of the site's languages: its i18n config, else the single site locale. */
type LanguageFacts = Readonly<{
  i18n: Readonly<{ locales: readonly string[]; defaultLocale: string }> | null;
  siteLocale: string | null | undefined;
}>;

const sameTag = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

const distinctTags = (tags: readonly string[]): readonly string[] =>
  tags.filter(isLocaleTag).filter((tag, index, all) => all.findIndex((other) => sameTag(other, tag)) === index);

const singleLocale = (siteLocale: string | null | undefined): string => {
  const trimmed = siteLocale?.trim() ?? "";
  return (isLocaleTag(trimmed) ? canonicalTag(trimmed) : undefined) ?? FALLBACK_LOCALE;
};

/** The visitor languages and the default one. A tag EmDash would not accept is ignored. */
export const siteLanguages = ({ i18n, siteLocale }: LanguageFacts): SiteLanguages => {
  const locales = distinctTags(i18n?.locales ?? []);
  const defaultLocale = locales.find((locale) => sameTag(locale, i18n?.defaultLocale ?? "")) ?? locales[0];
  if (defaultLocale !== undefined) return { locales, defaultLocale };
  const single = singleLocale(siteLocale);
  return { locales: [single], defaultLocale: single };
};

/** The site language a tag names, matched without regard to case and spelled as configured; none when it has no such language. */
export const offeredLocale = (
  requested: string | null | undefined,
  served: Pick<SiteLanguages, "locales">,
): string | undefined =>
  served.locales.find((locale) => sameTag(locale, requested ?? ""));

/** The served language spelled as configured, matched without regard to case; else the default one. */
export const servedLocale = (requested: string | null | undefined, served: SiteLanguages): string =>
  offeredLocale(requested, served) ?? served.defaultLocale;

/** The bundled copy for a tag, by its primary subtag: `fr-CA` reads French, `de` has none. */
export const bundledLocale = (tag: string | null | undefined): BundledLocale | undefined => {
  const primary = (tag ?? "").split("-")[0]?.toLowerCase();
  return BUNDLED_LOCALES.find((locale) => locale === primary);
};

/** The language of the admin page: the admin's own when bundled, else English. */
export const adminLocale = (uiLocale: string | null | undefined): BundledLocale => bundledLocale(uiLocale) ?? FALLBACK_LOCALE;

/** A language's name in `inLocale`, or its code when the runtime's ICU data cannot name it. */
export const languageName = (inLocale: string, locale: string): string => {
  try {
    return new Intl.DisplayNames([inLocale], { type: "language", fallback: "code" }).of(locale) ?? locale;
  } catch (error) {
    if (error instanceof RangeError) return locale;
    throw error;
  }
};
