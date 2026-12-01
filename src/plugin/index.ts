import { definePlugin, getI18nConfig } from "emdash";
import { PLUGIN_ID } from "../core/links.js";
import { siteLanguages } from "../core/locales.js";
import { resolveOptions } from "../options.js";
import { VERSION } from "../version.js";
import { formBlock } from "./form-block.js";
import { createHooks } from "./hooks.js";
import { createRoutes } from "./routes.js";
import { secretFromContext } from "./secret.js";
import { SETTINGS_SCHEMA } from "./settings.js";
import { STORAGE } from "./storage.js";
import { TEXTS_PAGE } from "./texts-page.js";

/** Native entrypoint: EmDash calls it with the integration options, JSON-serialised into its virtual module. */
export const createPlugin = (input: unknown) => {
  const options = resolveOptions(input);
  const i18n = getI18nConfig();
  return definePlugin({
    id: PLUGIN_ID,
    version: VERSION,
    capabilities: ["email:send"],
    storage: STORAGE,
    hooks: createHooks(secretFromContext),
    routes: createRoutes(options, secretFromContext),
    admin: {
      settingsSchema: SETTINGS_SCHEMA,
      pages: [
        { path: "/", label: "Waiting list", icon: "envelope" },
        { path: TEXTS_PAGE, label: "Texts", icon: "text" },
      ],
      portableTextBlocks: [formBlock(i18n === null ? null : siteLanguages({ i18n, siteLocale: null }))],
    },
  });
};
