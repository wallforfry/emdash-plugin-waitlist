import { formatMessage } from "../messages/index.js";
import type { Messages } from "../messages/index.js";

type ConfirmationEmailInput = Readonly<{
  to: string;
  siteUrl: string;
  basePath: string;
  locale: string;
  confirmToken: string;
  unsubscribeToken: string;
  messages: Messages;
  siteName: string;
  days: number;
  replyTo?: string;
}>;

type ConfirmationEmail = Readonly<{
  to: string;
  subject: string;
  text: string;
  replyTo?: string;
}>;

const link = (origin: string, path: string, token: string, locale: string): string =>
  `${origin}${path}?t=${encodeURIComponent(token)}&l=${encodeURIComponent(locale)}`;

export const buildConfirmationEmail = (input: ConfirmationEmailInput): ConfirmationEmail => {
  const origin = `${input.siteUrl.replace(/\/$/, "")}${input.basePath}`;
  const values = {
    siteName: input.siteName,
    days: input.days,
    confirmUrl: link(origin, "/confirm", input.confirmToken, input.locale),
    unsubscribeUrl: link(origin, "/unsubscribe", input.unsubscribeToken, input.locale),
  };
  return {
    to: input.to,
    subject: formatMessage(input.messages["email.subject"], values).replace(/[\r\n]+/g, " "),
    text: formatMessage(input.messages["email.body"], values),
    ...(input.replyTo === undefined ? {} : { replyTo: input.replyTo }),
  };
};
