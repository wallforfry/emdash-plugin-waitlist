import type { SettingsAccess } from "emdash";
import { planImport, type Proposal } from "../core/settings-import.js";
import { isUnset } from "../core/settings.js";

export type SettingsImportResult = Readonly<{
  written: readonly string[];
  skipped: readonly Readonly<{ key: string; reason: string }>[];
  dropped: readonly string[];
}>;

type Step = Readonly<{ written: string } | { skipped: Readonly<{ key: string; reason: string }> }>;

const skip = (key: string, reason: string): Step => ({ skipped: { key, reason } });

type Slot = Readonly<{ free: true; revision: string | null } | { free: false; reason: string }>;

/** A key that cannot be read counts as set: writing over a value we cannot see could clobber it. */
const slotOf = async (settings: Pick<SettingsAccess, "getVersioned">, key: string): Promise<Slot> => {
  try {
    const current = await settings.getVersioned<unknown>(key);
    if (current === null) return { free: true, revision: null };
    return isUnset(current.value) ? { free: true, revision: current.revision } : { free: false, reason: "already set" };
  } catch {
    return { free: false, reason: "cannot be read, left untouched" };
  }
};

/**
 * Written only if the key still holds what was read, so a value saved in the admin meanwhile is kept. A refused
 * write is reported, never thrown: the others are written concurrently, so the response must still list every key.
 */
const store = async (
  settings: Pick<SettingsAccess, "compareAndSet">,
  key: string,
  value: unknown,
  revision: string | null,
): Promise<Step> => {
  try {
    return (await settings.compareAndSet(key, revision, value)).applied ? { written: key } : skip(key, "already set");
  } catch (error) {
    return skip(key, error instanceof Error ? error.message : "could not be stored");
  }
};

type ImportAccess = Pick<SettingsAccess, "getVersioned" | "compareAndSet">;

const apply = async (settings: ImportAccess, proposal: Proposal): Promise<Step> => {
  if (!proposal.ok) return skip(proposal.key, proposal.reason);
  const slot = await slotOf(settings, proposal.key);
  return slot.free ? store(settings, proposal.key, proposal.value, slot.revision) : skip(proposal.key, slot.reason);
};

/** Fills the keys that are still unset from 0.1 options, so a second run never overwrites an edit made in the admin. */
export const importSettings = async (
  settings: ImportAccess,
  options: Readonly<Record<string, unknown>>,
): Promise<SettingsImportResult> => {
  const { proposals, dropped } = planImport(options);
  const steps = await Promise.all(proposals.map((proposal) => apply(settings, proposal)));
  return {
    written: steps.flatMap((step) => ("written" in step ? [step.written] : [])),
    skipped: steps.flatMap((step) => ("skipped" in step ? [step.skipped] : [])),
    dropped,
  };
};
