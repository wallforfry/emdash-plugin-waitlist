import { randomUUID } from "node:crypto";
import type { SettingsAccess } from "emdash";
import { languageName, type BundledLocale } from "../../core/locales.js";
import { messagesKey, type Settings } from "../../core/settings.js";
import { saveSection, withoutSection, type SectionSave, type TextOverrides, type TextSection } from "../../core/texts.js";
import { bundledMessages, formatMessage, type Messages } from "../../messages/index.js";
import type { TextsInteraction } from "./interactions.js";
import type { Panel, Toast } from "./page.js";
import { refusalMessage, textsTab, type TextsView } from "./texts-tab.js";

export type TextsDeps = Readonly<{
  access: Pick<SettingsAccess, "set" | "delete">;
  settings: Settings;
  /** Languages whose stored texts could not be read: a save or a restore would overwrite them unseen. */
  unreadableTexts: readonly string[];
  /** Languages whose stored texts are invalid: locked the same way, until the owner discards them. */
  invalidTexts: readonly string[];
  messages: Messages;
  adminLocale: BundledLocale;
}>;

type Outcome = Readonly<{
  locale: string;
  overrides: Settings["messages"];
  open?: TextSection;
  /** Set after a write, so the forms remount even when the stored texts end up as they were. */
  saved?: string;
  /** Set once invalid stored texts are deleted, which unlocks the language. */
  discarded?: boolean;
  toast?: Toast;
}>;

/** A language left with no override has its key removed rather than kept empty. */
const write = async (access: TextsDeps["access"], locale: string, texts: TextOverrides): Promise<void> => {
  if (Object.keys(texts).length === 0) await access.delete(messagesKey(locale));
  else await access.set(messagesKey(locale), texts);
};

const offered = (settings: Settings, locale: string): boolean => settings.locales.includes(locale);

/** Only invalid texts can be discarded: unreadable ones may read again on the next request. */
const discard = async ({ access, settings, messages, adminLocale, invalidTexts }: TextsDeps, locale: string): Promise<Outcome> => {
  if (!invalidTexts.includes(locale)) return { locale, overrides: settings.messages };
  await access.delete(messagesKey(locale));
  const message = formatMessage(messages["admin.texts.discarded"], { language: languageName(adminLocale, locale) });
  return { locale, overrides: { ...settings.messages, [locale]: {} }, discarded: true, saved: randomUUID(), toast: { type: "success", message } };
};

const lockOf = (deps: TextsDeps, locale: string, discarded: boolean): TextsView["lock"] => {
  if (deps.unreadableTexts.includes(locale)) return "unreadable";
  return deps.invalidTexts.includes(locale) && !discarded ? "invalid" : undefined;
};

const perform = async (deps: TextsDeps, interaction: TextsInteraction): Promise<Outcome> => {
  const { settings, messages } = deps;
  const current = { locale: settings.defaultLocale, overrides: settings.messages };
  if (interaction.type === "load") return current;
  if (!offered(settings, interaction.locale)) {
    return interaction.type === "choose" ? current : { ...current, toast: { type: "error", message: messages["admin.texts.notOffered"] } };
  }
  const { locale } = interaction;
  const unchanged = { locale, overrides: settings.messages };
  if (interaction.type === "choose") return unchanged;
  if (interaction.type === "discard") return discard(deps, locale);
  const open = interaction.section;
  if (deps.unreadableTexts.includes(locale) || deps.invalidTexts.includes(locale)) {
    const message = formatMessage(messages["admin.texts.unreadableRefused"], { language: languageName(deps.adminLocale, locale) });
    return { ...unchanged, open, toast: { type: "error", message } };
  }
  const stored = settings.messages[locale] ?? {};
  const next: SectionSave =
    interaction.type === "restore"
      ? { ok: true, texts: withoutSection(stored, open) }
      : saveSection(stored, open, interaction.values, bundledMessages(locale));
  if (!next.ok) return { ...unchanged, open, toast: { type: "error", message: refusalMessage(messages, deps.adminLocale, next) } };
  await write(deps.access, locale, next.texts);
  const toast: Toast = { type: "success", message: messages[interaction.type === "restore" ? "admin.texts.restored" : "admin.texts.saved"] };
  return { locale, overrides: { ...settings.messages, [locale]: next.texts }, open, saved: randomUUID(), toast };
};

/** Applies the requested change, then renders the tab for the language acted on. */
export const runTexts = async (deps: TextsDeps, interaction: TextsInteraction): Promise<Panel> => {
  const { toast, discarded, ...view } = await perform(deps, interaction);
  const lock = lockOf(deps, view.locale, discarded === true);
  return {
    blocks: textsTab(deps.messages, {
      adminLocale: deps.adminLocale,
      languages: deps.settings,
      ...(lock === undefined ? {} : { lock }),
      ...view,
    }),
    ...(toast === undefined ? {} : { toast }),
  };
};
