import type { StorageCollection } from "emdash";
import { beforeEach, describe, expect, test } from "vitest";
import {
  confirm,
  countByStatus,
  deleteSubscriber,
  importConfirmed,
  listConfirmed,
  listSubscribers,
  purgePending,
  subscribe,
  unsubscribe,
  withdraw,
  type Policy,
  type Subscriber,
  type SubscriberStore,
} from "../../src/core/subscribers.js";
import { hashConfirmToken, subscriberId, unsubscribeToken } from "../../src/core/tokens.js";
import { memoryStore } from "./memory-store.js";

const SECRET = "s".repeat(32);
const MINUTE = 60_000;
const DAY = 86_400_000;
const POLICY: Policy = { secret: SECRET, pendingTtlMs: 7 * DAY, cooldownMs: 10 * MINUTE };
const T0 = new Date("2026-11-30T10:00:00.000Z");
const at = (ms: number) => ({ now: new Date(T0.getTime() + ms) });
const input = (email: string, locale = "en", source = "default") => ({ email, locale, source });

// Compile-time proof that EmDash's real collection satisfies the local interface.
export const fitsEmDash = (collection: StorageCollection<Subscriber>): SubscriberStore => collection;

let store: ReturnType<typeof memoryStore>;
beforeEach(() => {
  store = memoryStore();
});

const mailed = async (email: string, ms = 0) => {
  const result = await subscribe(store, POLICY, at(ms), input(email));
  if (result.kind !== "mail") throw new Error("expected a mail");
  return result;
};

describe("subscribe", () => {
  test("first sign-up asks for a mail and stores only the token hash", async () => {
    const result = await mailed("a@b.test");
    expect(result.id).toBe(subscriberId(SECRET, "a@b.test"));
    expect(store.all()).toEqual([
      {
        id: result.id,
        data: {
          email: "a@b.test",
          locale: "en",
          status: "pending",
          createdAt: T0.toISOString(),
          confirmedAt: null,
          confirmTokenHash: hashConfirmToken(result.confirmToken),
          sources: ["default"],
        },
      },
    ]);
    expect(JSON.stringify(store.all())).not.toContain(result.confirmToken);
  });

  test("the mail result carries the revision it wrote", async () => {
    const result = await mailed("a@b.test");
    expect(result.revision).toBe((await store.getVersioned(result.id))?.revision);
  });

  test("the unsubscribe link of the mail is derived from the id", async () => {
    const { id } = await mailed("a@b.test");
    expect(await unsubscribe(store, POLICY, unsubscribeToken(SECRET, id))).toBe("unsubscribed");
  });

  test("second request within the cooldown is silent and keeps the token", async () => {
    const first = await mailed("a@b.test");
    expect(await subscribe(store, POLICY, at(9 * MINUTE), input("a@b.test"))).toEqual({ kind: "silent" });
    expect(await confirm(store, POLICY, at(9 * MINUTE), first.confirmToken)).toBe("confirmed");
  });

  test("after the cooldown a new token is issued and the old one is invalid", async () => {
    const first = await mailed("a@b.test");
    const second = await mailed("a@b.test", 10 * MINUTE);
    expect(second.confirmToken).not.toBe(first.confirmToken);
    expect(store.all()).toHaveLength(1);
    expect(store.all()[0]?.data.createdAt).toBe(at(10 * MINUTE).now.toISOString());
    expect(await confirm(store, POLICY, at(11 * MINUTE), first.confirmToken)).toBe("invalid");
    expect(await confirm(store, POLICY, at(11 * MINUTE), second.confirmToken)).toBe("confirmed");
  });

  test("a request on day 6 restarts the pending window", async () => {
    await mailed("a@b.test");
    const second = await mailed("a@b.test", 6 * DAY);
    expect(await purgePending(store, POLICY, at(8 * DAY))).toBe(0);
    expect(await confirm(store, POLICY, at(12 * DAY), second.confirmToken)).toBe("confirmed");
  });

  test("a confirmed address is silent and untouched", async () => {
    const first = await mailed("a@b.test");
    await confirm(store, POLICY, at(MINUTE), first.confirmToken);
    const before = store.all();
    expect(await subscribe(store, POLICY, at(DAY), input("a@b.test"))).toEqual({ kind: "silent" });
    expect(store.all()).toEqual(before);
  });

  test("case and spaces map to one document", async () => {
    await mailed("Jane@x.test");
    expect(await subscribe(store, POLICY, at(DAY), input("  jane@x.test "))).toMatchObject({ kind: "mail" });
    expect(store.all()).toHaveLength(1);
  });

  test("an invalid address is a programming error", async () => {
    await expect(subscribe(store, POLICY, at(0), input("nope"))).rejects.toBeInstanceOf(TypeError);
  });

  test("simultaneous first requests: one document, exactly one mail", async () => {
    const results = await Promise.all([
      subscribe(store, POLICY, at(0), input("a@b.test")),
      subscribe(store, POLICY, at(0), input("a@b.test")),
    ]);
    expect(store.all()).toHaveLength(1);
    expect(results.map((r) => r.kind).sort()).toEqual(["mail", "silent"]);
  });

  test("a lost insert race re-reads and applies the branch", async () => {
    const racing: SubscriberStore = {
      ...store,
      compareAndSet: async (id, revision, data) => {
        if (revision === null && store.all().length === 0) {
          await store.compareAndSet(id, null, { ...data, confirmTokenHash: "rival" });
        }
        return store.compareAndSet(id, revision, data);
      },
    };
    expect(await subscribe(racing, POLICY, at(0), input("a@b.test"))).toEqual({ kind: "silent" });
  });

  test("two lost update races end silent", async () => {
    await mailed("a@b.test");
    const conflicting: SubscriberStore = { ...store, compareAndSet: async () => ({ applied: false }) };
    expect(await subscribe(conflicting, POLICY, at(DAY), input("a@b.test"))).toEqual({ kind: "silent" });
  });

  test("a store failure propagates and the next request still works", async () => {
    const broken: SubscriberStore = { ...store, getVersioned: () => Promise.reject(new Error("db")) };
    await expect(subscribe(broken, POLICY, at(0), input("a@b.test"))).rejects.toThrow("db");
    expect(await subscribe(store, POLICY, at(0), input("a@b.test"))).toMatchObject({ kind: "mail" });
  });
});

