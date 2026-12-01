import { afterEach, describe, expect, test, vi } from "vitest";
import { createSecretSource, signingSecret, type MetaStore, type SecretDeps } from "../../src/plugin/secret.js";

const SEED = "seed".repeat(8);
const STORED = "stored".repeat(6);

const metaStore = (initial: string | null, racer: string | null = null): MetaStore & Readonly<{ value: () => unknown }> => {
  const rows = new Map<string, unknown>(initial === null ? [] : [["secret", { value: initial }]]);
  return {
    get: async (id) => rows.get(id) ?? null,
    compareAndSet: async (id, _expected, data) => {
      if (racer !== null) rows.set(id, { value: racer });
      if (rows.has(id)) return { applied: false };
      rows.set(id, data);
      return { applied: true, revision: "1" };
    },
    value: () => rows.get("secret"),
  };
};

const deps = (meta: MetaStore, over: Partial<SecretDeps> = {}): SecretDeps => ({
  meta,
  subscribersExist: async () => false,
  seed: undefined,
  random: () => "r".repeat(43),
  ...over,
});

describe("signingSecret", () => {
  test("the stored value wins over the seed", async () => {
    expect(await signingSecret(deps(metaStore(STORED), { seed: SEED }))).toEqual({ ok: true, secret: STORED });
  });

  test("the seed is adopted and stored when nothing is stored", async () => {
    const meta = metaStore(null);
    expect(await signingSecret(deps(meta, { seed: SEED, subscribersExist: async () => true }))).toEqual({ ok: true, secret: SEED });
    expect(meta.value()).toEqual({ value: SEED });
  });

  test("a short seed is ignored", async () => {
    expect(await signingSecret(deps(metaStore(null), { seed: "short" }))).toEqual({ ok: true, secret: "r".repeat(43) });
  });

  test("existing subscribers without a seed or stored value are refused", async () => {
    const meta = metaStore(null);
    const outcome = await signingSecret(deps(meta, { subscribersExist: async () => true }));
    expect(outcome).toEqual({
      ok: false,
      reason: "WAITLIST_SECRET (the 0.1 value, at least 32 characters) is required once to adopt existing subscribers (no signing secret stored yet)",
    });
    expect(meta.value()).toBeUndefined();
  });

  test("existing subscribers with a seed too short are refused, with a reason naming the length", async () => {
    const meta = metaStore(null);
    const outcome = await signingSecret(deps(meta, { seed: "short", subscribersExist: async () => true }));
    expect(outcome).toMatchObject({ ok: false, reason: expect.stringContaining("at least 32 characters") });
    expect(meta.value()).toBeUndefined();
  });

  test("a fresh install generates, stores and returns a random value", async () => {
    const meta = metaStore(null);
    expect(await signingSecret(deps(meta))).toEqual({ ok: true, secret: "r".repeat(43) });
    expect(meta.value()).toEqual({ value: "r".repeat(43) });
  });

  test("a conflicting insert returns the other writer's value", async () => {
    const other = "o".repeat(43);
    expect(await signingSecret(deps(metaStore(null, other)))).toEqual({ ok: true, secret: other });
  });
});

const fakeContext = (withSubscribers: boolean, collections: readonly string[] = ["meta", "subscribers"]) => {
  const rows = new Map<string, unknown>();
  const calls = { get: 0, query: 0 };
  const meta = {
    get: async (id: string) => {
      calls.get += 1;
      return rows.get(id) ?? null;
    },
    compareAndSet: async (id: string, _expected: null, data: unknown) => {
      rows.set(id, data);
      return { applied: true, revision: "1" };
    },
  };
  const subscribers = {
    query: async () => {
      calls.query += 1;
      return { items: withSubscribers ? [{ id: "a", data: {} }] : [] };
    },
  };
  const all = { meta: { ...meta, query: subscribers.query }, subscribers: { ...meta, query: subscribers.query } };
  const storage = Object.fromEntries(collections.flatMap((name) => (name === "meta" || name === "subscribers" ? [[name, all[name]]] : [])));
  return { ctx: { storage }, calls, rows };
};

describe("secretFromContext", () => {
  afterEach(() => vi.unstubAllEnvs());

  test("a refusal reads storage every time and is never cached", async () => {
    vi.stubEnv("WAITLIST_SECRET", "");
    const source = createSecretSource();
    const { ctx, calls } = fakeContext(true);
    const first = await source.signing(ctx);
    const second = await source.signing(ctx);
    expect(first.ok).toBe(false);
    expect(second).toEqual(first);
    expect(calls).toEqual({ get: 2, query: 2 });
  });

  test("the first success is served from the cache without touching storage", async () => {
    vi.stubEnv("WAITLIST_SECRET", SEED);
    const source = createSecretSource();
    const { ctx, calls } = fakeContext(true);
    expect(await source.signing(ctx)).toEqual({ ok: true, secret: SEED });
    const reads = { ...calls };
    expect(await source.signing(ctx)).toEqual({ ok: true, secret: SEED });
    expect(calls).toEqual(reads);
  });

  test("a missing collection throws", async () => {
    const source = createSecretSource();
    const { ctx } = fakeContext(false, ["subscribers"]);
    await expect(source.signing(ctx)).rejects.toThrow("not registered");
  });

  test("the stored-only read never generates nor adopts a secret", async () => {
    vi.stubEnv("WAITLIST_SECRET", SEED);
    const source = createSecretSource();
    const { ctx, rows } = fakeContext(false);
    expect(await source.stored(ctx)).toEqual({ ok: false, reason: "No signing secret is stored yet" });
    expect(rows.size).toBe(0);
  });

  test("the stored-only read returns the stored secret, and so does the next signing read", async () => {
    const source = createSecretSource();
    const { ctx, rows } = fakeContext(true);
    rows.set("secret", { value: STORED });
    expect(await source.stored(ctx)).toEqual({ ok: true, secret: STORED });
    rows.clear();
    expect(await source.signing(ctx)).toEqual({ ok: true, secret: STORED });
  });
});
