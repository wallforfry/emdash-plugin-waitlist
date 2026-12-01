import type { Subscriber } from "../core/store.js";
import { formatMessage, type Messages } from "../messages/index.js";
import { TURNSTILE_SECRET_UNREADABLE } from "./settings.js";

export const ACTION = { purge: "purge", delete: "delete", page: "page" } as const;

export type Interaction = Readonly<
  | { type: "load" }
  | { type: "purge" }
  | { type: "delete"; id: string }
  | { type: "page"; cursor: string }
>;

export type Toast = Readonly<{ type: "success" | "error" | "info"; message: string }>;

export type AdminView = Readonly<{
  messages: Messages;
  counts: Readonly<{ confirmed: number; pending: number }>;
  page: Readonly<{ items: readonly Readonly<{ id: string; data: Subscriber }>[]; cursor?: string }>;
  downloadUrl: string;
  downloadTtlMinutes: number;
  pendingTtlDays: number;
  turnstileWithoutSecret: boolean;
  turnstileSecretUnreadable: boolean;
  toast?: Toast;
}>;

const LOAD: Interaction = { type: "load" };

const property = (value: unknown, name: string): unknown =>
  typeof value === "object" && value !== null && name in value ? Reflect.get(value, name) : undefined;

/** The admin posts Block Kit interactions without a schema; anything unrecognised renders the first page. */
export const readInteraction = (input: unknown): Interaction => {
  if (property(input, "type") !== "block_action") return LOAD;
  const value = property(input, "value");
  switch (property(input, "action_id")) {
    case ACTION.purge:
      return { type: "purge" };
    case ACTION.delete:
      return typeof value === "string" && value !== "" ? { type: "delete", id: value } : LOAD;
    case ACTION.page: {
      const cursor = property(value, "cursor");
      return typeof cursor === "string" && cursor !== "" ? { type: "page", cursor } : LOAD;
    }
    default:
      return LOAD;
  }
};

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

const subscribersTable = ({ messages, page }: AdminView) => ({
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

const listActions = ({ messages, downloadUrl, pendingTtlDays }: AdminView) => ({
  type: "actions",
  elements: [
    {
      type: "link",
      label: messages["admin.download"],
      target: { kind: "external", url: downloadUrl },
      appearance: "primary",
    },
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

/** The Block Kit response of the admin page. */
export const renderAdminPage = (view: AdminView) => ({
  blocks: [
    { type: "header", text: view.messages["admin.title"] },
    ...(view.turnstileSecretUnreadable
      ? [
          {
            type: "banner",
            variant: "error",
            title: view.messages["admin.signupsRefused"],
            description: TURNSTILE_SECRET_UNREADABLE,
          },
        ]
      : []),
    ...(view.turnstileWithoutSecret
      ? [{ type: "banner", variant: "alert", description: view.messages["admin.turnstileWithoutSecret"] }]
      : []),
    {
      type: "stats",
      items: [
        { label: view.messages["admin.confirmed"], value: view.counts.confirmed },
        { label: view.messages["admin.pending"], value: view.counts.pending },
      ],
    },
    subscribersTable(view),
    listActions(view),
    { type: "context", text: formatMessage(view.messages["admin.downloadHint"], { minutes: view.downloadTtlMinutes }) },
  ],
  ...(view.toast === undefined ? {} : { toast: view.toast }),
});

/** Shown instead of the list when no signing secret can be had, so the owner sees what to set. */
export const renderUnavailableAdminPage = (messages: Messages, reason: string) => ({
  blocks: [
    { type: "header", text: messages["admin.title"] },
    { type: "banner", variant: "error", title: messages["admin.unavailable"], description: reason },
  ],
});
