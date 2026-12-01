import type { Settings } from "../core/settings.js";
import { en } from "./en.js";
import { fr } from "./fr.js";
import type { Messages } from "./keys.js";

export { MESSAGE_KEYS } from "./keys.js";
export type { MessageKey, Messages } from "./keys.js";

/** Bundled copy for the locale (English when unknown), with per-key overrides on top. */
export const resolveMessages = (locale: string, overrides: Settings["messages"] | undefined): Messages =>
  locale === "fr" ? { ...fr, ...overrides?.fr } : { ...en, ...overrides?.en };

/** Replaces `{name}` with its value; unknown placeholders stay untouched. */
export const formatMessage = (
  template: string,
  values: Readonly<Record<string, string | number>>,
): string =>
  template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : whole,
  );
