import { sha256Hex } from "../../core/crypto.js";
import { messagesKey } from "../../core/settings.js";
import { bundledLocale, languageName, type BundledLocale, type SiteLanguages } from "../../core/locales.js";
import {
  isVisitorMessageKey,
  sectionKeys,
  TEXT_SECTIONS,
  type TextOverrides,
  type TextSection,
  type TextsRefusal,
  type VisitorMessageKey,
} from "../../core/texts.js";
import { formatMessage, resolveMessages, type MessageOverrides, type Messages } from "../../messages/index.js";
import { ACTION, textsFormId } from "./interactions.js";

export type TextsView = Readonly<{
  /** The language the admin page is worded in, for the names it gives the site languages. */
  adminLocale: BundledLocale;
  languages: SiteLanguages;
  /** The site language whose texts are shown. */
  locale: string;
  overrides: MessageOverrides;
  /** The part acted on, opened when the tab renders afresh. */
  open?: TextSection;
  /** Why the stored texts of this language cannot be edited: not read this time, or invalid until discarded. */
  lock?: "unreadable" | "invalid";
  /** A fresh value after each save or restore, which remounts the part acted on with its stored values. */
  saved?: string;
}>;

const LONG_TEXTS: readonly VisitorMessageKey[] = ["form.consent", "email.body"];

const fieldLabel = (messages: Messages, key: VisitorMessageKey): string => messages[`admin.texts.label.${key}`];

/** A language's name as a menu entry: capitalised, as French writes it there and not in a sentence. */
const optionName = (adminLocale: BundledLocale, locale: string): string => {
  const name = languageName(adminLocale, locale);
  return `${name.charAt(0).toLocaleUpperCase(adminLocale)}${name.slice(1)}`;
};

const localeSelect = (messages: Messages, { adminLocale, languages, locale }: TextsView) => ({
  type: "actions",
  block_id: "texts.locale",
  elements: [
    {
      type: "select",
      action_id: ACTION.textsLocale,
      label: messages["admin.texts.language"],
      options: languages.locales.map((value) => {
        const name = optionName(adminLocale, value);
        const label = value === languages.defaultLocale ? formatMessage(messages["admin.texts.defaultLanguage"], { language: name }) : name;
        return { value, label };
      }),
      initial_value: locale,
    },
  ],
});

const discardButton = (messages: Messages, language: string, locale: string) => ({
  type: "actions",
  elements: [
    {
      type: "button",
      action_id: ACTION.textsDiscard,
      label: formatMessage(messages["admin.texts.discard"], { language }),
      style: "danger",
      value: { locale },
      confirm: {
        title: formatMessage(messages["admin.texts.discard"], { language }),
        text: formatMessage(messages["admin.texts.discardConfirm"], { key: messagesKey(locale) }),
        confirm: formatMessage(messages["admin.texts.discard"], { language }),
        deny: messages["admin.cancel"],
        style: "danger",
      },
    },
  ],
});

/** Texts not read are only reported; invalid ones can be discarded, since no later read will make them valid. */
const lockBanner = (messages: Messages, { adminLocale, locale, lock }: TextsView) => {
  if (lock === undefined) return [];
  const language = languageName(adminLocale, locale);
  const values = { language, key: messagesKey(locale) };
  return [
    {
      type: "banner",
      variant: "error",
      title: formatMessage(messages[`admin.texts.${lock}.title`], values),
      description: formatMessage(messages[`admin.texts.${lock}.description`], values),
    },
    ...(lock === "invalid" ? [discardButton(messages, language, locale)] : []),
  ];
};

const untranslatedBanner = (messages: Messages, { adminLocale, locale }: TextsView) =>
  bundledLocale(locale) === undefined
    ? [
        {
          type: "banner",
          variant: "alert",
          title: formatMessage(messages["admin.texts.untranslated.title"], { language: languageName(adminLocale, locale) }),
          description: messages["admin.texts.untranslated.description"],
        },
      ]
    : [];

const storedIn = (stored: TextOverrides, section: TextSection): string =>
  JSON.stringify(sectionKeys(section).map((key) => stored[key] ?? null));

/** Each field starts from the text visitors read now, so no greyed placeholder passes for a value. */
const sectionForm = (messages: Messages, view: TextsView, section: TextSection) => {
  const effective = resolveMessages(view.locale, view.overrides);
  const stored = view.overrides[view.locale] ?? {};
  return {
    type: "form",
    block_id: textsFormId(view.locale, section, sha256Hex(`${storedIn(stored, section)}${view.open === section ? (view.saved ?? "") : ""}`).slice(0, 16)),
    fields: sectionKeys(section).map((key) => ({
      type: "text_input",
      action_id: key,
      label: fieldLabel(messages, key),
      initial_value: effective[key],
      ...(LONG_TEXTS.includes(key) ? { multiline: true } : {}),
    })),
    submit: { label: messages["admin.texts.save"], action_id: ACTION.textsSave },
  };
};

const restoreButton = (messages: Messages, locale: string, section: TextSection) => ({
  type: "actions",
  elements: [
    {
      type: "button",
      action_id: ACTION.textsRestore,
      label: messages["admin.texts.restore"],
      value: { locale, section },
      confirm: {
        title: messages["admin.texts.restore"],
        text: messages["admin.texts.restoreConfirm"],
        confirm: messages["admin.texts.restore"],
        deny: messages["admin.cancel"],
      },
    },
  ],
});

const sectionAccordion = (messages: Messages, view: TextsView, section: TextSection) => ({
  type: "accordion",
  block_id: `texts.section:${section}`,
  label: messages[`admin.texts.section.${section}`],
  default_open: view.open === section,
  blocks: [sectionForm(messages, view, section), restoreButton(messages, view.locale, section)],
});

/** The language select, what the placeholders stand for, then one part of the visitor journey per accordion. */
export const textsTab = (messages: Messages, view: TextsView) => [
  localeSelect(messages, view),
  { type: "context", text: messages["admin.texts.placeholders"] },
  ...lockBanner(messages, view),
  ...untranslatedBanner(messages, view),
  ...TEXT_SECTIONS.map((section) => sectionAccordion(messages, view, section)),
];

type FieldRefusal = Exclude<TextsRefusal, Readonly<{ reason: "not-an-object" }>>;

const reasonText = (messages: Messages, adminLocale: BundledLocale, refusal: FieldRefusal): string => {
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
export const refusalMessage = (messages: Messages, adminLocale: BundledLocale, refusal: TextsRefusal): string => {
  if (refusal.reason === "not-an-object") return messages["admin.unreadable"];
  const field = isVisitorMessageKey(refusal.field) ? fieldLabel(messages, refusal.field) : refusal.field;
  return formatMessage(messages["admin.invalid"], { field, reason: reasonText(messages, adminLocale, refusal) });
};
