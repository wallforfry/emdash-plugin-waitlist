import type { PluginContext } from "emdash";
import { readSettings, type Settings } from "../core/settings.js";
import type { SubscriberStore } from "../core/store.js";
import { readEnvironment, type Environment } from "./environment.js";
import { subscriberStore } from "./storage.js";

/** Read on every request, so a secret set after boot is honoured without a restart. */
export const currentEnvironment = (): Environment => readEnvironment(process.env);

/** The defaults, until the admin settings are read. */
export const provisionalSettings = (ctx: PluginContext): Settings =>
  readSettings({}, { name: ctx.site.name, host: "", turnstileSecretSet: false }).settings;

export const storeOf = (ctx: PluginContext): SubscriberStore => {
  const collection = ctx.storage["subscribers"];
  if (collection === undefined) throw new Error("The waitlist storage collection is not registered");
  return subscriberStore(collection, (id) => ctx.log.warn("Ignored a malformed waitlist document", { id }));
};
