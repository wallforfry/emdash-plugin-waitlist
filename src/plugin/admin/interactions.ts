import { isRecord } from "../../core/record.js";

/** The tabs of the admin page, in their display order. */
export const TABS = ["subscribers"] as const;
export type Tab = (typeof TABS)[number];

/** Each `action_id` starts with its tab, so a response opens on the tab the interaction came from. */
export const ACTION = {
  purge: "subscribers.purge",
  delete: "subscribers.delete",
  page: "subscribers.page",
} as const;

export type SubscribersInteraction = Readonly<
  | { tab: "subscribers"; type: "load" }
  | { tab: "subscribers"; type: "purge" }
  | { tab: "subscribers"; type: "delete"; id: string }
  | { tab: "subscribers"; type: "page"; cursor: string }
>;

export type Interaction = SubscribersInteraction;

const property = (value: unknown, name: string): unknown => (isRecord(value) ? value[name] : undefined);

const SUBSCRIBERS: Interaction = { tab: "subscribers", type: "load" };

const subscribersAction = (actionId: unknown, value: unknown): Interaction => {
  switch (actionId) {
    case ACTION.purge:
      return { tab: "subscribers", type: "purge" };
    case ACTION.delete:
      return typeof value === "string" && value !== "" ? { tab: "subscribers", type: "delete", id: value } : SUBSCRIBERS;
    case ACTION.page: {
      const cursor = property(value, "cursor");
      return typeof cursor === "string" && cursor !== "" ? { tab: "subscribers", type: "page", cursor } : SUBSCRIBERS;
    }
    default:
      return SUBSCRIBERS;
  }
};

/** The admin posts Block Kit interactions without a schema; anything unrecognised loads the Subscribers tab. */
export const readInteraction = (input: unknown): Interaction =>
  property(input, "type") === "block_action"
    ? subscribersAction(property(input, "action_id"), property(input, "value"))
    : SUBSCRIBERS;
