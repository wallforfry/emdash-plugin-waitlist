import { readSettings, type Settings } from "../core/settings.js";

/** The defaults, until the admin settings are read. */
export const provisionalPageSettings = (url: URL): Settings =>
  readSettings({}, { name: "", host: url.host, turnstileSecretSet: false }).settings;
