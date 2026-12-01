import { readSettings, type RawSettings, type Settings } from "../../src/core/settings.js";

/** Settings as the adapters would read them for a site named Acme. */
export const settingsOf = (raw: RawSettings = {}, turnstileSecretSet = false): Settings =>
  readSettings({ siteName: "Acme", ...raw }, { name: "", host: "acme.test", turnstileSecretSet }).settings;
