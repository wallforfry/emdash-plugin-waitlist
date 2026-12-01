import { randomBytes } from "node:crypto";
import type { PluginContext } from "emdash";
import type { ConditionalWriteResult } from "../core/store.js";

export const MIN_SECRET_LENGTH = 32;

const SECRET_ID = "secret";

export type SecretOutcome = Readonly<{ ok: true; secret: string } | { ok: false; reason: string }>;

export type MetaStore = Readonly<{
  get: (id: string) => Promise<unknown>;
  compareAndSet: (id: string, expectedRevision: null, data: Readonly<{ value: string }>) => Promise<ConditionalWriteResult>;
}>;

export type SecretDeps = Readonly<{
  meta: MetaStore;
  subscribersExist: () => Promise<boolean>;
  seed: string | undefined;
  random: () => string;
}>;

const storedValue = (document: unknown): string | null =>
  typeof document === "object" &&
  document !== null &&
  "value" in document &&
  typeof document.value === "string" &&
  document.value.length >= MIN_SECRET_LENGTH
    ? document.value
    : null;

const adopted = (secret: string): SecretOutcome => ({ ok: true, secret });

const REFUSAL: SecretOutcome = {
  ok: false,
  reason: "WAITLIST_SECRET is required once to adopt existing subscribers (no signing secret stored yet)",
};

/** Stored value first, then the 0.1 seed, then a fresh random one; a lost insert race yields the winner's value. */
export const signingSecret = async (deps: SecretDeps): Promise<SecretOutcome> => {
  const existing = storedValue(await deps.meta.get(SECRET_ID));
  if (existing !== null) return adopted(existing);

  const seed = deps.seed !== undefined && deps.seed.length >= MIN_SECRET_LENGTH ? deps.seed : null;
  if (seed === null && (await deps.subscribersExist())) return REFUSAL;

  const value = seed ?? deps.random();
  const written = await deps.meta.compareAndSet(SECRET_ID, null, { value });
  if (written.applied) return adopted(value);

  const winner = storedValue(await deps.meta.get(SECRET_ID));
  return winner === null ? { ok: false, reason: "The stored signing secret is unreadable" } : adopted(winner);
};

export const randomSecret = (): string => randomBytes(32).toString("base64url");

// Module state: the secret never changes once stored, so the first success is kept for the process.
let cached: SecretOutcome | null = null;

export const secretFromContext = async (ctx: PluginContext): Promise<SecretOutcome> => {
  if (cached !== null) return cached;
  const meta = ctx.storage["meta"];
  const subscribers = ctx.storage["subscribers"];
  if (meta === undefined || subscribers === undefined) throw new Error("The waitlist storage collections are not registered");
  const outcome = await signingSecret({
    meta,
    subscribersExist: async () => (await subscribers.count()) > 0,
    // TODO(0.3): remove the 0.1 seed
    seed: process.env["WAITLIST_SECRET"],
    random: randomSecret,
  });
  if (outcome.ok) cached = outcome;
  return outcome;
};
