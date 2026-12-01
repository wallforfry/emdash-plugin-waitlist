import type { PluginContext } from "emdash";
import type { SubscriberStore } from "../core/store.js";
import { subscriberStore } from "./storage.js";

export const storeOf = (ctx: PluginContext): SubscriberStore => {
  const collection = ctx.storage["subscribers"];
  if (collection === undefined) throw new Error("The waitlist storage collection is not registered");
  return subscriberStore(collection, (id) => ctx.log.warn("Ignored a malformed waitlist document", { id }));
};
