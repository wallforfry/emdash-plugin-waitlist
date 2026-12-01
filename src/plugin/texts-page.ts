import type { SettingsAccess } from "emdash";
import { sha256Hex } from "../core/crypto.js";
import { servedLocale } from "../core/locales.js";
import { LOCALES, type Locale, type Settings } from "../core/settings.js";
import { validateTexts, VISITOR_MESSAGE_KEYS, type TextOverrides } from "../core/texts.js";
import { formatMessage, resolveMessages, type Messages } from "../messages/index.js";
import type { Toast } from "./admin-page.js";

export const TEXTS_PAGE = "/texts";

export const TEXTS_ACTION = { locale: "texts.locale", save: "texts.save", reset: "texts.reset" } as const;

export type TextsInteraction = Readonly<
  | { type: "load" }
  | { type: "choose"; locale: Locale }
  | { type: "save"; locale: Locale; values: Readonly<Record<string, unknown>> }
  | { type: "reset"; locale: Locale }
>;

const LOAD: TextsInteraction = { type: "load" };

const FORM_ID_PREFIX = "texts.form:";

const property = (value: unknown, name: string): unknown =>
  typeof value === "object" && value !== null && name in value ? Reflect.get(value, name) : undefined;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const asLocale = (value: unknown): Locale | undefined => LOCALES.find((locale) => locale === value);

/**
 * The admin keeps a form's values in client state keyed by its `block_id`, and its inputs are uncontrolled: only a
 * new id makes it show new stored values. The id therefore carries the language and a digest of what is stored.
 */
const formBlockId = (locale: Locale, stored: TextOverrides): string =>
  `${FORM_ID_PREFIX}${locale}:${sha256Hex(JSON.stringify(stored)).slice(0, 16)}`;

const localeOfForm = (blockId: unknown): Locale | undefined =>
  typeof blockId === "string" && blockId.startsWith(FORM_ID_PREFIX)
    ? asLocale(blockId.slice(FORM_ID_PREFIX.length).split(":")[0])
    : undefined;

/** The admin posts every interaction with its page path; this page's controls are read here, anything else loads it. */
export const isTextsPage = (input: unknown): boolean => property(input, "page") === TEXTS_PAGE;

export const readTextsInteraction = (input: unknown): TextsInteraction => {
  const type = property(input, "type");
  const actionId = property(input, "action_id");
  if (type === "form_submit" && actionId === TEXTS_ACTION.save) {
    const locale = localeOfForm(property(input, "block_id"));
    const values = property(input, "values");
    return locale !== undefined && isRecord(values) ? { type: "save", locale, values } : LOAD;
  }
  if (type !== "block_action") return LOAD;
  const locale = asLocale(property(input, "value"));
  if (locale === undefined) return LOAD;
  switch (actionId) {
    case TEXTS_ACTION.locale:
      return { type: "choose", locale };
    case TEXTS_ACTION.reset:
      return { type: "reset", locale };
    default:
      return LOAD;
  }
};

export type TextsView = Readonly<{
  messages: Messages;
  locales: readonly Locale[];
  locale: Locale;
  stored: TextOverrides;
  toast?: Toast;
}>;

const localeSelect = ({ messages, locales, locale }: TextsView) => ({
  type: "actions",
  block_id: "texts.locale",
  elements: [
    {
      type: "select",
      action_id: TEXTS_ACTION.locale,
      label: messages["admin.texts.language"],
      options: locales.map((value) => ({ value, label: messages[`admin.texts.${value}`] })),
      initial_value: locale,
    },
  ],
});

const textsForm = ({ messages, locale, stored }: TextsView) => {
  const bundled = resolveMessages(locale, undefined);
  return {
    type: "form",
    block_id: formBlockId(locale, stored),
    fields: VISITOR_MESSAGE_KEYS.map((key) => {
      const value = stored[key];
      return {
        type: "text_input",
        action_id: key,
        label: key,
        placeholder: bundled[key],
        ...(key === "email.body" ? { multiline: true } : {}),
        ...(value === undefined ? {} : { initial_value: value }),
      };
    }),
    submit: { label: messages["admin.texts.save"], action_id: TEXTS_ACTION.save },
  };
};

const resetButton = ({ messages, locale }: TextsView) => ({
  type: "actions",
  block_id: "texts.reset",
  elements: [
    {
      type: "button",
      action_id: TEXTS_ACTION.reset,
      label: messages["admin.texts.reset"],
      style: "danger",
      value: locale,
      confirm: {
        title: messages["admin.texts.reset"],
        text: messages["admin.texts.resetConfirm"],
        confirm: messages["admin.texts.reset"],
        deny: messages["admin.cancel"],
        style: "danger",
      },
    },
  ],
});

export const renderTextsPage = (view: TextsView) => ({
  blocks: [
    { type: "header", text: view.messages["admin.texts.title"] },
    localeSelect(view),
    { type: "context", text: view.messages["admin.texts.hint"] },
    textsForm(view),
    resetButton(view),
  ],
  ...(view.toast === undefined ? {} : { toast: view.toast }),
});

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
    const message = formatMessage(messages["admin.texts.invalid"], { field: validated.field, reason: validated.reason });
    return { ...unchanged, toast: { type: "error", message } };
  }
  await settings.set(`messages.${locale}`, validated.texts);
  return { locale, stored: validated.texts, toast: { type: "success", message: messages["admin.texts.saved"] } };
};

/** Applies the requested change, then renders the page for the language acted on. */
export const handleTexts = async (deps: TextsDeps, input: unknown) => {
  const outcome = await perform(deps, readTextsInteraction(input));
  return renderTextsPage({ messages: deps.messages, locales: deps.current.locales, ...outcome });
};
