import { sha256Hex } from "../core/crypto.js";
import { LOCALES, type Locale } from "../core/settings.js";
import { isVisitorMessageKey, VISITOR_MESSAGE_KEYS, type TextOverrides, type TextsRefusal, type VisitorMessageKey } from "../core/texts.js";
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
export const isTextsPage = (input: unknown): boolean => {
  const page = property(input, "page");
  return page === TEXTS_PAGE || page === `${TEXTS_PAGE}/`;
};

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

const fieldLabel = (messages: Messages, key: VisitorMessageKey): string => messages[`admin.texts.label.${key}`];

type FieldRefusal = Exclude<TextsRefusal, Readonly<{ reason: "not-an-object" }>>;

const reasonText = (messages: Messages, adminLocale: Locale, refusal: FieldRefusal): string => {
  switch (refusal.reason) {
    case "unknown-key":
      return messages["admin.texts.reason.unknownKey"];
    case "not-text":
      return messages["admin.texts.reason.notText"];
    case "too-long":
      return formatMessage(messages["admin.texts.reason.tooLong"], { max: refusal.max });
    case "missing-links": {
      const links = new Intl.ListFormat(adminLocale, { type: "conjunction" }).format(refusal.missing);
      return formatMessage(messages["admin.texts.reason.missingLinks"], { links });
    }
  }
};

/** The refusal in the admin's language, naming the field by the label the form shows. */
export const refusalMessage = (messages: Messages, adminLocale: Locale, refusal: TextsRefusal): string => {
  if (refusal.reason === "not-an-object") return messages["admin.texts.unreadable"];
  const field = isVisitorMessageKey(refusal.field) ? fieldLabel(messages, refusal.field) : refusal.field;
  return formatMessage(messages["admin.texts.invalid"], { field, reason: reasonText(messages, adminLocale, refusal) });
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
        label: fieldLabel(messages, key),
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
