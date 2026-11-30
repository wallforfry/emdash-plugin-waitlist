import type { ResolvedOptions } from "../options.js";

export const VIRTUAL_CONFIG_ID = "virtual:emdash-plugin-waitlist/config";
const RESOLVED_ID = `\0${VIRTUAL_CONFIG_ID}`;

/** Vite plugin serving the resolved options to the injected pages and the form component. */
export const virtualConfigPlugin = (options: ResolvedOptions) => ({
  name: "emdash-plugin-waitlist:config",
  resolveId: (id: string): string | undefined => (id === VIRTUAL_CONFIG_ID ? RESOLVED_ID : undefined),
  load: (id: string): string | undefined =>
    id === RESOLVED_ID ? `export const options = ${JSON.stringify(options)};\n` : undefined,
});
