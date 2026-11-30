import type { PluginDescriptor } from "emdash";
import { virtualConfigPlugin } from "./astro/virtual-config.js";
import { resolveOptions, type ResolvedOptions, type WaitlistOptions } from "./options.js";
import { PLUGIN_ID } from "./plugin/routes.js";
import { VERSION } from "./version.js";

export type { ResolvedOptions, WaitlistOptions } from "./options.js";

const PACKAGE = "emdash-plugin-waitlist";
/** `name` of the integration `emdash()` returns. */
const EMDASH_INTEGRATION = "emdash";
const PAGES = ["confirm", "unsubscribe", "done"] as const;
const NOT_REGISTERED = `${PACKAGE}: add \`list.plugin\` to emdash({ plugins })`;

type SetupInput = Readonly<{
  config: Readonly<{ integrations: readonly Readonly<{ name: string }>[] }>;
  injectRoute: (route: { pattern: string; entrypoint: string; prerender: boolean }) => void;
  updateConfig: (config: {
    vite: { plugins: ReturnType<typeof virtualConfigPlugin>[]; ssr: { noExternal: string[] } };
  }) => unknown;
}>;

export type WaitlistIntegration = Readonly<{
  name: string;
  hooks: Readonly<{ "astro:config:setup": (input: SetupInput) => void }>;
  readonly plugin: PluginDescriptor<ResolvedOptions>;
}>;

/** Astro integration injecting the confirm, unsubscribe and done pages; hand its `plugin` to `emdash({ plugins })`. */
export default function waitlist(input: WaitlistOptions): WaitlistIntegration {
  const options = resolveOptions(input);
  const descriptor: PluginDescriptor<ResolvedOptions> = {
    id: PLUGIN_ID,
    version: VERSION,
    format: "native",
    entrypoint: `${PACKAGE}/plugin`,
    options,
  };
  const state = { pluginRead: false };

  const setup = ({ config, injectRoute, updateConfig }: SetupInput): void => {
    const emdashPresent = config.integrations.some((integration) => integration.name === EMDASH_INTEGRATION);
    if (!state.pluginRead || !emdashPresent) throw new Error(NOT_REGISTERED);
    PAGES.forEach((page) =>
      injectRoute({
        pattern: `${options.basePath}/${page}`,
        entrypoint: `${PACKAGE}/pages/${page}.astro`,
        prerender: false,
      }),
    );
    updateConfig({ vite: { plugins: [virtualConfigPlugin(options)], ssr: { noExternal: [PACKAGE] } } });
  };

  return {
    name: PACKAGE,
    hooks: { "astro:config:setup": setup },
    get plugin() {
      state.pluginRead = true;
      return descriptor;
    },
  };
}
