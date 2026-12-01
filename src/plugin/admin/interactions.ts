import { isLocaleTag } from "../../core/locales.js";
import { isRecord } from "../../core/record.js";
import { isTextSection, type TextSection } from "../../core/texts.js";

/** The tabs of the admin page, in their display order. */
export const TABS = ["subscribers", "texts", "settings"] as const;
export type Tab = (typeof TABS)[number];

/** Each `action_id` starts with its tab, so a response opens on the tab the interaction came from. */
export const ACTION = {
  purge: "subscribers.purge",
  delete: "subscribers.delete",
  page: "subscribers.page",
  textsLocale: "texts.locale",
  textsSave: "texts.save",
  textsRestore: "texts.restore",
  settingsSave: "settings.save",
  settingsRemoveSecret: "settings.removeSecret",
} as const;

export type SubscribersInteraction = Readonly<
  | { tab: "subscribers"; type: "load" }
  | { tab: "subscribers"; type: "purge" }
  | { tab: "subscribers"; type: "delete"; id: string }
  | { tab: "subscribers"; type: "page"; cursor: string }
>;

export type TextsInteraction = Readonly<
  | { tab: "texts"; type: "load" }
  | { tab: "texts"; type: "choose"; locale: string }
  | { tab: "texts"; type: "save"; locale: string; section: TextSection; values: Readonly<Record<string, unknown>> }
  | { tab: "texts"; type: "restore"; locale: string; section: TextSection }
>;

export type SettingsInteraction = Readonly<
  | { tab: "settings"; type: "load" }
  | { tab: "settings"; type: "save"; values: Readonly<Record<string, unknown>> }
  | { tab: "settings"; type: "removeSecret" }
>;

export type Interaction = SubscribersInteraction | TextsInteraction | SettingsInteraction;

const property = (value: unknown, name: string): unknown => (isRecord(value) ? value[name] : undefined);

const SUBSCRIBERS: Interaction = { tab: "subscribers", type: "load" };
const TEXTS: Interaction = { tab: "texts", type: "load" };
const SETTINGS: Interaction = { tab: "settings", type: "load" };

/** The Texts page of 0.2 is now a tab; its old path still opens it, so a bookmark lands there. */
const LEGACY_TEXTS_PAGES: readonly unknown[] = ["/texts", "/texts/"];

const FORM_ID_PREFIX = "texts.form:";

/**
 * The admin keeps a form's values in client state keyed by its `block_id`, and its inputs are uncontrolled: only a
 * new id makes it show new stored values. The id therefore carries the language, the section and a digest of what
 * is stored.
 */
export const textsFormId = (locale: string, section: TextSection, digest: string): string =>
  `${FORM_ID_PREFIX}${locale}:${section}:${digest}`;

const textsForm = (blockId: unknown): Readonly<{ locale: string; section: TextSection }> | undefined => {
  if (typeof blockId !== "string" || !blockId.startsWith(FORM_ID_PREFIX)) return undefined;
  const [locale, section] = blockId.slice(FORM_ID_PREFIX.length).split(":");
  return isLocaleTag(locale) && isTextSection(section) ? { locale, section } : undefined;
};

const subscribersAction = (actionId: unknown, value: unknown): Interaction => {
  switch (actionId) {
    case ACTION.purge:
      return { tab: "subscribers", type: "purge" };
    case ACTION.delete:
      return typeof value === "string" && value !== "" ? { tab: "subscribers", type: "delete", id: value } : SUBSCRIBERS;
    case ACTION.page: {
      const cursor = property(value, "cursor");
      return typeof cursor === "string" && cursor !== "" ? { tab: "subscribers", type: "page", cursor } : SUBSCRIBERS;
    }
    default:
      return SUBSCRIBERS;
  }
};

const textsAction = (actionId: unknown, value: unknown): Interaction => {
  if (actionId === ACTION.textsLocale) return isLocaleTag(value) ? { tab: "texts", type: "choose", locale: value } : TEXTS;
  const locale = property(value, "locale");
  const section = property(value, "section");
  return actionId === ACTION.textsRestore && isLocaleTag(locale) && isTextSection(section)
    ? { tab: "texts", type: "restore", locale, section }
    : TEXTS;
};

const formSubmit = (input: unknown): Interaction => {
  const actionId = property(input, "action_id");
  const values = property(input, "values");
  if (actionId === ACTION.settingsSave) return isRecord(values) ? { tab: "settings", type: "save", values } : SETTINGS;
  const form = textsForm(property(input, "block_id"));
  return actionId === ACTION.textsSave && form !== undefined && isRecord(values)
    ? { tab: "texts", type: "save", ...form, values }
    : TEXTS;
};

const tabOf = (actionId: unknown): Tab | undefined =>
  TABS.find((tab) => typeof actionId === "string" && actionId.startsWith(`${tab}.`));

const blockAction = (input: unknown): Interaction => {
  const actionId = property(input, "action_id");
  const value = property(input, "value");
  switch (tabOf(actionId)) {
    case "texts":
      return textsAction(actionId, value);
    case "settings":
      return actionId === ACTION.settingsRemoveSecret ? { tab: "settings", type: "removeSecret" } : SETTINGS;
    default:
      return subscribersAction(actionId, value);
  }
};

/** The admin posts Block Kit interactions without a schema; anything unrecognised loads the tab it came from. */
export const readInteraction = (input: unknown): Interaction => {
  switch (property(input, "type")) {
    case "block_action":
      return blockAction(input);
    case "form_submit":
      return formSubmit(input);
    default:
      return LEGACY_TEXTS_PAGES.includes(property(input, "page")) ? TEXTS : SUBSCRIBERS;
  }
};