describe("confirm", () => {
  test("a valid token confirms and keeps the first confirmation date on a second click", async () => {
    const { confirmToken } = await mailed("a@b.test");
    expect(await confirm(store, POLICY, at(MINUTE), confirmToken)).toBe("confirmed");
    expect(await confirm(store, POLICY, at(2 * MINUTE), confirmToken)).toBe("confirmed");
    expect(store.all()[0]?.data).toMatchObject({ status: "confirmed", confirmedAt: at(MINUTE).now.toISOString() });
  });

  test("an unknown token is invalid", async () => {
    expect(await confirm(store, POLICY, at(0), "unknown")).toBe("invalid");
  });

  test("past the pending TTL it is expired even before any purge, and nothing is confirmed", async () => {
    const { confirmToken } = await mailed("a@b.test");
    expect(await confirm(store, POLICY, at(7 * DAY + 1), confirmToken)).toBe("expired");
    expect(await countByStatus(store)).toEqual({ confirmed: 0, pending: 1 });
  });

  test("at exactly the TTL it is still accepted", async () => {
    const { confirmToken } = await mailed("a@b.test");
    expect(await confirm(store, POLICY, at(7 * DAY), confirmToken)).toBe("confirmed");
  });

  test("after unsubscribe the token is invalid", async () => {
    const { id, confirmToken } = await mailed("a@b.test");
    await unsubscribe(store, POLICY, unsubscribeToken(SECRET, id));
    expect(await confirm(store, POLICY, at(MINUTE), confirmToken)).toBe("invalid");
  });

  test("a lost write race is retried once", async () => {
    const { confirmToken } = await mailed("a@b.test");
    const flaky = ((): SubscriberStore => {
      const state = { failures: 1 };
      return {
        ...store,
        compareAndSet: async (id, revision, data) => {
          if (state.failures > 0) {
            state.failures -= 1;
            return { applied: false };
          }
          return store.compareAndSet(id, revision, data);
        },
      };
    })();
    expect(await confirm(flaky, POLICY, at(MINUTE), confirmToken)).toBe("confirmed");
  });

  test("two lost write races are an error, never a false answer", async () => {
    const { confirmToken } = await mailed("a@b.test");
    const conflicting: SubscriberStore = { ...store, compareAndSet: async () => ({ applied: false }) };
    await expect(confirm(conflicting, POLICY, at(MINUTE), confirmToken)).rejects.toThrow();
  });

  test("concurrent confirmations both answer confirmed", async () => {
    const { confirmToken } = await mailed("a@b.test");
    expect(
      await Promise.all([
        confirm(store, POLICY, at(MINUTE), confirmToken),
        confirm(store, POLICY, at(MINUTE), confirmToken),
      ]),
    ).toEqual(["confirmed", "confirmed"]);
  });
});

