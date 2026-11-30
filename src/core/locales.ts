export type ServedLocales<L extends string> = Readonly<{ locales: readonly L[]; defaultLocale: L }>;

/** The requested locale when the site serves it, else the default one. */
export const servedLocale = <L extends string>(requested: string | null | undefined, served: ServedLocales<L>): L =>
  served.locales.find((locale) => locale === requested) ?? served.defaultLocale;
