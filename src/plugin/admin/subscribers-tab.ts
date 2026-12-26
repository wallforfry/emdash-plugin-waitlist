import { sourcesOf } from "../../core/sources.js";
import type { Subscriber } from "../../core/store.js";
import { formatMessage, type Messages } from "../../messages/index.js";
import type { SecretFailure } from "../secret.js";
import { ACTION } from "./interactions.js";
import { turnstileBanners, type TurnstileState } from "./turnstile-banners.js";

export type SubscribersView = Readonly<{
  counts: Readonly<{ confirmed: number; pending: number }>;
  page: Readonly<{ items: readonly Readonly<{ id: string; data: Subscriber }>[]; cursor?: string }>;
  downloadUrl: string;
  downloadTtlMinutes: number;
  pendingTtlDays: number;
}>;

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

/** The confirmed sources, then those whose owner has not confirmed them yet. */
const sourcesCell = (messages: Messages, subscriber: Subscriber): string =>
  [
    ...sourcesOf(subscriber),
    ...(subscriber.sourceRequest?.sources ?? []).map((source) => formatMessage(messages["admin.sourcePending"], { source })),
  ].join(", ");

const subscribersTable = (messages: Messages, { page }: SubscribersView) => ({
  type: "table",
  block_id: "subscribers",
  page_action_id: ACTION.page,
  empty_text: messages["admin.empty"],
  columns: [
    { key: "email", label: messages["admin.email"] },
    { key: "status", label: messages["admin.status"], format: "badge" },
    { key: "locale", label: messages["admin.locale"] },
    { key: "sources", label: messages["admin.sources"] },
    { key: "createdAt", label: messages["admin.createdAt"], format: "relative_time" },
    { key: "confirmedAt", label: messages["admin.confirmedAt"], format: "relative_time" },
    { key: "actions", label: "", format: "element" },
  ],
  rows: page.items.map(({ id, data }) => ({
    email: data.email,
    status: messages[data.status === "confirmed" ? "admin.confirmed" : "admin.pending"],
    locale: data.locale,
    sources: sourcesCell(messages, data),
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

const FAILURE_TEXT = {
  orphaned: "admin.secret.orphaned",
  unreadable: "admin.secret.unreadable",
  "not-stored": "admin.secret.notStored",
} as const satisfies Readonly<Record<SecretFailure, keyof Messages>>;

/** Shown instead of the list when no signing secret can be had, so the owner sees what to do. */
export const unavailableSubscribersTab = (messages: Messages, reason: SecretFailure) => [
  { type: "banner", variant: "error", title: messages["admin.unavailable"], description: messages[FAILURE_TEXT[reason]] },
];
