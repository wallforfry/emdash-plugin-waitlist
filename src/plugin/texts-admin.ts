import type { SettingsAccess } from "emdash";
import { servedLocale } from "../core/locales.js";
import type { Locale, Settings } from "../core/settings.js";
import { validateTexts, type TextOverrides } from "../core/texts.js";
import type { Messages } from "../messages/index.js";
import type { Toast } from "./admin-page.js";
import { readTextsInteraction, refusalMessage, renderTextsPage, type TextsInteraction } from "./texts-page.js";

export type TextsDeps = Readonly<{
  settings: Pick<SettingsAccess, "set" | "delete">;
  current: Settings;
  /** The admin copy, in the site's default language. */
  messages: Messages;
}>;

type Outcome = Readonly<{ locale: Locale; stored: TextOverrides; toast?: Toast }>;

const storedOf = (current: Settings, locale: Locale): TextOverrides => current.messages[locale] ?? {};

const perform = async ({ settings, current, messages }: TextsDeps, interaction: TextsInteraction): Promise<Outcome> => {
  if (interaction.type === "load") return { locale: current.defaultLocale, stored: storedOf(current, current.defaultLocale) };
  const locale = servedLocale(interaction.locale, current);
  const unchanged = { locale, stored: storedOf(current, locale) };
  if (interaction.type === "choose") return unchanged;
  if (locale !== interaction.locale) return { ...unchanged, toast: { type: "error", message: messages["admin.texts.notOffered"] } };
  if (interaction.type === "reset") {
    await settings.delete(`messages.${locale}`);
    return { locale, stored: {}, toast: { type: "success", message: messages["admin.texts.resetDone"] } };
  }
  const validated = validateTexts(interaction.values);
  if (!validated.ok) {
    return { ...unchanged, toast: { type: "error", message: refusalMessage(messages, current.defaultLocale, validated) } };
  }
  await settings.set(`messages.${locale}`, validated.texts);
  return { locale, stored: validated.texts, toast: { type: "success", message: messages["admin.texts.saved"] } };
};

/** Applies the requested change, then renders the page for the language acted on. */
export const handleTexts = async (deps: TextsDeps, input: unknown) => {
  const outcome = await perform(deps, readTextsInteraction(input));
  return renderTextsPage({ messages: deps.messages, locales: deps.current.locales, ...outcome });
};
