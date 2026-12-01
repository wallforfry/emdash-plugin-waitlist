import { sha256Hex } from "../../core/crypto.js";
import type { SettingsRefusal } from "../../core/settings-form.js";
import {
  DEFAULT_PENDING_TTL_DAYS,
  DEFAULT_PURGE_SCHEDULE,
  PENDING_TTL_DAYS_RANGE,
  type StoredSettings,
} from "../../core/settings.js";
import { formatMessage, type Messages } from "../../messages/index.js";
import { ACTION } from "./interactions.js";
import { turnstileBanners, type TurnstileState } from "./turnstile-banners.js";

export type SettingsView = Readonly<{
  stored: StoredSettings;
  /** The site name used while none is stored, shown as the empty field's placeholder. */
  defaultSiteName: string;
  /** Whether a Turnstile secret is stored, readable or not. Its value never leaves the server. */
  secretStored: boolean;
  turnstile: TurnstileState;
  /** A fresh value after each save, so the form remounts, the secret field back to its "stored" state. */
  saved?: string;
}>;

const LABEL = {
  siteName: "admin.settings.siteName",
  replyTo: "admin.settings.replyTo",
  pendingTtlDays: "admin.settings.pendingTtlDays",
  purgeSchedule: "admin.settings.purgeSchedule",
  turnstileSiteKey: "admin.settings.turnstileSiteKey",
  turnstileSecretKey: "admin.settings.turnstileSecretKey",
} as const satisfies Readonly<Record<Exclude<SettingsRefusal["field"], "form">, keyof Messages>>;

const textField = (messages: Messages, key: "siteName" | "replyTo" | "purgeSchedule" | "turnstileSiteKey", value: string | undefined) => ({
  type: "text_input",
  action_id: key,
  label: messages[LABEL[key]],
  ...(value === undefined ? {} : { initial_value: value }),
});

/**
 * The admin keeps a form's values in client state keyed by its `block_id`; the id carries a digest of what is stored,
 * so a save renders the form afresh, the secret field back to its "stored" state.
 */
const settingsForm = (messages: Messages, { stored, defaultSiteName, secretStored, saved }: SettingsView) => ({
  type: "form",
  block_id: `settings.form:${sha256Hex(JSON.stringify([stored, secretStored, saved ?? ""])).slice(0, 16)}`,
  fields: [
    { ...textField(messages, "siteName", stored.siteName), placeholder: defaultSiteName },
    textField(messages, "replyTo", stored.replyTo),
    {
      type: "number_input",
      action_id: "pendingTtlDays",
      label: messages[LABEL.pendingTtlDays],
      initial_value: stored.pendingTtlDays ?? DEFAULT_PENDING_TTL_DAYS,
      ...PENDING_TTL_DAYS_RANGE,
    },
    textField(messages, "purgeSchedule", stored.purgeSchedule ?? DEFAULT_PURGE_SCHEDULE),
    textField(messages, "turnstileSiteKey", stored.turnstileSiteKey),
    { type: "secret_input", action_id: "turnstileSecretKey", label: messages[LABEL.turnstileSecretKey], has_value: secretStored },
  ],
  submit: { label: messages["admin.settings.save"], action_id: ACTION.settingsSave },
});

const removeSecretButton = (messages: Messages) => ({
  type: "actions",
  elements: [
    {
      type: "button",
      action_id: ACTION.settingsRemoveSecret,
      label: messages["admin.settings.removeSecret"],
      style: "danger",
      confirm: {
        title: messages["admin.settings.removeSecret"],
        text: messages["admin.settings.removeSecretConfirm"],
        confirm: messages["admin.settings.removeSecret"],
        deny: messages["admin.cancel"],
        style: "danger",
      },
    },
  ],
});

/** The Turnstile banners, the settings form, what an empty field means, and the removal of a stored secret. */
export const settingsTab = (messages: Messages, view: SettingsView) => [
  ...turnstileBanners(messages, view.turnstile),
  settingsForm(messages, view),
  {
    type: "context",
    text: formatMessage(messages["admin.settings.hint"], { days: DEFAULT_PENDING_TTL_DAYS, schedule: DEFAULT_PURGE_SCHEDULE }),
  },
  ...(view.secretStored ? [removeSecretButton(messages)] : []),
];

const reasonText = (messages: Messages, field: Exclude<SettingsRefusal["field"], "form">): string => {
  switch (field) {
    case "replyTo":
      return messages["admin.settings.reason.replyTo"];
    case "pendingTtlDays":
      return formatMessage(messages["admin.settings.reason.pendingTtlDays"], PENDING_TTL_DAYS_RANGE);
    case "purgeSchedule":
      return formatMessage(messages["admin.settings.reason.purgeSchedule"], { schedule: DEFAULT_PURGE_SCHEDULE });
    default:
      return messages["admin.settings.reason.invalid"];
  }
};

/** The refusal in the admin's language, naming the field by the label the form shows. */
export const settingsRefusalMessage = (messages: Messages, { field }: SettingsRefusal): string =>
  field === "form"
    ? messages["admin.unreadable"]
    : formatMessage(messages["admin.invalid"], { field: messages[LABEL[field]], reason: reasonText(messages, field) });
