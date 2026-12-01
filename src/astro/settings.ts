import { getI18nConfig, getPluginSetting, OptionsRepository } from "emdash";
import { getDb } from "emdash/runtime";
import { PLUGIN_ID } from "../core/links.js";
import { siteLanguages } from "../core/locales.js";
import { isUnset, readRawSettings, readSettings, type Settings, type SiteFacts } from "../core/settings.js";

export type SettingReader = (key: string) => Promise<unknown>;

export const loadPageSettings = async (read: SettingReader, site: SiteFacts): Promise<Settings> =>
  readSettings((await readRawSettings(read, site.languages.locales)).raw, site).settings;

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

const text = (value: unknown): string | undefined => (typeof value === "string" && value !== "" ? value : undefined);

export type SiteOptions = Readonly<{ title: string; locale: string | undefined }>;

/**
 * What EmDash reads for `ctx.site`: the title from the General settings, then the one the setup wizard records,
 * and the site locale. `getSiteSetting("title")` reads only the first title, which the wizard never writes.
 */
export const siteOptionsFrom = async (options: OptionsReader): Promise<SiteOptions> => {
  const values = await options.getMany(["site:title", "emdash:site_title", "emdash:locale"]);
  return {
    title: text(values.get("site:title")) ?? text(values.get("emdash:site_title")) ?? "",
    locale: text(values.get("emdash:locale")),
  };
};

const optionsRepository = async (): Promise<OptionsReader> => new OptionsRepository(await getDb());

const siteOptions = async (): Promise<SiteOptions> => {
  try {
    return await siteOptionsFrom(await optionsRepository());
  } catch {
    return { title: "", locale: undefined };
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
  const [site, secretSet] = await Promise.all([siteOptions(), turnstileSecretSet()]);
  return loadPageSettings((key) => getPluginSetting(PLUGIN_ID, key), {
    name: site.title,
    host: url.host,
    turnstileSecretSet: secretSet,
    languages: siteLanguages({ i18n: getI18nConfig(), siteLocale: site.locale }),
  });
};
