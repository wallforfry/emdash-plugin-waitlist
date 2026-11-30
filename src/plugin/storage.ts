import type { PluginStorageConfig, StorageCollection } from "emdash";
import type { PaginatedResult, Subscriber, SubscriberStore } from "../core/store.js";

export const STORAGE = {
  subscribers: { indexes: ["status", "createdAt", "confirmTokenHash", ["status", "createdAt"]] },
} as const satisfies PluginStorageConfig;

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
  (value.confirmTokenHash === null || typeof value.confirmTokenHash === "string");

/** Reads drop documents that fail `isSubscriber`; writes pass through. */
export const subscriberStore = (collection: StorageCollection<unknown>): SubscriberStore => ({
  get: async (id) => {
    const value = await collection.get(id);
    return isSubscriber(value) ? value : null;
  },
  getVersioned: async (id) => {
    const found = await collection.getVersioned(id);
    return found !== null && isSubscriber(found.value) ? { value: found.value, revision: found.revision } : null;
  },
  compareAndSet: (id, expectedRevision, data) => collection.compareAndSet(id, expectedRevision, data),
  delete: (id) => collection.delete(id),
  compareAndDelete: (id, expectedRevision) => collection.compareAndDelete(id, expectedRevision),
  query: async (options): Promise<PaginatedResult<Readonly<{ id: string; data: Subscriber }>>> => {
    const page = await collection.query(options);
    return {
      ...page,
      items: page.items.flatMap(({ id, data }) => (isSubscriber(data) ? [{ id, data }] : [])),
    };
  },
  count: (where) => collection.count(where),
});
