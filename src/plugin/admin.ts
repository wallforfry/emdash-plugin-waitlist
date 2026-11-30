import type { SubscriberStore } from "../core/store.js";
import { countByStatus, deleteSubscriber, listConfirmed, purgePending, type Policy } from "../core/subscribers.js";
import { signExport } from "../core/tokens.js";
import { formatMessage, type Messages } from "../messages/index.js";
import { readInteraction, renderAdminPage, type Interaction, type Toast } from "./admin-page.js";
import { EXPORT_LINK_TTL_MS } from "./policy.js";

export type AdminDeps = Readonly<{
  store: SubscriberStore;
  policy: Policy;
  pendingTtlDays: number;
  messages: Messages;
  now: Date;
  /** Absolute URL of the public `export-download` route. */
  downloadEndpoint: string;
}>;

const signedDownloadUrl = (deps: AdminDeps): string => {
  const expiresAt = deps.now.getTime() + EXPORT_LINK_TTL_MS;
  const query = new URLSearchParams({ exp: String(expiresAt), sig: signExport(deps.policy.secret, expiresAt) });
  return `${deps.downloadEndpoint}?${query.toString()}`;
};

const perform = async (deps: AdminDeps, interaction: Interaction): Promise<Toast | undefined> => {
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

/** Runs the requested action, then renders the page as it stands after it. */
export const handleAdmin = async (deps: AdminDeps, input: unknown) => {
  const interaction = readInteraction(input);
  const toast = await perform(deps, interaction);
  const [counts, page] = await Promise.all([
    countByStatus(deps.store),
    listConfirmed(deps.store, interaction.type === "page" ? interaction.cursor : undefined),
  ]);
  return renderAdminPage({
    messages: deps.messages,
    counts,
    page,
    downloadUrl: signedDownloadUrl(deps),
    pendingTtlDays: deps.pendingTtlDays,
    ...(toast === undefined ? {} : { toast }),
  });
};
