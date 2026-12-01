import { buildConfirmationEmail, type ConfirmationEmail } from "../core/confirmation-email.js";
import { DEFAULT_FORM_ANCHOR, feedbackLocation, type FieldError } from "../core/feedback.js";
import type { Settings } from "../core/settings.js";
import type { SubscriberStore } from "../core/store.js";
import { parseSubscribeForm, type FormEntry, type SubscribeRequest } from "../core/subscribe-form.js";
import { subscribe } from "../core/subscribers.js";
import { unsubscribeToken } from "../core/tokens.js";
import { verifyTurnstile } from "../core/turnstile.js";
import { resolveMessages } from "../messages/index.js";
import { policyOf, TURNSTILE_TIMEOUT_MS } from "./policy.js";
import { SECRET_FAILURE_LOG, type SecretOutcome } from "./secret.js";
import { TURNSTILE_SECRET_UNREADABLE, type TurnstileSecret } from "./settings.js";

export type Mailer = Readonly<{ send(message: ConfirmationEmail): Promise<void> }>;
export type ErrorLog = Readonly<{ error(message: string): void }>;

export type SubscribeDeps = Readonly<{
  settings: Settings;
  basePath: string;
  secret: SecretOutcome;
  turnstileSecret: TurnstileSecret;
  store: SubscriberStore;
  mailer: Mailer | undefined;
  siteUrl: string;
  ip: string | null;
  fetch: typeof fetch;
  turnstileVerifyUrl: string;
  now: Date;
  log: ErrorLog;
}>;

/** `turnstileSecret` is null exactly when Turnstile is off. */
type Readiness = Readonly<
  | { ok: true; secret: string; turnstileSecret: string | null; mailer: Mailer }
  | { ok: false; missing: readonly string[] }
>;
type Ready = Extract<Readiness, { ok: true }>;

type TurnstileCheck = Readonly<{ kind: "off" } | { kind: "on"; secret: string } | { kind: "unreadable" }>;

/** Turnstile is on when both keys are set, so an unset secret is off whatever the site key says. */
const turnstileCheck = ({ settings, turnstileSecret }: SubscribeDeps): TurnstileCheck => {
  if (settings.turnstile === false) return { kind: "off" };
  switch (turnstileSecret.kind) {
    case "set":
      return { kind: "on", secret: turnstileSecret.value };
    case "unset":
      return { kind: "off" };
    case "unreadable":
      return { kind: "unreadable" };
  }
};

/** An unreadable secret while Turnstile is on refuses sign-ups rather than silently dropping the bot check. */
const missingPrerequisites = (deps: SubscribeDeps, turnstile: TurnstileCheck): readonly string[] => [
  ...(deps.secret.ok ? [] : [SECRET_FAILURE_LOG[deps.secret.reason]]),
  ...(deps.siteUrl === "" ? ["the site URL is not configured in EmDash"] : []),
  ...(deps.mailer === undefined ? ["no email provider is configured in EmDash"] : []),
  ...(turnstile.kind === "unreadable" ? [TURNSTILE_SECRET_UNREADABLE] : []),
];

const readiness = (deps: SubscribeDeps): Readiness => {
  const { secret, mailer } = deps;
  const turnstile = turnstileCheck(deps);
  const missing = missingPrerequisites(deps, turnstile);
  return secret.ok && mailer !== undefined && missing.length === 0
    ? { ok: true, secret: secret.secret, turnstileSecret: turnstile.kind === "on" ? turnstile.secret : null, mailer }
    : { ok: false, missing };
};

const passesTurnstile = async (deps: SubscribeDeps, ready: Ready, request: SubscribeRequest): Promise<boolean> => {
  if (ready.turnstileSecret === null) return true;
  if (request.turnstileToken === null) return false;
  return verifyTurnstile({
    fetch: deps.fetch,
    secret: ready.turnstileSecret,
    token: request.turnstileToken,
    ip: deps.ip,
    url: deps.turnstileVerifyUrl,
    timeoutMs: TURNSTILE_TIMEOUT_MS,
  });
};

/** Storage and SMTP messages can quote the address, so only the error class is logged. */
const failure = (phase: string, error: unknown): string =>
  `Waitlist sign-up failed while ${phase} (${error instanceof Error ? error.name : typeof error})`;

/**
 * Writes, then mails; returns the lines to log on failure, none on success. A failed mail withdraws
 * the pending document it wrote, so that a retry inside the cooldown mails again.
 */
const register = async (deps: SubscribeDeps, ready: Ready, request: SubscribeRequest): Promise<readonly string[]> => {
  const { settings, store } = deps;
  const stored = await subscribe(store, policyOf(settings, ready.secret), { now: deps.now }, request).catch(
    (error: unknown) => failure("storing the subscriber", error),
  );
  if (typeof stored === "string") return [stored];
  if (stored.kind === "silent") return [];
  const mail = buildConfirmationEmail({
    to: request.email,
    siteUrl: deps.siteUrl,
    basePath: deps.basePath,
    locale: request.locale,
    confirmToken: stored.confirmToken,
    unsubscribeToken: unsubscribeToken(ready.secret, stored.id),
    messages: resolveMessages(request.locale, settings.messages),
    siteName: settings.siteName,
    days: settings.pendingTtlDays,
    ...(settings.replyTo === undefined ? {} : { replyTo: settings.replyTo }),
  });
  const unsent = await ready.mailer.send(mail).then(
    () => null,
    (error: unknown) => failure("sending the confirmation mail", error),
  );
  if (unsent === null) return [];
  const withdrawal = await store.compareAndDelete(stored.id, stored.revision).then(
    () => [],
    (error: unknown) => [failure("removing the unconfirmable subscriber", error)],
  );
  return [unsent, ...withdrawal];
};

/** Answers the sign-up form with the location of its 303 redirect. */
export const handleSubscribe = async (deps: SubscribeDeps, entries: readonly FormEntry[]): Promise<string> => {
  const { settings } = deps;
  const parsed = parseSubscribeForm(entries, {
    locales: settings.locales,
    defaultLocale: settings.defaultLocale,
    turnstile: settings.turnstile !== false,
  });
  if (!parsed.ok && parsed.field === "bot") return feedbackLocation("/", { ok: true }, DEFAULT_FORM_ANCHOR);

  const { returnTo, anchor } = parsed.ok ? parsed.request : parsed;
  const fail = (field: FieldError): string => feedbackLocation(returnTo, { ok: false, field }, anchor);
  const ready = readiness(deps);
  if (!ready.ok) {
    deps.log.error(`Waitlist sign-up refused: ${ready.missing.join("; ")}`);
    return fail("unavailable");
  }
  if (!parsed.ok) return fail(parsed.field);
  if (!(await passesTurnstile(deps, ready, parsed.request))) return fail("captcha");

  const failures = await register(deps, ready, parsed.request);
  if (failures.length === 0) return feedbackLocation(returnTo, { ok: true }, anchor);
  failures.forEach((line) => deps.log.error(line));
  return fail("unavailable");
};