describe("unsubscribe", () => {
  test("deletes a pending and a confirmed subscriber", async () => {
    const pending = await mailed("p@b.test");
    const done = await mailed("c@b.test");
    await confirm(store, POLICY, at(MINUTE), done.confirmToken);
    expect(await unsubscribe(store, POLICY, unsubscribeToken(SECRET, pending.id))).toBe("unsubscribed");
    expect(await unsubscribe(store, POLICY, unsubscribeToken(SECRET, done.id))).toBe("unsubscribed");
    expect(store.all()).toEqual([]);
  });

  test("an already deleted id still answers unsubscribed", async () => {
    expect(await unsubscribe(store, POLICY, unsubscribeToken(SECRET, "gone"))).toBe("unsubscribed");
  });

  test("forged, foreign-secret and confirm tokens are invalid and delete nothing", async () => {
    const { id, confirmToken } = await mailed("a@b.test");
    const foreign = unsubscribeToken("o".repeat(32), id);
    expect(await unsubscribe(store, POLICY, "unknown")).toBe("invalid");
    expect(await unsubscribe(store, POLICY, foreign)).toBe("invalid");
    expect(await unsubscribe(store, POLICY, confirmToken)).toBe("invalid");
    expect(store.all()).toHaveLength(1);
  });

  test("a rotated secret invalidates earlier links", async () => {
    const { id } = await mailed("a@b.test");
    const rotated: Policy = { ...POLICY, secret: "r".repeat(32) };
    expect(await unsubscribe(store, rotated, unsubscribeToken(SECRET, id))).toBe("invalid");
  });
});

describe("purgePending", () => {
  test("deletes pending older than the TTL and keeps confirmed and recent ones", async () => {
    await mailed("old@b.test");
    const done = await mailed("done@b.test");
    await confirm(store, POLICY, at(MINUTE), done.confirmToken);
    await mailed("recent@b.test", 6 * DAY);
    expect(await purgePending(store, POLICY, at(7 * DAY + 1))).toBe(1);
    expect(store.all().map((e) => e.data.email).sort()).toEqual(["done@b.test", "recent@b.test"]);
  });

  test("a pending address exactly at the TTL is kept", async () => {
    await mailed("a@b.test");
    expect(await purgePending(store, POLICY, at(7 * DAY))).toBe(0);
  });

  test("pages through more rows than one query returns", async () => {
    await Array.from({ length: 230 }, (_, i) => `u${i}@b.test`).reduce(
      async (done, email) => {
        await done;
        await mailed(email);
      },
      Promise.resolve(),
    );
    expect(await purgePending(store, POLICY, at(8 * DAY))).toBe(230);
    expect(store.all()).toEqual([]);
  });

  test("a confirmation landing between the listing and the delete survives the purge", async () => {
    const { confirmToken } = await mailed("a@b.test");
    const racing: SubscriberStore = {
      ...store,
      getVersioned: async (id) => {
        const read = await store.getVersioned(id);
        await confirm(store, POLICY, at(6 * DAY), confirmToken);
        return read;
      },
    };
    expect(await purgePending(racing, POLICY, at(8 * DAY))).toBe(0);
    expect(store.all()[0]?.data.status).toBe("confirmed");
  });

  test("a re-subscribe landing between the listing and the delete survives the purge", async () => {
    await mailed("a@b.test");
    const racing: SubscriberStore = {
      ...store,
      getVersioned: async (id) => {
        const read = await store.getVersioned(id);
        await subscribe(store, POLICY, at(8 * DAY), input("a@b.test"));
        return read;
      },
    };
    expect(await purgePending(racing, POLICY, at(8 * DAY))).toBe(0);
    expect(store.all()).toHaveLength(1);
  });

  test("a confirmation landing between the listing and the re-read survives the purge", async () => {
    const { confirmToken } = await mailed("a@b.test");
    const racing: SubscriberStore = {
      ...store,
      query: async (options) => {
        const page = await store.query(options);
        await confirm(store, POLICY, at(6 * DAY), confirmToken);
        return page;
      },
    };
    expect(await purgePending(racing, POLICY, at(8 * DAY))).toBe(0);
    expect(store.all()[0]?.data.status).toBe("confirmed");
  });

  test("a re-subscribe landing between the listing and the re-read survives the purge", async () => {
    await mailed("a@b.test");
    const racing: SubscriberStore = {
      ...store,
      query: async (options) => {
        const page = await store.query(options);
        await subscribe(store, POLICY, at(8 * DAY), input("a@b.test"));
        return page;
      },
    };
    expect(await purgePending(racing, POLICY, at(8 * DAY))).toBe(0);
    expect(store.all().map((e) => e.data.createdAt)).toEqual([at(8 * DAY).now.toISOString()]);
  });

  test("concurrent purges end with nothing left and no error", async () => {
    await mailed("a@b.test");
    await mailed("b@b.test");
    const counts = await Promise.all([
      purgePending(store, POLICY, at(8 * DAY)),
      purgePending(store, POLICY, at(8 * DAY)),
    ]);
    expect(counts.reduce((sum, n) => sum + n, 0)).toBe(2);
    expect(store.all()).toEqual([]);
  });
});

