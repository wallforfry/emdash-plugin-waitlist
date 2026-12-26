import type { Subscriber } from "./store.js";

/** The source of a form that names none, and of every subscriber stored before 0.4. */
export const DEFAULT_SOURCE = "default";
const MAX_SOURCE_LENGTH = 64;

/** Reduces a requested source to lowercase letters, digits, `_` and `-`, starting with a letter or a digit. */
export const formSource = (raw: string | undefined): string => {
  const cleaned = (raw ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
    .replace(/^[_-]+/, "")
    .slice(0, MAX_SOURCE_LENGTH);
  return cleaned === "" ? DEFAULT_SOURCE : cleaned;
};

export const sourcesOf = (subscriber: Pick<Subscriber, "sources">): readonly string[] =>
  subscriber.sources ?? [DEFAULT_SOURCE];

export const mergeSources = (first: readonly string[], second: readonly string[]): readonly string[] => [
  ...new Set([...first, ...second]),
];
