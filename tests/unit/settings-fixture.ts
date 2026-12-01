import type { SiteLanguages } from "../../src/core/locales.js";
import { readSettings, type RawSettings, type Settings } from "../../src/core/settings.js";

export const ENGLISH_ONLY: SiteLanguages = { locales: ["en"], defaultLocale: "en" };
export const EN_FR: SiteLanguages = { locales: ["en", "fr"], defaultLocale: "en" };

/** Settings as the adapters would read them for a site named Acme, in the given languages. */
export const settingsOf = (raw: RawSettings = {}, turnstileSecretSet = false, languages = ENGLISH_ONLY): Settings =>
  readSettings({ siteName: "Acme", ...raw }, { name: "", host: "acme.test", turnstileSecretSet, languages }).settings;
