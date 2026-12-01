import { donePath, LINK_FIELDS, type LinkResult } from "../core/links.js";
import { servedLocale } from "../core/locales.js";
import type { Settings } from "../core/settings.js";
import type { SubscriberStore } from "../core/store.js";
import { formValue, type FormEntry } from "../core/subscribe-form.js";
import { confirm, unsubscribe, type Policy } from "../core/subscribers.js";
import { policyOf } from "./policy.js";
import { SECRET_FAILURE_LOG, type SecretOutcome } from "./secret.js";
import type { ErrorLog } from "./subscribe-handler.js";

export type LinkDeps = Readonly<{
  settings: Pick<Settings, "locales" | "defaultLocale" | "pendingTtlDays">;
  basePath: string;
  secret: SecretOutcome;
  store: SubscriberStore;
  now: Date;
  log: ErrorLog;
}>;

export type LinkOutcome = Readonly<{ status: 303; location: string }> | Readonly<{ status: 503 }>;

const doneLocation = (deps: LinkDeps, result: LinkResult, requestedLocale: string): string =>
  donePath({ basePath: deps.basePath, result, locale: servedLocale(requestedLocale, deps.settings) });

const answerLink =
  (action: string, run: (deps: LinkDeps, policy: Policy, token: string) => Promise<LinkResult>) =>
  async (deps: LinkDeps, entries: readonly FormEntry[]): Promise<LinkOutcome> => {
    if (!deps.secret.ok) {
      deps.log.error(`Waitlist ${action} refused: ${SECRET_FAILURE_LOG[deps.secret.reason]}`);
      return { status: 503 };
    }
    const result = await run(deps, policyOf(deps.settings, deps.secret.secret), formValue(entries, LINK_FIELDS.token));
    return { status: 303, location: doneLocation(deps, result, formValue(entries, LINK_FIELDS.locale)) };
  };

export const handleConfirm = answerLink("confirmation", (deps, policy, token) =>
  confirm(deps.store, policy, { now: deps.now }, token),
);

export const handleUnsubscribe = answerLink("unsubscribe", (deps, policy, token) =>
  unsubscribe(deps.store, policy, token),
);
