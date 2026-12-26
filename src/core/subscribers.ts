import { normalizeEmail } from "./email-address.js";
import { DEFAULT_SOURCE, mergeSources, sourcesOf } from "./sources.js";
import type { Subscriber, SubscriberStore } from "./store.js";
import { hashConfirmToken, newConfirmToken, subscriberId, verifyUnsubscribeToken } from "./tokens.js";

export type { Subscriber, SubscriberStore } from "./store.js";

export type Clock = Readonly<{ now: Date }>;
export type Policy = Readonly<{ secret: string; pendingTtlMs: number; cooldownMs: number }>;

/**
 * `revision` is the one written, so that a sign-up whose mail failed can be withdrawn without a race. `confirmed`
 * is the subscriber as it stood before, when the address was already confirmed.
 */
export type SubscribeResult =
  | Readonly<{ kind: "mail"; id: string; confirmToken: string; revision: string; confirmed: Subscriber | null }>
  | Readonly<{ kind: "silent" }>;
export type ImportRow = Readonly<{
  email: string;
  locale: string;
  createdAt: string;
  confirmedAt: string;
  sources?: readonly string[];
}>;

const SILENT: SubscribeResult = { kind: "silent" };
const PURGE_PAGE_SIZE = 100;
const LIST_PAGE_SIZE = 25;

const ageMs = (clock: Clock, iso: string): number => clock.now.getTime() - Date.parse(iso);

type Write = Readonly<{ data: Subscriber; mails: boolean }>;

/**
 * What a sign-up writes, null for nothing. A new source never skips the cooldown, or anyone could flood an address
 * by inventing sources: within it, the source joins the request whose mail is already out.
 */
const signUpWrite = (
  existing: Subscriber | undefined,
  policy: Policy,
  clock: Clock,
  input: Readonly<{ email: string; locale: string; source: string; hash: string }>,
): Write | null => {
  const { source, hash } = input;
  const now = clock.now.toISOString();
  const cooling = (since: string): boolean => ageMs(clock, since) < policy.cooldownMs;
  /** Sources of an expired request are dropped: its owner never confirmed them. */
  const kept = (sources: readonly string[], since: string): readonly string[] =>
    ageMs(clock, since) > policy.pendingTtlMs ? [] : sources;

  if (existing?.status === "confirmed") {
    if (sourcesOf(existing).includes(source)) return null;
    const request = existing.sourceRequest;
    if (request !== undefined && cooling(request.requestedAt)) {
      if (request.sources.includes(source)) return null;
      const sources = mergeSources(request.sources, [source]);
      return { data: { ...existing, sourceRequest: { ...request, sources } }, mails: false };
    }
    const earlier = request === undefined ? [] : kept(request.sources, request.requestedAt);
    const sourceRequest = { sources: mergeSources(earlier, [source]), requestedAt: now };
    return { data: { ...existing, confirmTokenHash: hash, sourceRequest }, mails: true };
  }

  if (existing !== undefined && cooling(existing.createdAt)) {
    if (sourcesOf(existing).includes(source)) return null;
    return { data: { ...existing, sources: mergeSources(sourcesOf(existing), [source]) }, mails: false };
  }
  return {
    data: {
      email: input.email,
      locale: input.locale,
      status: "pending",
      createdAt: now,
      confirmedAt: null,
      confirmTokenHash: hash,
      sources: mergeSources(existing === undefined ? [] : kept(sourcesOf(existing), existing.createdAt), [source]),
    },
    mails: true,
  };
};

export const subscribe = async (
  store: SubscriberStore,
  policy: Policy,
  clock: Clock,
  input: Readonly<{ email: string; locale: string; source: string }>,
): Promise<SubscribeResult> => {
  const email = normalizeEmail(input.email);
  if (email === null) throw new TypeError("subscribe expects a valid e-mail address");
  const id = subscriberId(policy.secret, email);
  const { token, hash } = newConfirmToken();

  const apply = async (retriesLeft: number): Promise<SubscribeResult> => {
    const existing = await store.getVersioned(id);
    const write = signUpWrite(existing?.value, policy, clock, { email, locale: input.locale, source: input.source, hash });
    if (write === null) return SILENT;
    const written = await store.compareAndSet(id, existing?.revision ?? null, write.data);
    if (written.applied) {
      if (!write.mails) return SILENT;
      const confirmed = existing?.value.status === "confirmed" ? existing.value : null;
      return { kind: "mail", id, confirmToken: token, revision: written.revision, confirmed };
    }
    return retriesLeft > 0 ? apply(retriesLeft - 1) : SILENT;
  };
  return apply(1);
};

/** Undoes a sign-up whose mail failed: an address already confirmed stays confirmed, as it was. */
export const withdraw = async (
  store: SubscriberStore,
  signUp: Extract<SubscribeResult, { kind: "mail" }>,
): Promise<void> => {
  await (signUp.confirmed === null
    ? store.compareAndDelete(signUp.id, signUp.revision)
    : store.compareAndSet(signUp.id, signUp.revision, signUp.confirmed));
};

/** The confirmed document, "confirmed" when there is nothing left to confirm, "expired" past the delay. */
const confirmation = (current: Subscriber, policy: Policy, clock: Clock): Subscriber | "confirmed" | "expired" => {
  if (current.status === "pending") {
    if (ageMs(clock, current.createdAt) > policy.pendingTtlMs) return "expired";
    return { ...current, status: "confirmed", confirmedAt: clock.now.toISOString() };
  }
  const { sourceRequest, ...confirmed } = current;
  if (sourceRequest === undefined) return "confirmed";
  if (ageMs(clock, sourceRequest.requestedAt) > policy.pendingTtlMs) return "expired";
  return { ...confirmed, sources: mergeSources(sourcesOf(current), sourceRequest.sources) };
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
    const next = confirmation(current.value, policy, clock);
    if (typeof next === "string") return next;
    const written = await store.compareAndSet(found.id, current.revision, next);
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
      sources: row.sources ?? [DEFAULT_SOURCE],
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
