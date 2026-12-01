import { describe, expect, test } from "vitest";
import { signingSecret, type MetaStore, type SecretDeps } from "../../src/plugin/secret.js";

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
      reason: "WAITLIST_SECRET is required once to adopt existing subscribers (no signing secret stored yet)",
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
