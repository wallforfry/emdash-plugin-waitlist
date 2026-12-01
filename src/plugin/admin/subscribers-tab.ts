import type { Subscriber } from "../../core/store.js";
import { formatMessage, type Messages } from "../../messages/index.js";
import { ACTION } from "./interactions.js";

export type SubscribersView = Readonly<{
  counts: Readonly<{ confirmed: number; pending: number }>;
  page: Readonly<{ items: readonly Readonly<{ id: string; data: Subscriber }>[]; cursor?: string }>;
  downloadUrl: string;
  downloadTtlMinutes: number;
  pendingTtlDays: number;
}>;

/** Why sign-ups need the owner's attention, shown on the Subscribers and Settings tabs alike. */
export type TurnstileState = Readonly<{ withoutSecret: boolean; secretUnreadable: boolean }>;

export const turnstileBanners = (messages: Messages, state: TurnstileState) => [
  ...(state.secretUnreadable
    ? [
        {
          type: "banner",
          variant: "error",
          title: messages["admin.signupsRefused"],
          description: messages["admin.turnstileSecretUnreadable"],
        },
      ]
    : []),
  ...(state.withoutSecret ? [{ type: "banner", variant: "alert", description: messages["admin.turnstileWithoutSecret"] }] : []),
];

const deleteButton = (messages: Messages, id: string, email: string) => ({
  type: "button",
  action_id: ACTION.delete,
  label: messages["admin.delete"],
  style: "danger",
  value: id,
  confirm: {
    title: messages["admin.delete"],
    text: formatMessage(messages["admin.deleteConfirm"], { email }),
    confirm: messages["admin.delete"],
    deny: messages["admin.cancel"],
    style: "danger",
  },
});

const subscribersTable = (messages: Messages, { page }: SubscribersView) => ({
  type: "table",
  block_id: "subscribers",
  page_action_id: ACTION.page,
  empty_text: messages["admin.empty"],
  columns: [
    { key: "email", label: messages["admin.email"] },
    { key: "status", label: messages["admin.status"], format: "badge" },
    { key: "locale", label: messages["admin.locale"] },
    { key: "createdAt", label: messages["admin.createdAt"], format: "relative_time" },
    { key: "confirmedAt", label: messages["admin.confirmedAt"], format: "relative_time" },
    { key: "actions", label: "", format: "element" },
  ],
  rows: page.items.map(({ id, data }) => ({
    email: data.email,
    status: messages[data.status === "confirmed" ? "admin.confirmed" : "admin.pending"],
    locale: data.locale,
    createdAt: data.createdAt,
    confirmedAt: data.confirmedAt,
    actions: deleteButton(messages, id, data.email),
  })),
  ...(page.cursor === undefined ? {} : { next_cursor: page.cursor }),
});

const listActions = (messages: Messages, { downloadUrl, pendingTtlDays }: SubscribersView) => ({
  type: "actions",
  elements: [
    { type: "link", label: messages["admin.download"], target: { kind: "external", url: downloadUrl }, appearance: "primary" },
    {
      type: "button",
      action_id: ACTION.purge,
      label: messages["admin.purge"],
      style: "danger",
      confirm: {
        title: messages["admin.purge"],
        text: formatMessage(messages["admin.purgeConfirm"], { days: pendingTtlDays }),
        confirm: messages["admin.purge"],
        deny: messages["admin.cancel"],
        style: "danger",
      },
    },
  ],
});

/** The counts, the list and its actions. */
export const subscribersTab = (messages: Messages, view: SubscribersView, turnstile: TurnstileState) => [
  ...turnstileBanners(messages, turnstile),
  {
    type: "stats",
    items: [
      { label: messages["admin.confirmed"], value: view.counts.confirmed },
      { label: messages["admin.pending"], value: view.counts.pending },
    ],
  },
  subscribersTable(messages, view),
  listActions(messages, view),
  { type: "context", text: formatMessage(messages["admin.downloadHint"], { minutes: view.downloadTtlMinutes }) },
];

/** Shown instead of the list when no signing secret can be had, so the owner sees what to set. */
export const unavailableSubscribersTab = (messages: Messages, reason: string) => [
  { type: "banner", variant: "error", title: messages["admin.unavailable"], description: reason },
];
