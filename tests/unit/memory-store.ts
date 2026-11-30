import { randomUUID } from "node:crypto";
import type {
  ConditionalWriteResult,
  PaginatedResult,
  QueryOptions,
  Subscriber,
  SubscriberStore,
  WhereClause,
  WhereValue,
} from "../../src/core/store.js";

type Row = Readonly<{ data: Subscriber; revision: string }>;
type Entry = Readonly<{ id: string; data: Subscriber }>;

const DEFAULT_LIMIT = 50;

const matches = (value: unknown, expected: WhereValue): boolean => {
  if (expected === null || typeof expected !== "object") return value === expected;
  if (typeof value !== "string" && typeof value !== "number") return false;
  const { gt, gte, lt, lte } = expected;
  return (
    (gt === undefined || value > gt) &&
    (gte === undefined || value >= gte) &&
    (lt === undefined || value < lt) &&
    (lte === undefined || value <= lte)
  );
};

const satisfies = (data: Subscriber, where: WhereClause): boolean =>
  Object.entries(where).every(([field, expected]) => matches(Object.entries(data).find(([k]) => k === field)?.[1], expected));

const sortKey = (entry: Entry, field: string | undefined): string =>
  JSON.stringify([field === undefined ? "" : (Object.entries(entry.data).find(([k]) => k === field)?.[1] ?? ""), entry.id]);

/** Keyset cursor (sort value and id of the last item), so deleting what was returned never skips a row. */
export const memoryStore = (): SubscriberStore & Readonly<{ all: () => readonly Entry[] }> => {
  const rows = new Map<string, Row>();
  const all = (): readonly Entry[] => [...rows].map(([id, row]) => ({ id, data: row.data }));

  const query = async (options: QueryOptions = {}): Promise<PaginatedResult<Entry>> => {
    const order = Object.entries(options.orderBy ?? {})[0];
    const descending = order?.[1] === "desc";
    const field = order?.[0];
    const sorted = all()
      .filter((entry) => satisfies(entry.data, options.where ?? {}))
      .map((entry) => ({ entry, key: sortKey(entry, field) }))
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0) * (descending ? -1 : 1));
    const { cursor } = options;
    const rest = cursor === undefined
      ? sorted
      : sorted.filter(({ key }) => (descending ? key < cursor : key > cursor));
    const limit = options.limit ?? DEFAULT_LIMIT;
    const page = rest.slice(0, limit);
    const hasMore = rest.length > limit;
    const last = page.at(-1);
    return {
      items: page.map(({ entry }) => entry),
      hasMore,
      ...(hasMore && last !== undefined ? { cursor: last.key } : {}),
    };
  };

  const compareAndSet = async (
    id: string,
    expectedRevision: string | null,
    data: Subscriber,
  ): Promise<ConditionalWriteResult> => {
    const current = rows.get(id);
    const allowed = expectedRevision === null ? current === undefined : current?.revision === expectedRevision;
    if (!allowed) return { applied: false };
    const revision = randomUUID();
    rows.set(id, { data, revision });
    return { applied: true, revision };
  };

  return {
    all,
    query,
    compareAndSet,
    get: async (id) => rows.get(id)?.data ?? null,
    getVersioned: async (id) => {
      const row = rows.get(id);
      return row === undefined ? null : { value: row.data, revision: row.revision };
    },
    delete: async (id) => rows.delete(id),
    compareAndDelete: async (id, expectedRevision) => ({
      applied: rows.get(id)?.revision === expectedRevision && rows.delete(id),
    }),
    count: async (where = {}) => all().filter((entry) => satisfies(entry.data, where)).length,
  };
};
