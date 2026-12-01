import { describe, expect, test } from "vitest";
import { createSecretSource, signingSecret, type MetaStore, type SecretDeps } from "../../src/plugin/secret.js";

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
  random: () => "r".repeat(43),
  ...over,
});

describe("signingSecret", () => {
  test("the stored value is returned, even with subscribers", async () => {
    expect(await signingSecret(deps(metaStore(STORED), { subscribersExist: async () => true }))).toEqual({ ok: true, secret: STORED });
  });

  test("existing subscribers without a stored value are refused, and nothing is stored", async () => {
    const meta = metaStore(null);
    const outcome = await signingSecret(deps(meta, { subscribersExist: async () => true }));
    expect(outcome).toEqual({
      ok: false,
      reason: "No signing secret is stored, but subscribers exist: restore the plugin's `meta` storage (document `secret`) from a backup",
    });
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
  test("a refusal reads storage every time and is never cached", async () => {
    const source = createSecretSource();
    const { ctx, calls } = fakeContext(true);
    const first = await source.signing(ctx);
    const second = await source.signing(ctx);
    expect(first.ok).toBe(false);
    expect(second).toEqual(first);
    expect(calls).toEqual({ get: 2, query: 2 });
  });

  test("the first success is served from the cache without touching storage", async () => {
    const source = createSecretSource();
    const { ctx, calls } = fakeContext(false);
    const first = await source.signing(ctx);
    expect(first).toEqual({ ok: true, secret: expect.any(String) });
    const reads = { ...calls };
    expect(await source.signing(ctx)).toEqual(first);
    expect(calls).toEqual(reads);
  });

  test("a missing collection throws", async () => {
    const source = createSecretSource();
    const { ctx } = fakeContext(false, ["subscribers"]);
    await expect(source.signing(ctx)).rejects.toThrow("not registered");
  });

  test("the stored-only read never generates a secret", async () => {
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
