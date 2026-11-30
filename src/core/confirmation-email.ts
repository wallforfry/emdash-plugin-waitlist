import { formatMessage } from "../messages/index.js";
import type { Messages } from "../messages/index.js";
import { pageLink } from "./links.js";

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

export type ConfirmationEmail = Readonly<{
  to: string;
  subject: string;
  text: string;
  replyTo?: string;
}>;

export const buildConfirmationEmail = (input: ConfirmationEmailInput): ConfirmationEmail => {
  const { siteUrl, basePath, locale } = input;
  const values = {
    siteName: input.siteName,
    days: input.days,
    confirmUrl: pageLink({ siteUrl, basePath, locale, page: "confirm", token: input.confirmToken }),
    unsubscribeUrl: pageLink({ siteUrl, basePath, locale, page: "unsubscribe", token: input.unsubscribeToken }),
  };
  return {
    to: input.to,
    subject: formatMessage(input.messages["email.subject"], values).replace(/[\r\n]+/g, " "),
    text: formatMessage(input.messages["email.body"], values),
    ...(input.replyTo === undefined ? {} : { replyTo: input.replyTo }),
  };
};
