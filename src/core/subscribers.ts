import { normalizeEmail } from "./email-address.js";
import type { Subscriber, SubscriberStore } from "./store.js";
import { hashConfirmToken, newConfirmToken, subscriberId, verifyUnsubscribeToken } from "./tokens.js";

export type { Subscriber, SubscriberStore } from "./store.js";

export type Clock = Readonly<{ now: Date }>;
export type Policy = Readonly<{ secret: string; pendingTtlMs: number; cooldownMs: number }>;

/** `revision` is the one written, so that a sign-up whose mail failed can be withdrawn without a race. */
export type SubscribeResult =
  | Readonly<{ kind: "mail"; id: string; confirmToken: string; revision: string }>
  | Readonly<{ kind: "silent" }>;
export type ImportRow = Readonly<{ email: string; locale: string; createdAt: string; confirmedAt: string }>;

const SILENT: SubscribeResult = { kind: "silent" };
const PURGE_PAGE_SIZE = 100;
const LIST_PAGE_SIZE = 25;

const ageMs = (clock: Clock, iso: string): number => clock.now.getTime() - Date.parse(iso);

export const subscribe = async (
  store: SubscriberStore,
  policy: Policy,
  clock: Clock,
  input: Readonly<{ email: string; locale: string }>,
): Promise<SubscribeResult> => {
  const email = normalizeEmail(input.email);
  if (email === null) throw new TypeError("subscribe expects a valid e-mail address");
  const id = subscriberId(policy.secret, email);
  const { token, hash } = newConfirmToken();
  const fresh: Subscriber = {
    email,
    locale: input.locale,
    status: "pending",
    createdAt: clock.now.toISOString(),
    confirmedAt: null,
    confirmTokenHash: hash,
  };

  const apply = async (retriesLeft: number): Promise<SubscribeResult> => {
    const existing = await store.getVersioned(id);
    if (existing?.value.status === "confirmed") return SILENT;
    if (existing !== null && ageMs(clock, existing.value.createdAt) < policy.cooldownMs) return SILENT;
    const written = await store.compareAndSet(id, existing?.revision ?? null, fresh);
    if (written.applied) return { kind: "mail", id, confirmToken: token, revision: written.revision };
    return retriesLeft > 0 ? apply(retriesLeft - 1) : SILENT;
  };
  return apply(1);
};

export const confirm = async (
  store: SubscriberStore,
  policy: Policy,
  clock: Clock,
  token: string,
): Promise<"confirmed" | "expired" | "invalid"> => {
  const hash = hashConfirmToken(token);
  const { items } = await store.query({ where: { confirmTokenHash: hash }, limit: 1 });
  const found = items[0];
  if (found === undefined) return "invalid";

  const apply = async (retriesLeft: number): Promise<"confirmed" | "expired" | "invalid"> => {
    const current = await store.getVersioned(found.id);
    if (current === null || current.value.confirmTokenHash !== hash) return "invalid";
    if (current.value.status === "confirmed") return "confirmed";
    if (ageMs(clock, current.value.createdAt) > policy.pendingTtlMs) return "expired";
    const written = await store.compareAndSet(found.id, current.revision, {
      ...current.value,
      status: "confirmed",
      confirmedAt: clock.now.toISOString(),
    });
    if (written.applied) return "confirmed";
    if (retriesLeft > 0) return apply(retriesLeft - 1);
    throw new Error("Confirmation lost a write race twice");
  };
  return apply(1);
};

export const unsubscribe = async (
  store: SubscriberStore,
  policy: Policy,
  token: string,
): Promise<"unsubscribed" | "invalid"> => {
  const id = verifyUnsubscribeToken(policy.secret, token);
  if (id === null) return "invalid";
  await store.delete(id);
  return "unsubscribed";
};

export const purgePending = async (store: SubscriberStore, policy: Policy, clock: Clock): Promise<number> => {
  const cutoff = new Date(clock.now.getTime() - policy.pendingTtlMs).toISOString();
  const purgeIfStillStale = async (id: string): Promise<boolean> => {
    const current = await store.getVersioned(id);
    if (current === null || current.value.status !== "pending" || ageMs(clock, current.value.createdAt) <= policy.pendingTtlMs) {
      return false;
    }
    return (await store.compareAndDelete(id, current.revision)).applied;
  };
  const purgePage = async (cursor: string | undefined, purged: number): Promise<number> => {
    const page = await store.query({
      where: { status: "pending", createdAt: { lt: cutoff } },
      limit: PURGE_PAGE_SIZE,
      ...(cursor === undefined ? {} : { cursor }),
    });
    const deleted = (await Promise.all(page.items.map(({ id }) => purgeIfStillStale(id)))).filter(Boolean).length;
    return page.hasMore && page.cursor !== undefined ? purgePage(page.cursor, purged + deleted) : purged + deleted;
  };
  return purgePage(undefined, 0);
};

export const importConfirmed = async (
  store: SubscriberStore,
  policy: Policy,
  rows: readonly ImportRow[],
): Promise<Readonly<{ imported: number; skipped: number }>> => {
  const importRow = async (row: ImportRow): Promise<boolean> => {
    const email = normalizeEmail(row.email);
    if (email === null) return false;
    const written = await store.compareAndSet(subscriberId(policy.secret, email), null, {
      email,
      locale: row.locale,
      status: "confirmed",
      createdAt: row.createdAt,
      confirmedAt: row.confirmedAt,
      confirmTokenHash: null,
    });
    return written.applied;
  };
  const outcomes = await rows.reduce<Promise<readonly boolean[]>>(
    async (done, row) => [...(await done), await importRow(row)],
    Promise.resolve([]),
  );
  const imported = outcomes.filter(Boolean).length;
  return { imported, skipped: outcomes.length - imported };
};

export const countByStatus = async (store: SubscriberStore): Promise<Readonly<{ confirmed: number; pending: number }>> => {
  const [confirmed, pending] = await Promise.all([
    store.count({ status: "confirmed" }),
    store.count({ status: "pending" }),
  ]);
  return { confirmed, pending };
};

export const listConfirmed = async (
  store: SubscriberStore,
  cursor?: string,
): Promise<Readonly<{ items: readonly Readonly<{ id: string; data: Subscriber }>[]; cursor?: string }>> => {
  const page = await store.query({
    where: { status: "confirmed" },
    orderBy: { createdAt: "asc" },
    limit: LIST_PAGE_SIZE,
    ...(cursor === undefined ? {} : { cursor }),
  });
  return { items: page.items, ...(page.hasMore && page.cursor !== undefined ? { cursor: page.cursor } : {}) };
};

/** Every subscriber, newest sign-up first, so that any of them can be erased from the admin page. */
export const listSubscribers = async (
  store: SubscriberStore,
  cursor?: string,
): Promise<Readonly<{ items: readonly Readonly<{ id: string; data: Subscriber }>[]; cursor?: string }>> => {
  const page = await store.query({
    orderBy: { createdAt: "desc" },
    limit: LIST_PAGE_SIZE,
    ...(cursor === undefined ? {} : { cursor }),
  });
  return { items: page.items, ...(page.hasMore && page.cursor !== undefined ? { cursor: page.cursor } : {}) };
};

export const deleteSubscriber = (store: SubscriberStore, id: string): Promise<boolean> => store.delete(id);
