/** Subset of EmDash's `StorageCollection`, copied so that `src/core` never imports emdash. */

export type RangeFilter = Readonly<{
  gt?: number | string;
  gte?: number | string;
  lt?: number | string;
  lte?: number | string;
}>;

export type WhereValue = string | number | boolean | null | RangeFilter;

export type WhereClause = Readonly<Record<string, WhereValue>>;

export type QueryOptions = Readonly<{
  where?: WhereClause;
  orderBy?: Readonly<Record<string, "asc" | "desc">>;
  limit?: number;
  cursor?: string;
}>;

export type PaginatedResult<T> = Readonly<{
  items: readonly T[];
  cursor?: string;
  hasMore: boolean;
}>;

export type VersionedValue<T> = Readonly<{ value: T; revision: string }>;

export type ConditionalWriteResult = Readonly<{ applied: true; revision: string }> | Readonly<{ applied: false }>;

export type ConditionalDeleteResult = Readonly<{ applied: boolean }>;

/** Sources asked for with an address already confirmed, waiting for its owner to confirm them too. */
export type SourceRequest = Readonly<{ sources: readonly string[]; requestedAt: string }>;

export type Subscriber = Readonly<{
  email: string;
  locale: string;
  status: "pending" | "confirmed";
  /** ISO, refreshed at every confirmation mail while pending. */
  createdAt: string;
  confirmedAt: string | null;
  /** sha256 hex of the confirmation token. Kept after confirmation so that a second click still resolves. */
  confirmTokenHash: string | null;
  /** The forms the address signed up from; absent on a document stored before 0.4 (`sourcesOf`). */
  sources?: readonly string[];
  /** Only on a confirmed subscriber: `confirmTokenHash` is then the token of this request. */
  sourceRequest?: SourceRequest;
}>;

export interface SubscriberStore {
  get(id: string): Promise<Subscriber | null>;
  getVersioned(id: string): Promise<VersionedValue<Subscriber> | null>;
  compareAndSet(id: string, expectedRevision: string | null, data: Subscriber): Promise<ConditionalWriteResult>;
  delete(id: string): Promise<boolean>;
  compareAndDelete(id: string, expectedRevision: string): Promise<ConditionalDeleteResult>;
  query(options?: QueryOptions): Promise<PaginatedResult<Readonly<{ id: string; data: Subscriber }>>>;
  count(where?: WhereClause): Promise<number>;
}
