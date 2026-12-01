import { getPluginSetting, OptionsRepository } from "emdash";
import { getDb } from "emdash/runtime";
import { PLUGIN_ID } from "../core/links.js";
import { isUnset, readRawSettings, readSettings, type Settings, type SiteFacts } from "../core/settings.js";

export type SettingReader = (key: string) => Promise<unknown>;

export const loadPageSettings = async (read: SettingReader, site: SiteFacts): Promise<Settings> =>
  readSettings((await readRawSettings(read)).raw, site).settings;

export type OptionsReader = Readonly<{
  get: (name: string) => Promise<unknown>;
  getMany: (names: string[]) => Promise<ReadonlyMap<string, unknown>>;
}>;

/** The options row EmDash keeps a plugin setting in (`createSettingsAccess`). */
const TURNSTILE_SECRET_OPTION = `plugin:${PLUGIN_ID}:settings:turnstileSecretKey`;

/**
 * Read as stored, never decrypted: an encrypted value is an envelope object, so a value the plugin cannot decrypt
 * counts as set here too, and the secret itself never reaches the page.
 */
export const turnstileSecretStored = async (options: OptionsReader): Promise<boolean> =>
  !isUnset(await options.get(TURNSTILE_SECRET_OPTION));

/**
 * The pair and the order EmDash uses for `ctx.site.name`: the General settings title, then the title the setup
 * wizard records. `getSiteSetting("title")` reads only the first, which the wizard never writes.
 */
export const siteTitleFrom = async (options: OptionsReader): Promise<string> => {
  const titles = await options.getMany(["site:title", "emdash:site_title"]);
  const title = [titles.get("site:title"), titles.get("emdash:site_title")].find(
    (value): value is string => typeof value === "string" && value !== "",
  );
  return title ?? "";
};

const optionsRepository = async (): Promise<OptionsReader> => new OptionsRepository(await getDb());

const siteTitle = async (): Promise<string> => {
  try {
    return await siteTitleFrom(await optionsRepository());
  } catch {
    return "";
  }
};

/** A read failure counts as set, as an undecryptable value does: the form then shows the widget rather than omit it. */
const turnstileSecretSet = async (): Promise<boolean> => {
  try {
    return await turnstileSecretStored(await optionsRepository());
  } catch {
    return true;
  }
};

/** Read at every render, so a change saved in the admin shows on the next page view. */
export const currentPageSettings = async (url: URL): Promise<Settings> => {
  const [name, secretSet] = await Promise.all([siteTitle(), turnstileSecretSet()]);
  return loadPageSettings((key) => getPluginSetting(PLUGIN_ID, key), { name, host: url.host, turnstileSecretSet: secretSet });
};
