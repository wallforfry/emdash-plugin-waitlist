import type { SubscriberStore } from "../core/store.js";
import type { FormEntry } from "../core/subscribe-form.js";
import { confirm, unsubscribe, type Policy } from "../core/subscribers.js";
import type { ResolvedOptions } from "../options.js";
import type { Environment } from "./environment.js";
import { policyOf } from "./policy.js";
import type { ErrorLog } from "./subscribe-handler.js";

/** Form fields posted by the injected confirm and unsubscribe pages. */
export const LINK_FIELDS = { token: "token", locale: "locale" } as const;

export type LinkDeps = Readonly<{
  options: ResolvedOptions;
  environment: Environment;
  store: SubscriberStore;
  now: Date;
  log: ErrorLog;
}>;

export type LinkOutcome = Readonly<{ status: 303; location: string }> | Readonly<{ status: 503 }>;

type LinkResult = "confirmed" | "expired" | "invalid" | "unsubscribed";

const field = (entries: readonly FormEntry[], name: string): string =>
  entries.find((entry) => entry.name === name)?.value ?? "";

const doneLocation = (options: ResolvedOptions, result: LinkResult, requestedLocale: string): string => {
  const locale = options.locales.find((candidate) => candidate === requestedLocale) ?? options.defaultLocale;
  return `${options.basePath}/done?${new URLSearchParams({ r: result, l: locale }).toString()}`;
};

const answerLink =
  (action: string, run: (deps: LinkDeps, policy: Policy, token: string) => Promise<LinkResult>) =>
  async (deps: LinkDeps, entries: readonly FormEntry[]): Promise<LinkOutcome> => {
    if (!deps.environment.ok) {
      deps.log.error(`Waitlist ${action} refused: ${deps.environment.reason}`);
      return { status: 503 };
    }
    const result = await run(deps, policyOf(deps.options, deps.environment.secret), field(entries, LINK_FIELDS.token));
    return { status: 303, location: doneLocation(deps.options, result, field(entries, LINK_FIELDS.locale)) };
  };

export const handleConfirm = answerLink("confirmation", (deps, policy, token) =>
  confirm(deps.store, policy, { now: deps.now }, token),
);

export const handleUnsubscribe = answerLink("unsubscribe", (deps, policy, token) =>
  unsubscribe(deps.store, policy, token),
);
