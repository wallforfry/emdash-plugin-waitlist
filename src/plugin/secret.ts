import { randomBytes } from "node:crypto";
import type { ConditionalWriteResult } from "../core/store.js";

const MIN_SECRET_LENGTH = 32;

const SECRET_ID = "secret";

/** Why no signing secret can be had, as data: the logs and the admin each word it in their own language. */
export type SecretFailure = "orphaned" | "unreadable" | "not-stored";

export type SecretOutcome = Readonly<{ ok: true; secret: string } | { ok: false; reason: SecretFailure }>;

/** The English wording, for the server log. */
export const SECRET_FAILURE_LOG: Readonly<Record<SecretFailure, string>> = {
  orphaned:
    "No signing secret is stored, but subscribers exist: restore the plugin's `meta` storage (document `secret`) from a backup",
  unreadable: "The stored signing secret is unreadable",
  "not-stored": "No signing secret is stored yet",
};

export type MetaStore = Readonly<{
  get: (id: string) => Promise<unknown>;
  compareAndSet: (id: string, expectedRevision: null, data: Readonly<{ value: string }>) => Promise<ConditionalWriteResult>;
}>;

export type SecretDeps = Readonly<{
  meta: MetaStore;
  subscribersExist: () => Promise<boolean>;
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

const REFUSAL: SecretOutcome = { ok: false, reason: "orphaned" };

/**
 * The stored value, else a fresh random one while the list is empty; a lost insert race yields the winner's value.
 * Subscribers without a stored secret are refused, since a new secret would orphan their ids and links.
 */
export const signingSecret = async (deps: SecretDeps): Promise<SecretOutcome> => {
  const existing = storedValue(await deps.meta.get(SECRET_ID));
  if (existing !== null) return adopted(existing);
  if (await deps.subscribersExist()) return REFUSAL;

  const value = deps.random();
  const written = await deps.meta.compareAndSet(SECRET_ID, null, { value });
  if (written.applied) return adopted(value);

  const winner = storedValue(await deps.meta.get(SECRET_ID));
  return winner === null ? { ok: false, reason: "unreadable" } : adopted(winner);
};

export const randomSecret = (): string => randomBytes(32).toString("base64url");

export type SecretContext = Readonly<{
  storage: Readonly<
    Record<
      string,
      (MetaStore & Readonly<{ query: (options: { limit: number }) => Promise<Readonly<{ items: readonly unknown[] }>> }>) | undefined
    >
  >;
}>;

export type SecretReader = (ctx: SecretContext) => Promise<SecretOutcome>;

/** `signing` generates and stores a secret when none is; `stored` never writes. */
export type SecretSource = Readonly<{ signing: SecretReader; stored: SecretReader }>;

const NOT_STORED: SecretOutcome = { ok: false, reason: "not-stored" };

const collectionsOf = (ctx: SecretContext) => {
  const meta = ctx.storage["meta"];
  const subscribers = ctx.storage["subscribers"];
  if (meta === undefined || subscribers === undefined) {
    throw new Error("The waitlist storage collections are not registered");
  }
  return { meta, subscribers };
};

/** The secret never changes once stored, so the first success is kept; a refusal is never cached. */
export const createSecretSource = (): SecretSource => {
  let cached: SecretOutcome | null = null;
  const keep = (outcome: SecretOutcome): SecretOutcome => {
    if (outcome.ok) cached = outcome;
    return outcome;
  };
  return {
    signing: async (ctx) => {
      if (cached !== null) return cached;
      const { meta, subscribers } = collectionsOf(ctx);
      return keep(
        await signingSecret({
          meta,
          subscribersExist: async () => (await subscribers.query({ limit: 1 })).items.length > 0,
          random: randomSecret,
        }),
      );
    },
    stored: async (ctx) => {
      if (cached !== null) return cached;
      const stored = storedValue(await collectionsOf(ctx).meta.get(SECRET_ID));
      return keep(stored === null ? NOT_STORED : adopted(stored));
    },
  };
};

/** One per process, shared by the hooks and the routes. */
export const secretFromContext = createSecretSource();
