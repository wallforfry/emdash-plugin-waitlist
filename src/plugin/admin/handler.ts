import type { Settings } from "../../core/settings.js";
import type { SubscriberStore } from "../../core/store.js";
import type { Messages } from "../../messages/index.js";
import { policyOf } from "../policy.js";
import type { SecretOutcome } from "../secret.js";
import type { TurnstileSecret } from "../settings.js";
import type { SettingsAccess } from "emdash";
import type { BundledLocale } from "../../core/locales.js";
import { readInteraction, type Interaction, type SubscribersInteraction, type TextsInteraction } from "./interactions.js";
import { renderPage, type Panel } from "./page.js";
import { runSubscribers } from "./subscribers-actions.js";
import { unavailableSubscribersTab, type TurnstileState } from "./subscribers-tab.js";
import { runTexts } from "./texts-actions.js";

export type AdminDeps = Readonly<{
  settings: Settings;
  turnstileSecret: TurnstileSecret;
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

const turnstileState = ({ settings, turnstileSecret }: AdminDeps): TurnstileState => ({
  withoutSecret: settings.turnstileSiteKeyWithoutSecret,
  secretUnreadable: turnstileSecret.kind === "unreadable" && settings.turnstile !== false,
});

const subscribersPanel = async (deps: AdminDeps, interaction: SubscribersInteraction): Promise<Panel> => {
  if (!deps.secret.ok) return { blocks: unavailableSubscribersTab(deps.messages, deps.secret.reason) };
  return runSubscribers(
    {
      store: deps.store,
      policy: policyOf(deps.settings, deps.secret.secret),
      pendingTtlDays: deps.settings.pendingTtlDays,
      turnstile: turnstileState(deps),
      messages: deps.messages,
      now: deps.now,
      downloadEndpoint: deps.downloadEndpoint,
    },
    interaction,
  );
};

const SUBSCRIBERS: SubscribersInteraction = { tab: "subscribers", type: "load" };
const TEXTS: TextsInteraction = { tab: "texts", type: "load" };

const textsPanel = (deps: AdminDeps, interaction: TextsInteraction): Promise<Panel> =>
  runTexts({ access: deps.access, settings: deps.settings, messages: deps.messages, adminLocale: deps.adminLocale }, interaction);

/** Only the tab acted on runs its action; the others render as they stand. */
const panels = async (deps: AdminDeps, interaction: Interaction) => {
  const [subscribers, texts] = await Promise.all([
    subscribersPanel(deps, interaction.tab === "subscribers" ? interaction : SUBSCRIBERS),
    textsPanel(deps, interaction.tab === "texts" ? interaction : TEXTS),
  ]);
  const acted = interaction.tab === "subscribers" ? subscribers : texts;
  return { panels: { subscribers: subscribers.blocks, texts: texts.blocks }, toast: acted.toast };
};

/** Runs the requested action on its tab, then renders the whole page, opened on that tab. */
export const handleAdmin = async (deps: AdminDeps, input: unknown) => {
  const interaction = readInteraction(input);
  const { panels: rendered, toast } = await panels(deps, interaction);
  return renderPage({
    messages: deps.messages,
    tab: interaction.tab,
    panels: rendered,
    ...(toast === undefined ? {} : { toast }),
  });
};
