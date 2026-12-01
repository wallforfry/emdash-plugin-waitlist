import { randomBytes } from "node:crypto";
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
  reason: "WAITLIST_SECRET (the 0.1 value, at least 32 characters) is required once to adopt existing subscribers (no signing secret stored yet)",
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

export type SecretContext = Readonly<{
  storage: Readonly<
    Record<
      string,
      (MetaStore & Readonly<{ query: (options: { limit: number }) => Promise<Readonly<{ items: readonly unknown[] }>> }>) | undefined
    >
  >;
}>;

export type SecretReader = (ctx: SecretContext) => Promise<SecretOutcome>;

/** `signing` stores a secret when none is, adopting the seed or generating one; `stored` never writes. */
export type SecretSource = Readonly<{ signing: SecretReader; stored: SecretReader }>;

const NOT_STORED: SecretOutcome = { ok: false, reason: "No signing secret is stored yet" };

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
          // TODO(0.3): remove the 0.1 seed
          seed: process.env["WAITLIST_SECRET"],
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
