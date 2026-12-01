import type { SubscriberStore } from "../../core/store.js";
import { countByStatus, deleteSubscriber, listSubscribers, purgePending, type Policy } from "../../core/subscribers.js";
import { signExport } from "../../core/tokens.js";
import { formatMessage, type Messages } from "../../messages/index.js";
import { EXPORT_LINK_TTL_MS } from "../policy.js";
import type { SubscribersInteraction } from "./interactions.js";
import type { Panel, Toast } from "./page.js";
import { subscribersTab } from "./subscribers-tab.js";
import type { TurnstileState } from "./turnstile-banners.js";

export type SubscribersDeps = Readonly<{
  store: SubscriberStore;
  policy: Policy;
  pendingTtlDays: number;
  turnstile: TurnstileState;
  messages: Messages;
  now: Date;
  /** Absolute URL of the public `export-download` route. */
  downloadEndpoint: string;
}>;

const signedDownloadUrl = (deps: SubscribersDeps): string => {
  const expiresAt = deps.now.getTime() + EXPORT_LINK_TTL_MS;
  const query = new URLSearchParams({ exp: String(expiresAt), sig: signExport(deps.policy.secret, expiresAt) });
  return `${deps.downloadEndpoint}?${query.toString()}`;
};

const perform = async (deps: SubscribersDeps, interaction: SubscribersInteraction): Promise<Toast | undefined> => {
  const { messages } = deps;
  switch (interaction.type) {
    case "purge": {
      const count = await purgePending(deps.store, deps.policy, { now: deps.now });
      return { type: "success", message: formatMessage(messages["admin.purged"], { count }) };
    }
    case "delete":
      return (await deleteSubscriber(deps.store, interaction.id))
        ? { type: "success", message: messages["admin.deleted"] }
        : { type: "info", message: messages["admin.missing"] };
    default:
      return undefined;
  }
};

/** EmDash's storage throws this, by name, for a cursor it can no longer resolve. */
const isInvalidCursor = (error: unknown): boolean => error instanceof Error && error.name === "InvalidCursorError";

type Listing = Readonly<{ page: Awaited<ReturnType<typeof listSubscribers>>; toast?: Toast }>;

const list = async (deps: SubscribersDeps, interaction: SubscribersInteraction): Promise<Listing> => {
  if (interaction.type !== "page") return { page: await listSubscribers(deps.store) };
  try {
    return { page: await listSubscribers(deps.store, interaction.cursor) };
  } catch (error) {
    if (!isInvalidCursor(error)) throw error;
    return { page: await listSubscribers(deps.store), toast: { type: "info", message: deps.messages["admin.staleCursor"] } };
  }
};

/** Runs the requested action, then renders the tab as it stands after it. */
export const runSubscribers = async (deps: SubscribersDeps, interaction: SubscribersInteraction): Promise<Panel> => {
  const actionToast = await perform(deps, interaction);
  const [counts, listing] = await Promise.all([countByStatus(deps.store), list(deps, interaction)]);
  const toast = actionToast ?? listing.toast;
  const view = {
    counts,
    page: listing.page,
    downloadUrl: signedDownloadUrl(deps),
    downloadTtlMinutes: EXPORT_LINK_TTL_MS / 60_000,
    pendingTtlDays: deps.pendingTtlDays,
  };
  return { blocks: subscribersTab(deps.messages, view, deps.turnstile), ...(toast === undefined ? {} : { toast }) };
};
