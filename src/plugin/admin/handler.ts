import { randomUUID } from "node:crypto";
import type { SettingsAccess } from "emdash";
import type { BundledLocale } from "../../core/locales.js";
import type { SubscriberStore } from "../../core/store.js";
import type { Messages } from "../../messages/index.js";
import { policyOf } from "../policy.js";
import type { SecretOutcome } from "../secret.js";
import type { LoadedSettings } from "../settings.js";
import {
  readInteraction,
  type Interaction,
  type SettingsInteraction,
  type SubscribersInteraction,
  type TextsInteraction,
} from "./interactions.js";
import { renderPage, type Panel, type Toast } from "./page.js";
import { performSettings } from "./settings-actions.js";
import { settingsTab } from "./settings-tab.js";
import { runSubscribers } from "./subscribers-actions.js";
import { unavailableSubscribersTab } from "./subscribers-tab.js";
import { runTexts } from "./texts-actions.js";
import type { TurnstileState } from "./turnstile-banners.js";

export type AdminDeps = Readonly<{
  loaded: LoadedSettings;
  /** Reads the settings again, once the Settings tab has written them. */
  reload: () => Promise<LoadedSettings>;
  /** The signing secret, which the Subscribers tab needs and the others do not. */
  secret: SecretOutcome;
  store: SubscriberStore;
  /** Where the Texts and Settings tabs write. */
  access: Pick<SettingsAccess, "set" | "delete">;
  /** The language of EmDash's admin, when the package has copy for it, and that copy. */
  adminLocale: BundledLocale;
  messages: Messages;
  now: Date;
  /** Absolute URL of the public `export-download` route. */
  downloadEndpoint: string;
}>;

const turnstileState = ({ settings, turnstileSecret }: LoadedSettings): TurnstileState => ({
  withoutSecret: settings.turnstileSiteKeyWithoutSecret,
  secretUnreadable: turnstileSecret.kind === "unreadable" && settings.turnstile !== false,
});

const subscribersPanel = async (deps: AdminDeps, loaded: LoadedSettings, interaction: SubscribersInteraction): Promise<Panel> => {
  if (!deps.secret.ok) return { blocks: unavailableSubscribersTab(deps.messages, deps.secret.reason) };
  return runSubscribers(
    {
      store: deps.store,
      policy: policyOf(loaded.settings, deps.secret.secret),
      pendingTtlDays: loaded.settings.pendingTtlDays,
      turnstile: turnstileState(loaded),
      messages: deps.messages,
      now: deps.now,
      downloadEndpoint: deps.downloadEndpoint,
    },
    interaction,
  );
};

const textsPanel = (deps: AdminDeps, loaded: LoadedSettings, interaction: TextsInteraction): Promise<Panel> =>
  runTexts(
    {
      access: deps.access,
      settings: loaded.settings,
      unreadableTexts: loaded.unreadableTexts,
      invalidTexts: loaded.invalidTexts,
      messages: deps.messages,
      adminLocale: deps.adminLocale,
    },
    interaction,
  );

const settingsPanel = (deps: AdminDeps, { loaded, saved }: Settled): readonly object[] =>
  settingsTab(deps.messages, {
    stored: loaded.stored,
    defaultSiteName: loaded.defaultSiteName,
    secretStored: loaded.turnstileSecret.kind !== "unset",
    turnstile: turnstileState(loaded),
    ...(saved === undefined ? {} : { saved }),
  });

type Settled = Readonly<{ loaded: LoadedSettings; saved?: string; toast?: Toast }>;

/** The Settings tab writes before anything renders, so every tab shows the settings as saved. */
const settle = async (deps: AdminDeps, interaction: SettingsInteraction): Promise<Settled> => {
  const { written, toast } = await performSettings({ access: deps.access, loaded: deps.loaded, messages: deps.messages }, interaction);
  const settled = written ? { loaded: await deps.reload(), saved: randomUUID() } : { loaded: deps.loaded };
  return { ...settled, ...(toast === undefined ? {} : { toast }) };
};

const SUBSCRIBERS: SubscribersInteraction = { tab: "subscribers", type: "load" };
const TEXTS: TextsInteraction = { tab: "texts", type: "load" };

/** Only the tab acted on runs its action; the others render as they stand. */
const panels = async (deps: AdminDeps, interaction: Interaction) => {
  const settled: Settled = interaction.tab === "settings" ? await settle(deps, interaction) : { loaded: deps.loaded };
  const [subscribers, texts] = await Promise.all([
    subscribersPanel(deps, settled.loaded, interaction.tab === "subscribers" ? interaction : SUBSCRIBERS),
    textsPanel(deps, settled.loaded, interaction.tab === "texts" ? interaction : TEXTS),
  ]);
  const toast = { subscribers: subscribers.toast, texts: texts.toast, settings: settled.toast }[interaction.tab];
  const rendered = { subscribers: subscribers.blocks, texts: texts.blocks, settings: settingsPanel(deps, settled) };
  return { panels: rendered, ...(toast === undefined ? {} : { toast }) };
};

/** Runs the requested action on its tab, then renders the whole page, opened on that tab. */
export const handleAdmin = async (deps: AdminDeps, input: unknown) => {
  const interaction = readInteraction(input);
  return renderPage({ messages: deps.messages, tab: interaction.tab, ...(await panels(deps, interaction)) });
};
