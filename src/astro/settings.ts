import { getPluginSetting, getSiteSetting } from "emdash";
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

const siteTitle = async (): Promise<string> => {
  try {
    return (await getSiteSetting("title")) ?? "";
  } catch {
    return "";
  }
};

/** Read at every render, so a change saved in the admin shows on the next page view. */
export const currentPageSettings = async (url: URL): Promise<Settings> =>
  loadPageSettings((key) => getPluginSetting(PLUGIN_ID, key), { name: await siteTitle(), host: url.host });
