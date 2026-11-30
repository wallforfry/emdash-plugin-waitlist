export type LinkPage = "confirm" | "unsubscribe";

/** Absolute link to an injected page, carrying the token and locale the page posts back. */
export const pageLink = (
  input: Readonly<{ siteUrl: string; basePath: string; page: LinkPage; token: string; locale: string }>,
): string =>
  `${input.siteUrl.replace(/\/$/, "")}${input.basePath}/${input.page}?t=${encodeURIComponent(input.token)}&l=${encodeURIComponent(input.locale)}`;
