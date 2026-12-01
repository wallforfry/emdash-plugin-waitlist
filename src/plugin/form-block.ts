import type { PortableTextBlockConfig } from "emdash";
import { FORM_BLOCK_FIELDS, FORM_BLOCK_TYPE, PAGE_LOCALE, SITE_DEFAULT_LOCALE } from "../core/form-block.js";
import type { SiteLanguages } from "../core/locales.js";

/** EmDash labels every block field in English, the only language a plugin can declare them in. */
const languageNames = new Intl.DisplayNames("en", { type: "language", fallback: "code" });

const languageName = (locale: string): string => `${languageNames.of(locale) ?? locale} (${locale})`;

/**
 * Block fields are fixed when the plugin is defined. EmDash's middleware records the site's i18n config before it
 * creates the plugins, so the site languages are listed when it has one; `languages` is null without it.
 */
export const formBlock = (languages: SiteLanguages | null): PortableTextBlockConfig => ({
  type: FORM_BLOCK_TYPE,
  label: "Waiting list form",
  icon: "envelope",
  category: "Forms",
  description: "Sign-up form for the waiting list",
  fields: [
    {
      type: "select",
      action_id: FORM_BLOCK_FIELDS.locale,
      label: "Language",
      options: [
        { value: PAGE_LOCALE, label: "Page language" },
        { value: SITE_DEFAULT_LOCALE, label: "Site default" },
        ...(languages?.locales ?? []).map((locale) => ({ value: locale, label: languageName(locale) })),
      ],
      initial_value: PAGE_LOCALE,
    },
    { type: "text_input", action_id: FORM_BLOCK_FIELDS.returnTo, label: "Return path", placeholder: "/thanks" },
  ],
});
