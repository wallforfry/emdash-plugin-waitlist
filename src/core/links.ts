export const PLUGIN_ID = "waitlist";
/** Where EmDash mounts this plugin's routes. */
export const ROUTE_PREFIX = `/_emdash/api/plugins/${PLUGIN_ID}`;

/** Form fields posted by the injected confirm and unsubscribe pages. */
export const LINK_FIELDS = { token: "token", locale: "locale" } as const;

export type LinkPage = "confirm" | "unsubscribe";

/** Query parameters of the injected pages: mail links carry the token and locale, the done page the result. */
export const PAGE_PARAMS = { token: "t", locale: "l", result: "r" } as const;

export const LINK_RESULTS = ["confirmed", "expired", "invalid", "unsubscribed"] as const;
export type LinkResult = (typeof LINK_RESULTS)[number];

/** Absolute link to an injected page, carrying the token and locale the page posts back. */
export const pageLink = (
  input: Readonly<{ siteUrl: string; basePath: string; page: LinkPage; token: string; locale: string }>,
): string =>
  `${input.siteUrl.replace(/\/$/, "")}${input.basePath}/${input.page}?${PAGE_PARAMS.token}=${encodeURIComponent(input.token)}&${PAGE_PARAMS.locale}=${encodeURIComponent(input.locale)}`;

/** Site-relative path to the page announcing the outcome of a confirm or unsubscribe. */
export const donePath = (input: Readonly<{ basePath: string; result: LinkResult; locale: string }>): string =>
  `${input.basePath}/done?${new URLSearchParams({
    [PAGE_PARAMS.result]: input.result,
    [PAGE_PARAMS.locale]: input.locale,
  }).toString()}`;
