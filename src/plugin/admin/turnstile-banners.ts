import type { Messages } from "../../messages/index.js";

/** Why sign-ups need the owner's attention, shown on the Subscribers and Settings tabs alike. */
export type TurnstileState = Readonly<{ withoutSecret: boolean; secretUnreadable: boolean }>;

export const turnstileBanners = (messages: Messages, state: TurnstileState) => [
  ...(state.secretUnreadable
    ? [
        {
          type: "banner",
          variant: "error",
          title: messages["admin.signupsRefused"],
          description: messages["admin.turnstileSecretUnreadable"],
        },
      ]
    : []),
  ...(state.withoutSecret ? [{ type: "banner", variant: "alert", description: messages["admin.turnstileWithoutSecret"] }] : []),
];
