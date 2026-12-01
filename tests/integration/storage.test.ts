import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PluginStorageRepository } from "emdash";
import { runMigrations } from "emdash/db";
import { createDialect } from "emdash/db/sqlite";
import { Kysely } from "kysely";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { randomSecret, signingSecret } from "../../src/plugin/secret.js";
import { STORAGE, subscriberStore } from "../../src/plugin/storage.js";
import {
  confirm,
  countByStatus,
  importConfirmed,
  listConfirmed,
  purgePending,
  subscribe,
  type Policy,
  type SubscriberStore,
} from "../../src/core/subscribers.js";

type Schema = ConstructorParameters<typeof PluginStorageRepository>[0] extends Kysely<infer D> ? D : never;

const SECRET = "s".repeat(32);
const MINUTE = 60_000;
const DAY = 86_400_000;
const POLICY: Policy = { secret: SECRET, pendingTtlMs: 7 * DAY, cooldownMs: 10 * MINUTE };
const T0 = new Date("2026-11-30T10:00:00.000Z");
const at = (ms: number) => ({ now: new Date(T0.getTime() + ms) });
const input = (email: string) => ({ email, locale: "en" });

let folder = "";
let db: Kysely<Schema>;
let repository: PluginStorageRepository<unknown>;
let store: SubscriberStore;

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), "waitlist-storage-"));
  db = new Kysely<Schema>({ dialect: createDialect({ url: `file:${join(folder, "emdash.db")}` }) });
  await runMigrations(db);
  repository = new PluginStorageRepository(db, "waitlist", "subscribers", [...STORAGE.subscribers.indexes]);
  store = subscriberStore(repository);
});

afterEach(async () => {
  await db.destroy();
  rmSync(folder, { recursive: true, force: true });
});

const mailed = async (email: string, ms = 0) => {
  const result = await subscribe(store, POLICY, at(ms), input(email));
  if (result.kind !== "mail") throw new Error("expected a mail");
  return result;
};

describe("against EmDash plugin storage on SQLite", () => {
  test("five simultaneous sign-ups for one address leave one document", async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => subscribe(store, POLICY, at(0), input("a@b.test"))),
    );
    expect((await store.query()).items).toHaveLength(1);
    expect(results.filter((r) => r.kind === "mail")).toHaveLength(1);
  });

  test("a confirmation resolves through the token index and is idempotent", async () => {
    const { confirmToken } = await mailed("a@b.test");
    expect(await confirm(store, POLICY, at(MINUTE), confirmToken)).toBe("confirmed");
    expect(await confirm(store, POLICY, at(2 * MINUTE), confirmToken)).toBe("confirmed");
    expect(await countByStatus(store)).toEqual({ confirmed: 1, pending: 0 });
  });

  test("an expired token is reported as such and an unknown one as invalid", async () => {
    const { confirmToken } = await mailed("a@b.test");
    expect(await confirm(store, POLICY, at(8 * DAY), confirmToken)).toBe("expired");
    expect(await confirm(store, POLICY, at(MINUTE), "nope")).toBe("invalid");
  });

  test("purge removes stale pending documents across pages and keeps the rest", async () => {
    await Promise.all(Array.from({ length: 105 }, (_, i) => mailed(`p${i}@b.test`)));
    const fresh = await mailed("fresh@b.test", 6 * DAY);
    const kept = await mailed("kept@b.test");
    await confirm(store, POLICY, at(MINUTE), kept.confirmToken);
    expect(await purgePending(store, POLICY, at(8 * DAY))).toBe(105);
    expect((await store.query()).items.map((item) => item.data.email).toSorted()).toEqual([
      "fresh@b.test",
      "kept@b.test",
    ]);
    expect(await confirm(store, POLICY, at(6 * DAY + MINUTE), fresh.confirmToken)).toBe("confirmed");
  });

  test("a confirmation landing between the purge query and its re-read keeps the subscriber", async () => {
    const { confirmToken } = await mailed("a@b.test");
    const racing: SubscriberStore = {
      ...store,
      query: async (options) => {
        const page = await store.query(options);
        expect(await confirm(store, POLICY, at(DAY), confirmToken)).toBe("confirmed");
        return page;
      },
    };
    expect(await purgePending(racing, POLICY, at(8 * DAY))).toBe(0);
    expect(await countByStatus(store)).toEqual({ confirmed: 1, pending: 0 });
  });

  test("a revision changed after the re-read makes the conditional delete a no-op", async () => {
    await mailed("a@b.test");
    const racing: SubscriberStore = {
      ...store,
      compareAndDelete: async (id, revision) => {
        const current = await store.getVersioned(id);
        if (current !== null) await store.compareAndSet(id, current.revision, { ...current.value, status: "confirmed" });
        return store.compareAndDelete(id, revision);
      },
    };
    expect(await purgePending(racing, POLICY, at(8 * DAY))).toBe(0);
    expect(await countByStatus(store)).toEqual({ confirmed: 1, pending: 0 });
  });

  test("import skips existing addresses and lists in creation order", async () => {
    const rows = ["b", "a"].map((n, i) => ({
      email: `${n}@x.test`,
      locale: "en",
      createdAt: at(i * MINUTE).now.toISOString(),
      confirmedAt: at(i * MINUTE).now.toISOString(),
    }));
    expect(await importConfirmed(store, POLICY, rows)).toEqual({ imported: 2, skipped: 0 });
    expect(await importConfirmed(store, POLICY, rows)).toEqual({ imported: 0, skipped: 2 });
    expect((await listConfirmed(store)).items.map((item) => item.data.email)).toEqual(["b@x.test", "a@x.test"]);
  });

  test("a document with a missing field is ignored by every read", async () => {
    await repository.put("broken", { email: "broken@x.test", status: "confirmed" });
    await mailed("ok@b.test");
    expect(await store.get("broken")).toBeNull();
    expect(await store.getVersioned("broken")).toBeNull();
    expect((await listConfirmed(store)).items).toEqual([]);
    expect((await store.query({ where: { status: "confirmed" } })).items).toEqual([]);
  });

  test("every read that drops a document reports its id", async () => {
    const dropped: string[] = [];
    const reporting = subscriberStore(repository, (id) => dropped.push(id));
    await repository.put("broken", { email: "broken@x.test", status: "confirmed" });
    await reporting.get("broken");
    await reporting.getVersioned("broken");
    await reporting.query({ where: { status: "confirmed" } });
    await reporting.get("absent");
    expect(dropped).toEqual(["broken", "broken", "broken"]);
  });
});

describe("the signing secret on SQLite", () => {
  test("two simultaneous first calls agree on one value", async () => {
    const meta = new PluginStorageRepository(db, "waitlist", "meta", [...STORAGE.meta.indexes]);
    const call = () =>
      signingSecret({ meta, subscribersExist: async () => false, seed: undefined, random: randomSecret });
    const [a, b] = await Promise.all([call(), call()]);
    expect(a.ok && b.ok && a.secret === b.secret).toBe(true);
    expect(await meta.get("secret")).toEqual({ value: a.ok ? a.secret : null });
  });
});
