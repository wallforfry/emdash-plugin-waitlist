import type { PluginContext } from "emdash";
import type { SubscriberStore } from "../core/store.js";
import { readEnvironment, type Environment } from "./environment.js";
import { subscriberStore } from "./storage.js";

/** Read on every request, so a secret set after boot is honoured without a restart. */
export const currentEnvironment = (): Environment => readEnvironment(process.env);

export const storeOf = (ctx: PluginContext): SubscriberStore => {
  const collection = ctx.storage["subscribers"];
  if (collection === undefined) throw new Error("The waitlist storage collection is not registered");
  return subscriberStore(collection, (id) => ctx.log.warn("Ignored a malformed waitlist document", { id }));
};
