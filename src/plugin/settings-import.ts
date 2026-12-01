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

const SECRET_KEY = "turnstileSecretKey";

type Presence = "set" | "unset" | "unreadable";

/** A key that cannot be read counts as set: writing over a value we cannot see could clobber it. */
const presenceOf = async (settings: Pick<SettingsAccess, "get">, key: string): Promise<Presence> => {
  try {
    return isUnset(await settings.get<unknown>(key)) ? "unset" : "set";
  } catch {
    return "unreadable";
  }
};

/** Only the secret may fail without failing the import: EmDash refuses to encrypt it without EMDASH_ENCRYPTION_KEY. */
const store = async (settings: Pick<SettingsAccess, "set">, key: string, value: unknown): Promise<Step> => {
  try {
    await settings.set(key, value);
    return { written: key };
  } catch (error) {
    if (key !== SECRET_KEY) throw error;
    return skip(key, error instanceof Error ? error.message : "could not be stored");
  }
};

const apply = async (settings: Pick<SettingsAccess, "get" | "set">, proposal: Proposal): Promise<Step> => {
  if (!proposal.ok) return skip(proposal.key, proposal.reason);
  const presence = await presenceOf(settings, proposal.key);
  if (presence === "set") return skip(proposal.key, "already set");
  if (presence === "unreadable") return skip(proposal.key, "cannot be read, left untouched");
  return store(settings, proposal.key, proposal.value);
};

/** Fills the keys that are still unset from 0.1 options, so a second run never overwrites an edit made in the admin. */
export const importSettings = async (
  settings: Pick<SettingsAccess, "get" | "set">,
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