describe("importConfirmed", () => {
  const row = (email: string) => ({
    email,
    locale: "fr",
    createdAt: "2026-01-01T00:00:00.000Z",
    confirmedAt: "2026-01-02T00:00:00.000Z",
  });

  test("imports confirmed subscribers with their dates", async () => {
    expect(await importConfirmed(store, POLICY, [row("A@b.test")])).toEqual({ imported: 1, skipped: 0 });
    expect(store.all()[0]).toEqual({
      id: subscriberId(SECRET, "a@b.test"),
      data: { ...row("a@b.test"), status: "confirmed", confirmTokenHash: null, sources: ["default"] },
    });
  });

  test("skips an existing address, a duplicate row and an invalid address", async () => {
    await mailed("a@b.test");
    expect(await importConfirmed(store, POLICY, [row("a@b.test"), row("n@b.test"), row("N@b.test"), row("bad")])).toEqual({
      imported: 1,
      skipped: 3,
    });
    expect(store.all().find((e) => e.data.email === "a@b.test")?.data.status).toBe("pending");
  });
});

describe("counts and listing", () => {
  test("countByStatus separates pending and confirmed", async () => {
    await mailed("a@b.test");
    const done = await mailed("b@b.test");
    await confirm(store, POLICY, at(MINUTE), done.confirmToken);
    expect(await countByStatus(store)).toEqual({ confirmed: 1, pending: 1 });
  });

  test("listConfirmed lists confirmed only, oldest first, 25 per page with a cursor", async () => {
    await mailed("pending@b.test");
    await importConfirmed(
      store,
      POLICY,
      Array.from({ length: 30 }, (_, i) => ({
        email: `u${String(i).padStart(2, "0")}@b.test`,
        locale: "en",
        createdAt: new Date(T0.getTime() + i * 1000).toISOString(),
        confirmedAt: T0.toISOString(),
      })),
    );
    const first = await listConfirmed(store);
    expect(first.items).toHaveLength(25);
    expect(first.items[0]?.data.email).toBe("u00@b.test");
    expect(first.cursor).toBeDefined();
    const second = await listConfirmed(store, first.cursor);
    expect(second.items.map((e) => e.data.email)).toEqual(["u25", "u26", "u27", "u28", "u29"].map((n) => `${n}@b.test`));
    expect(second.cursor).toBeUndefined();
  });

  test("listSubscribers lists every status, newest first, 25 per page with a cursor", async () => {
    await importConfirmed(
      store,
      POLICY,
      Array.from({ length: 29 }, (_, i) => ({
        email: `u${String(i).padStart(2, "0")}@b.test`,
        locale: "en",
        createdAt: new Date(T0.getTime() - (i + 1) * 1000).toISOString(),
        confirmedAt: T0.toISOString(),
      })),
    );
    await mailed("pending@b.test");
    const first = await listSubscribers(store);
    expect(first.items).toHaveLength(25);
    expect(first.items[0]?.data).toMatchObject({ email: "pending@b.test", status: "pending" });
    expect(first.items[1]?.data.email).toBe("u00@b.test");
    expect(first.cursor).toBeDefined();
    const second = await listSubscribers(store, first.cursor);
    expect(second.items.map((e) => e.data.email)).toEqual(["u24", "u25", "u26", "u27", "u28"].map((n) => `${n}@b.test`));
    expect(second.cursor).toBeUndefined();
  });

  test("deleteSubscriber reports whether something was deleted", async () => {
    const { id } = await mailed("a@b.test");
    expect(await deleteSubscriber(store, id)).toBe(true);
    expect(await deleteSubscriber(store, id)).toBe(false);
  });
});

