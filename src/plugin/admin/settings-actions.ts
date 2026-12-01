import type { SettingsAccess } from "emdash";
import { saveSettings, type SettingsChange } from "../../core/settings-form.js";
import type { Messages } from "../../messages/index.js";
import type { LoadedSettings } from "../settings.js";
import type { SettingsInteraction } from "./interactions.js";
import type { Toast } from "./page.js";
import { settingsRefusalMessage } from "./settings-tab.js";

export type SettingsDeps = Readonly<{
  access: Pick<SettingsAccess, "set" | "delete">;
  loaded: LoadedSettings;
  messages: Messages;
}>;

/** EmDash throws this, by name, when it cannot encrypt a secret setting, `EMDASH_ENCRYPTION_KEY` being unset. */
const isEncryptionError = (error: unknown): boolean => error instanceof Error && error.name === "PluginSettingEncryptionError";

/**
 * The secret goes first: EmDash encrypts it through the settings schema, and when it cannot, nothing else is
 * written either, so a refused save changes nothing.
 */
const apply = async (access: SettingsDeps["access"], { set, remove }: SettingsChange): Promise<void> => {
  const { turnstileSecretKey, ...plain } = set;
  if (turnstileSecretKey !== undefined) await access.set("turnstileSecretKey", turnstileSecretKey);
  await Promise.all([
    ...Object.entries(plain).map(([key, value]) => access.set(key, value)),
    ...remove.map((key) => access.delete(key)),
  ]);
};

export type SettingsOutcome = Readonly<{ written: boolean; toast?: Toast }>;

const save = async (deps: SettingsDeps, values: Readonly<Record<string, unknown>>): Promise<SettingsOutcome> => {
  const { messages } = deps;
  const checked = saveSettings(values, { siteName: deps.loaded.defaultSiteName });
  if (!checked.ok) return { written: false, toast: { type: "error", message: settingsRefusalMessage(messages, checked) } };
  try {
    await apply(deps.access, checked.change);
  } catch (error) {
    if (!isEncryptionError(error)) throw error;
    return { written: false, toast: { type: "error", message: messages["admin.settings.encryptionMissing"] } };
  }
  return { written: true, toast: { type: "success", message: messages["admin.settings.saved"] } };
};

/** Writes what the interaction asks; the caller reloads the settings when anything was written. */
export const performSettings = async (deps: SettingsDeps, interaction: SettingsInteraction): Promise<SettingsOutcome> => {
  switch (interaction.type) {
    case "save":
      return save(deps, interaction.values);
    case "removeSecret":
      await deps.access.delete("turnstileSecretKey");
      return { written: true, toast: { type: "success", message: deps.messages["admin.settings.secretRemoved"] } };
    default:
      return { written: false };
  }
};
