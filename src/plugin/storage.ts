import type { PluginStorageConfig, StorageCollection } from "emdash";
import type { PaginatedResult, Subscriber, SubscriberStore } from "../core/store.js";

export const STORAGE = {
  subscribers: { indexes: ["status", "createdAt", "confirmTokenHash", ["status", "createdAt"]] },
  meta: { indexes: [] },
} as const satisfies PluginStorageConfig;

const isStringArray = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

const isSourceRequest = (value: unknown): boolean =>
  typeof value === "object" &&
  value !== null &&
  "sources" in value &&
  isStringArray(value.sources) &&
  "requestedAt" in value &&
  typeof value.requestedAt === "string";

export const isSubscriber = (value: unknown): value is Subscriber =>
  typeof value === "object" &&
  value !== null &&
  "email" in value &&
  typeof value.email === "string" &&
  "locale" in value &&
  typeof value.locale === "string" &&
  "status" in value &&
  (value.status === "pending" || value.status === "confirmed") &&
  "createdAt" in value &&
  typeof value.createdAt === "string" &&
  "confirmedAt" in value &&
  (value.confirmedAt === null || typeof value.confirmedAt === "string") &&
  "confirmTokenHash" in value &&
  (value.confirmTokenHash === null || typeof value.confirmTokenHash === "string") &&
  (!("sources" in value) || isStringArray(value.sources)) &&
  (!("sourceRequest" in value) || isSourceRequest(value.sourceRequest));

/** Reads drop documents that fail `isSubscriber` and report their id to `onInvalid`; writes pass through. */
export const subscriberStore = (
  collection: StorageCollection<unknown>,
  onInvalid: (id: string) => void = () => undefined,
): SubscriberStore => {
  const valid = (id: string, value: unknown): value is Subscriber => {
    if (isSubscriber(value)) return true;
    onInvalid(id);
    return false;
  };
  return {
    get: async (id) => {
      const value = await collection.get(id);
      return value !== null && valid(id, value) ? value : null;
    },
    getVersioned: async (id) => {
      const found = await collection.getVersioned(id);
      return found !== null && valid(id, found.value) ? { value: found.value, revision: found.revision } : null;
    },
    compareAndSet: (id, expectedRevision, data) => collection.compareAndSet(id, expectedRevision, data),
    delete: (id) => collection.delete(id),
    compareAndDelete: (id, expectedRevision) => collection.compareAndDelete(id, expectedRevision),
    query: async (options): Promise<PaginatedResult<Readonly<{ id: string; data: Subscriber }>>> => {
      const page = await collection.query(options);
      return {
        ...page,
        items: page.items.flatMap(({ id, data }) => (valid(id, data) ? [{ id, data }] : [])),
      };
    },
    count: (where) => collection.count(where),
  };
};
