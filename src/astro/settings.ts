import { getPluginSetting, OptionsRepository } from "emdash";
import { getDb } from "emdash/runtime";
import { PLUGIN_ID } from "../core/links.js";
import { isUnset, readRawSettings, readSettings, type Settings } from "../core/settings.js";

export type SettingReader = (key: string) => Promise<unknown>;

/** Only whether the secret is set leaves this function: a decryption failure counts as set, as the plugin sees it. */
const turnstileSecretSet = async (read: SettingReader): Promise<boolean> => {
  try {
    return !isUnset(await read("turnstileSecretKey"));
  } catch {
    return true;
  }
};

export const loadPageSettings = async (
  read: SettingReader,
  site: Readonly<{ name: string; host: string }>,
): Promise<Settings> => {
  const [{ raw }, secretSet] = await Promise.all([readRawSettings(read), turnstileSecretSet(read)]);
  return readSettings(raw, { ...site, turnstileSecretSet: secretSet }).settings;
};

export type OptionsReader = Readonly<{ getMany: (names: string[]) => Promise<ReadonlyMap<string, unknown>> }>;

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

const siteTitle = async (): Promise<string> => {
  try {
    return await siteTitleFrom(new OptionsRepository(await getDb()));
  } catch {
    return "";
  }
};

/** Read at every render, so a change saved in the admin shows on the next page view. */
export const currentPageSettings = async (url: URL): Promise<Settings> =>
  loadPageSettings((key) => getPluginSetting(PLUGIN_ID, key), { name: await siteTitle(), host: url.host });
