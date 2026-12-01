import type { PortableTextBlockConfig } from "emdash";
import { FORM_BLOCK_FIELDS, FORM_BLOCK_TYPE, SITE_DEFAULT_LOCALE } from "../core/form-block.js";
import { LOCALES } from "../core/settings.js";
import { localeLabel } from "./settings.js";

/** Block fields are fixed when the plugin is defined, so the language list is static, not the configured one. */
export const FORM_BLOCK: PortableTextBlockConfig = {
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
        { value: SITE_DEFAULT_LOCALE, label: "Site default" },
        ...LOCALES.map((locale) => ({ value: locale, label: localeLabel(locale) })),
      ],
      initial_value: SITE_DEFAULT_LOCALE,
    },
    { type: "text_input", action_id: FORM_BLOCK_FIELDS.returnTo, label: "Return path", placeholder: "/thanks" },
  ],
};
