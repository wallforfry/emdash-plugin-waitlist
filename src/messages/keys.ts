export const MESSAGE_KEYS = [
  "form.emailLabel",
  "form.emailPlaceholder",
  "form.consent",
  "form.submit",
  "form.success",
  "form.error.email",
  "form.error.consent",
  "form.error.captcha",
  "form.error.unavailable",
  "email.subject",
  "email.body",
  "confirm.title",
  "confirm.lead",
  "confirm.button",
  "unsubscribe.title",
  "unsubscribe.lead",
  "unsubscribe.button",
  "done.confirmed",
  "done.unsubscribed",
  "done.expired",
  "done.invalid",
  "done.back",
  "admin.title",
  "admin.confirmed",
  "admin.pending",
  "admin.purge",
  "admin.purged",
  "admin.download",
  "admin.delete",
  "admin.deleted",
] as const;

export type MessageKey = (typeof MESSAGE_KEYS)[number];

/** Placeholders: {siteName}, {days}, {confirmUrl}, {unsubscribeUrl}, {count}. */
export type Messages = Readonly<Record<MessageKey, string>>;
