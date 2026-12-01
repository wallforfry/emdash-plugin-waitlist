import { randomUUID } from "node:crypto";
import type { EmailMessage, LogAccess, RouteContext, SettingsAccess, StorageCollection } from "emdash";
import type { Subscriber, WhereClause, WhereValue } from "../../src/core/store.js";
import { isSubscriber } from "../../src/plugin/storage.js";
import { memoryStore } from "./memory-store.js";

const unsupported = (name: string) => async (): Promise<never> => {
  throw new Error(`${name} is not faked`);
};

const UNSUPPORTED_BATCH = {
  put: unsupported("put"),
  exists: unsupported("exists"),
  getMany: unsupported("getMany"),
  putMany: unsupported("putMany"),
  deleteMany: unsupported("deleteMany"),
  updateIf: unsupported("updateIf"),
};

/** The memory store filters on equality and ranges only, which is all the plugin asks for. */
const rangeOnly = (where: NonNullable<Parameters<StorageCollection["query"]>[0]>["where"] = {}): WhereClause =>
  Object.fromEntries(
    Object.entries(where).map(([field, value]): [string, WhereValue] => {
      if (typeof value === "object" && value !== null && ("in" in value || "startsWith" in value)) {
        throw new Error(`the ${field} filter is not faked`);
      }
      return [field, value];
    }),
  );

const subscriberCollection = (store: ReturnType<typeof memoryStore>): StorageCollection => ({
  ...UNSUPPORTED_BATCH,
  get: store.get,
  getVersioned: store.getVersioned,
  compareAndSet: async (id, expectedRevision, data) => {
    if (!isSubscriber(data)) throw new Error("not a subscriber");
    return store.compareAndSet(id, expectedRevision, data);
  },
  compareAndDelete: store.compareAndDelete,
  delete: store.delete,
  query: async ({ where, ...options } = {}) => {
    const page = await store.query({ ...options, where: rangeOnly(where) });
    return { ...page, items: [...page.items] };
  },
  count: store.count,
});

const documentCollection = (): StorageCollection => {
  const rows = new Map<string, Readonly<{ data: unknown; revision: string }>>();
  return {
    ...UNSUPPORTED_BATCH,
    get: async (id) => rows.get(id)?.data ?? null,
    getVersioned: async (id) => {
      const row = rows.get(id);
      return row === undefined ? null : { value: row.data, revision: row.revision };
    },
    compareAndSet: async (id, expectedRevision, data) => {
      const current = rows.get(id);
      const allowed = expectedRevision === null ? current === undefined : current?.revision === expectedRevision;
      if (!allowed) return { applied: false };
      const revision = randomUUID();
      rows.set(id, { data, revision });
      return { applied: true, revision };
    },
    compareAndDelete: unsupported("compareAndDelete"),
    delete: async (id) => rows.delete(id),
    query: async () => ({ items: [...rows].map(([id, row]) => ({ id, data: row.data })), hasMore: false }),
    count: async () => rows.size,
  };
};

/** Values are kept as JSON, as in EmDash's options table; a key marked failing throws like an undecryptable secret. */
const fakeSettings = () => {
  const rows = new Map<string, Readonly<{ json: string; revision: string }>>();
  const failing = new Set<string>();
  const readable = (key: string) => {
    if (failing.has(key)) throw new Error("PLUGIN_SETTING_DECRYPTION_FAILED");
    return rows.get(key);
  };
  const access: SettingsAccess = {
    get: async (key) => {
      const row = readable(key);
      return row === undefined ? null : JSON.parse(row.json);
    },
    getVersioned: async (key) => {
      const row = readable(key);
      return row === undefined ? null : { value: JSON.parse(row.json), revision: row.revision };
    },
    set: async (key, value) => void rows.set(key, { json: JSON.stringify(value), revision: randomUUID() }),
    compareAndSet: async (key, expectedRevision, value) => {
      if ((rows.get(key)?.revision ?? null) !== expectedRevision) return { applied: false };
      const revision = randomUUID();
      rows.set(key, { json: JSON.stringify(value), revision });
      return { applied: true, revision };
    },
    delete: async (key) => rows.delete(key),
    compareAndDelete: unsupported("compareAndDelete"),
    list: unsupported("list"),
  };
  return { access, fail: (key: string) => void failing.add(key) };
};

export type Line = Readonly<{ level: string; message: string }>;

/** One site: its subscribers, its plugin settings, its sent mails and its log, shared by every request made on it. */
export const fakeSite = () => {
  const store = memoryStore();
  const storage = { subscribers: subscriberCollection(store), meta: documentCollection() };
  const settings = fakeSettings();
  const mails: EmailMessage[] = [];
  const lines: Line[] = [];
  const record = (level: string) => (message: string) => void lines.push({ level, message });
  const log: LogAccess = { debug: record("debug"), info: record("info"), warn: record("warn"), error: record("error") };

  const request = (input: unknown, url = "https://acme.test/_emdash/api/plugins/waitlist/x"): RouteContext => ({
    plugin: { id: "waitlist", version: "0.0.0" },
    storage,
    kv: fakeSettings().access,
    settings: settings.access,
    log,
    site: { name: "Acme", url: "https://acme.test", locale: "en" },
    url: (path) => new URL(path, "https://acme.test").href,
    email: { send: async (message) => void mails.push(message) },
    input,
    request: new Request(url),
    requestMeta: { ip: null, userAgent: null, referer: null, geo: null },
  });

  return { store, settings, mails, lines, request };
};

export const formInput = (fields: Readonly<Record<string, string>>) => ({
  entries: Object.entries(fields).map(([name, value]) => ({ kind: "text" as const, name, value })),
});

export const confirmedSubscriber = (email: string): Subscriber => ({
  email,
  locale: "en",
  status: "confirmed",
  createdAt: "2026-11-30T10:00:00.000Z",
  confirmedAt: "2026-11-30T10:00:00.000Z",
  confirmTokenHash: null,
});