describe("sources", () => {
  const from = (email: string, source: string) => input(email, "en", source);
  const only = (): Subscriber => {
    const [entry] = store.all();
    if (entry === undefined || store.all().length !== 1) throw new Error("expected one subscriber");
    return entry.data;
  };
  const mailedFrom = async (source: string, ms: number) => {
    const result = await subscribe(store, POLICY, at(ms), from("a@b.test", source));
    if (result.kind !== "mail") throw new Error("expected a mail");
    return result;
  };
  const confirmedFromDefault = async () => {
    const { confirmToken } = await mailedFrom("default", 0);
    await confirm(store, POLICY, at(MINUTE), confirmToken);
  };

  test("within the cooldown a pending address gains the source without another mail", async () => {
    const first = await mailedFrom("default", 0);
    expect(await subscribe(store, POLICY, at(MINUTE), from("a@b.test", "beta"))).toEqual({ kind: "silent" });
    expect(await confirm(store, POLICY, at(2 * MINUTE), first.confirmToken)).toBe("confirmed");
    expect(only().sources).toEqual(["default", "beta"]);
  });

  test("after the cooldown a pending address keeps its earlier source", async () => {
    await mailedFrom("default", 0);
    await mailedFrom("beta", 10 * MINUTE);
    expect(only()).toMatchObject({ status: "pending", sources: ["default", "beta"] });
  });

  test("an expired request does not carry its sources over", async () => {
    await mailedFrom("default", 0);
    await mailedFrom("beta", 8 * DAY);
    expect(only().sources).toEqual(["beta"]);
  });

  test("a confirmed address gains a source only once its owner confirms it", async () => {
    await confirmedFromDefault();
    const { confirmToken } = await mailedFrom("beta", DAY);
    expect(only()).toMatchObject({ status: "confirmed", sources: ["default"], sourceRequest: { sources: ["beta"] } });
    expect(await confirm(store, POLICY, at(2 * DAY), confirmToken)).toBe("confirmed");
    expect(only().sources).toEqual(["default", "beta"]);
    expect(only()).not.toHaveProperty("sourceRequest");
    expect(only().confirmedAt).toBe(at(MINUTE).now.toISOString());
    expect(await confirm(store, POLICY, at(2 * DAY), confirmToken)).toBe("confirmed");
  });

  test("a confirmed address is silent for a source it already has", async () => {
    await confirmedFromDefault();
    expect(await subscribe(store, POLICY, at(DAY), from("a@b.test", "default"))).toEqual({ kind: "silent" });
  });

  test("invented sources do not skip the cooldown of a confirmed address", async () => {
    await confirmedFromDefault();
    const { confirmToken } = await mailedFrom("beta", DAY);
    expect(await subscribe(store, POLICY, at(DAY + MINUTE), from("a@b.test", "gamma"))).toEqual({ kind: "silent" });
    await confirm(store, POLICY, at(DAY + 2 * MINUTE), confirmToken);
    expect(only().sources).toEqual(["default", "beta", "gamma"]);
  });

  test("an expired source request leaves the subscriber confirmed", async () => {
    await confirmedFromDefault();
    const { confirmToken } = await mailedFrom("beta", DAY);
    expect(await confirm(store, POLICY, at(9 * DAY), confirmToken)).toBe("expired");
    expect(only()).toMatchObject({ status: "confirmed", sources: ["default"] });
  });

  test("withdrawing after a failed mail keeps a confirmed subscriber and drops a new one", async () => {
    await withdraw(store, await mailedFrom("default", 0));
    expect(store.all()).toEqual([]);
    await confirmedFromDefault();
    const before = only();
    await withdraw(store, await mailedFrom("beta", DAY));
    expect(only()).toEqual(before);
  });

  test("a subscriber stored before 0.4 counts as the default source", async () => {
    const { confirmToken } = await mailedFrom("default", 0);
    await confirm(store, POLICY, at(MINUTE), confirmToken);
    const { email, locale, status, createdAt, confirmedAt, confirmTokenHash } = only();
    const old: Subscriber = { email, locale, status, createdAt, confirmedAt, confirmTokenHash };
    const id = subscriberId(SECRET, "a@b.test");
    await store.compareAndSet(id, (await store.getVersioned(id))?.revision ?? null, old);
    expect(await subscribe(store, POLICY, at(DAY), from("a@b.test", "default"))).toEqual({ kind: "silent" });
    const beta = await mailedFrom("beta", DAY);
    await confirm(store, POLICY, at(DAY), beta.confirmToken);
    expect(only().sources).toEqual(["default", "beta"]);
  });
});
