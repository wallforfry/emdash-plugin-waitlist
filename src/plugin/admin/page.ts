import type { BundledLocale } from "../../core/locales.js";
import { bundledMessages, type Messages } from "../../messages/index.js";
import { TABS, type Tab } from "./interactions.js";

export type Toast = Readonly<{ type: "success" | "error" | "info"; message: string }>;

/** One tab's blocks, and the toast of the action run on it. */
export type Panel = Readonly<{ blocks: readonly object[]; toast?: Toast }>;

/** The admin copy in the language EmDash's admin is shown in, English when the package has none for it. */
export const adminMessages = (locale: BundledLocale): Messages => bundledMessages(locale);

const TAB_LABEL = {
  subscribers: "admin.tab.subscribers",
  texts: "admin.tab.texts",
  settings: "admin.tab.settings",
} as const satisfies Readonly<Record<Tab, keyof Messages>>;

export type PageView = Readonly<{
  messages: Messages;
  /** The tab the interaction came from, which the page opens on. */
  tab: Tab;
  panels: Readonly<Record<Tab, readonly object[]>>;
  toast?: Toast;
}>;

/**
 * The admin keeps the open tab in client state, seeded from `default_tab` when the block mounts, and keys each block
 * by its `block_id`. The id names the tab, so a response for another tab remounts the block on it.
 */
export const renderPage = ({ messages, tab, panels, toast }: PageView) => ({
  blocks: [
    { type: "header", text: messages["admin.title"] },
    {
      type: "tab",
      block_id: `tabs.${tab}`,
      default_tab: TABS.indexOf(tab),
      panels: TABS.map((panel) => ({ label: messages[TAB_LABEL[panel]], blocks: panels[panel] })),
    },
  ],
  ...(toast === undefined ? {} : { toast }),
});
