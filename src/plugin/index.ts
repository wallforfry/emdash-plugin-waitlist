import { definePlugin } from "emdash";
import { PLUGIN_ID } from "../core/links.js";
import { resolveMessages } from "../messages/index.js";
import { resolveOptions } from "../options.js";
import { VERSION } from "../version.js";
import { createHooks } from "./hooks.js";
import { createRoutes } from "./routes.js";
import { STORAGE } from "./storage.js";

/** Native entrypoint: EmDash calls it with the integration options, JSON-serialised into its virtual module. */
export const createPlugin = (input: unknown) => {
  const options = resolveOptions(input);
  return definePlugin({
    id: PLUGIN_ID,
    version: VERSION,
    capabilities: ["email:send"],
    storage: STORAGE,
    hooks: createHooks(options),
    routes: createRoutes(options),
    admin: {
      pages: [{ path: "/", label: resolveMessages(options.defaultLocale, options.messages)["admin.title"], icon: "envelope" }],
    },
  });
};
