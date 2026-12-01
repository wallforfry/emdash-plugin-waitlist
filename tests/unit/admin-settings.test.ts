import { validateBlockResponse } from "@emdash-cms/blocks/server";
import type { RouteContext } from "emdash";
import { beforeEach, describe, expect, test } from "vitest";
import { en } from "../../src/messages/en.js";
import { fr } from "../../src/messages/fr.js";
import { createRoutes } from "../../src/plugin/routes.js";
import { createSecretSource } from "../../src/plugin/secret.js";
import { fakeSite } from "./fake-context.js";

let site: ReturnType<typeof fakeSite>;
let routes: ReturnType<typeof createRoutes>;

beforeEach(() => {
  site = fakeSite();
  routes = createRoutes({ basePath: "/waitlist" }, createSecretSource());
});

const handle = (ctx: RouteContext): Promise<unknown> => {
  const route = routes["admin"];
  if (route === undefined) throw new Error("no admin route");
  return route.handler(ctx);
};

const admin = (input: unknown, uiLocale?: string): Promise<unknown> => handle(site.request(input, undefined, uiLocale));

type Block = Readonly<Record<string, unknown>>;
const isBlock = (value: unknown): value is Block => typeof value === "object" && value !== null && !Array.isArray(value);
const listOf = (value: unknown): readonly Block[] => (Array.isArray(value) ? value.filter(isBlock) : []);
const field = (value: unknown, name: string): unknown => (isBlock(value) ? value[name] : undefined);

const tabsOf = (response: unknown): Block | undefined =>
  listOf(field(response, "blocks")).find((block) => block["type"] === "tab");
const settingsPanel = (response: unknown): readonly Block[] => listOf(field(listOf(field(tabsOf(response), "panels"))[2], "blocks"));
const formOf = (response: unknown): Block => {
  const form = settingsPanel(response).find((block) => block["type"] === "form");
  if (form === undefined) throw new Error("no settings form");
  return form;
};
const inputOf = (response: unknown, key: string): Block | undefined =>
  listOf(formOf(response)["fields"]).find((input) => input["action_id"] === key);
const bannersOf = (response: unknown) => settingsPanel(response).filter((block) => block["type"] === "banner");
const removeButtonOf = (response: unknown): Block | undefined =>
  settingsPanel(response)
    .flatMap((block) => listOf(block["elements"]))
    .find((element) => element["action_id"] === "settings.removeSecret");
const toastOf = (response: unknown): unknown => field(response, "toast");

const LOAD = { type: "page_load", page: "/" } as const;
const SAVED = { type: "success", message: en["admin.settings.saved"] } as const;

/** As `FormBlockComponent` posts it: every field with an initial value, plus what the owner typed. */
const save = async (changes: Readonly<Record<string, unknown>>, uiLocale?: string) => {
  const page = await admin(LOAD, uiLocale);
  const initial = Object.fromEntries(
    listOf(formOf(page)["fields"]).flatMap((input) => (input["initial_value"] === undefined ? [] : [[input["action_id"], input["initial_value"]]])),
  );
  return admin({ type: "form_submit", action_id: "settings.save", block_id: formOf(page)["block_id"], values: { ...initial, ...changes }, page: "/" }, uiLocale);
};

const stored = (key: string) => site.settings.access.get(key);

describe("the Settings tab", () => {
  test("is the third tab, worded in the admin's language", async () => {
    const page = await admin(LOAD, "fr");
    expect(listOf(field(tabsOf(page), "panels")).map((panel) => panel["label"])).toEqual(["Inscrits", "Textes", "Réglages"]);
    expect(listOf(formOf(page)["fields"]).map((input) => input["label"])).toEqual([
      fr["admin.settings.siteName"],
      fr["admin.settings.replyTo"],
      fr["admin.settings.pendingTtlDays"],
      fr["admin.settings.purgeSchedule"],
      fr["admin.settings.turnstileSiteKey"],
      fr["admin.settings.turnstileSecretKey"],
    ]);
    expect(validateBlockResponse(page, {}).errors).toEqual([]);
  });

  test("shows the stored values, the defaults it would use, and the site title as the empty name's placeholder", async () => {
    const page = await admin(LOAD);
    expect(inputOf(page, "siteName")).toEqual({ type: "text_input", action_id: "siteName", label: "Site name", placeholder: "Acme" });
    expect(inputOf(page, "pendingTtlDays")).toMatchObject({ type: "number_input", initial_value: 7, min: 1, max: 90 });
    expect(inputOf(page, "purgeSchedule")).toMatchObject({ initial_value: "17 3 * * *" });
    expect(inputOf(page, "turnstileSecretKey")).toMatchObject({ type: "secret_input", has_value: false });
    expect(removeButtonOf(page)).toBeUndefined();

    await site.settings.access.set("siteName", "Zephyr");
    await site.settings.access.set("pendingTtlDays", 14);
    const filled = await admin(LOAD);
    expect(inputOf(filled, "siteName")).toMatchObject({ initial_value: "Zephyr" });
    expect(inputOf(filled, "pendingTtlDays")).toMatchObject({ initial_value: 14 });
  });

  test("saves through the plugin settings, and answers on the Settings tab with the form rendered afresh", async () => {
    const before = await admin(LOAD);
    const saved = await save({ siteName: "Zephyr", replyTo: "hi@zephyr.test", pendingTtlDays: 30, turnstileSiteKey: "site-key" });
    expect([await stored("siteName"), await stored("replyTo"), await stored("pendingTtlDays"), await stored("turnstileSiteKey")]).toEqual([
      "Zephyr",
      "hi@zephyr.test",
      30,
      "site-key",
    ]);
    expect(toastOf(saved)).toEqual(SAVED);
    expect(tabsOf(saved)).toMatchObject({ block_id: "tabs.settings", default_tab: 2 });
    expect(formOf(saved)["block_id"]).not.toBe(formOf(before)["block_id"]);
    expect(inputOf(saved, "siteName")).toMatchObject({ initial_value: "Zephyr" });
    expect(validateBlockResponse(saved, {}).errors).toEqual([]);
  });

  test("every successful save remounts the form, even when nothing stored changed, so a typed secret is cleared", async () => {
    await site.settings.access.set("turnstileSecretKey", "same");
    const first = await save({ turnstileSecretKey: "same" });
    const second = await save({ turnstileSecretKey: "same" });
    expect(formOf(second)["block_id"]).not.toBe(formOf(first)["block_id"]);
  });

  test("an emptied or default value removes its key", async () => {
    await site.settings.access.set("siteName", "Zephyr");
    await site.settings.access.set("pendingTtlDays", 14);
    await save({ siteName: "", pendingTtlDays: 7 });
    expect([await stored("siteName"), await stored("pendingTtlDays")]).toEqual([null, null]);
  });

  test.each([
    ["replyTo", "nope", 'Nothing saved: "Reply-to address" must be a valid email address.'],
    ["pendingTtlDays", 0, 'Nothing saved: "Days before an unconfirmed sign-up is deleted (1 to 90)" must be a whole number from 1 to 90.'],
    ["purgeSchedule", "* * *", 'Nothing saved: "Purge schedule (cron)" must be a cron expression of 5 fields, such as 17 3 * * *.'],
  ])("refuses an invalid %s, names the field and writes nothing", async (key, value, message) => {
    const refused = await save({ siteName: "Zephyr", [key]: value });
    expect(await stored("siteName")).toBeNull();
    expect(toastOf(refused)).toEqual({ type: "error", message });
    expect(tabsOf(refused)).toMatchObject({ block_id: "tabs.settings" });
  });

  test("words a refusal in the admin's language", async () =>
    expect(toastOf(await save({ replyTo: "nope" }, "fr"))).toEqual({
      type: "error",
      message: "Rien n'a été enregistré : « Adresse de réponse » doit être une adresse e-mail valide.",
    }));

  test("a new purge delay shows on the Subscribers tab's purge confirmation as well", async () => {
    const saved = await save({ pendingTtlDays: 12 });
    expect(JSON.stringify(listOf(field(tabsOf(saved), "panels"))[0])).toContain("after 12 days");
  });
});

describe("the Turnstile secret key", () => {
  test("is write-only: saving with its field empty keeps the stored one", async () => {
    await site.settings.access.set("turnstileSecretKey", "kept");
    const page = await admin(LOAD);
    expect(inputOf(page, "turnstileSecretKey")).toMatchObject({ has_value: true });
    expect(JSON.stringify(page)).not.toContain("kept");
    await save({ turnstileSecretKey: "" });
    expect(await stored("turnstileSecretKey")).toBe("kept");
  });

  test("a typed secret is stored, and the site-key-only banner goes away in the same response", async () => {
    await site.settings.access.set("turnstileSiteKey", "site-key");
    expect(bannersOf(await admin(LOAD))).toEqual([{ type: "banner", variant: "alert", description: en["admin.turnstileWithoutSecret"] }]);
    const saved = await save({ turnstileSecretKey: "new-secret" });
    expect(await stored("turnstileSecretKey")).toBe("new-secret");
    expect(bannersOf(saved)).toEqual([]);
    expect(inputOf(saved, "turnstileSecretKey")).toMatchObject({ has_value: true });
  });

  test("the remove button clears it, after a confirmation", async () => {
    await site.settings.access.set("turnstileSecretKey", "old");
    const button = removeButtonOf(await admin(LOAD));
    expect(button).toMatchObject({ label: en["admin.settings.removeSecret"], style: "danger", confirm: { text: en["admin.settings.removeSecretConfirm"] } });
    const removed = await admin({ type: "block_action", action_id: "settings.removeSecret", page: "/" });
    expect(await stored("turnstileSecretKey")).toBeNull();
    expect(toastOf(removed)).toEqual({ type: "success", message: en["admin.settings.secretRemoved"] });
    expect(removeButtonOf(removed)).toBeUndefined();
  });

  test("an undecryptable secret shows the error banner here too", async () => {
    await site.settings.access.set("turnstileSiteKey", "site-key");
    await site.settings.access.set("turnstileSecretKey", "x");
    site.settings.fail("turnstileSecretKey");
    expect(bannersOf(await admin(LOAD))).toEqual([
      { type: "banner", variant: "error", title: en["admin.signupsRefused"], description: en["admin.turnstileSecretUnreadable"] },
    ]);
  });

  test("without an encryption key, the save is refused whole and says why", async () => {
    const page = await admin(LOAD);
    const ctx = site.request(
      { type: "form_submit", action_id: "settings.save", block_id: formOf(page)["block_id"], values: { siteName: "Zephyr", turnstileSecretKey: "s" }, page: "/" },
    );
    const refusing = Object.assign(new Error("Plugin secret settings require EMDASH_ENCRYPTION_KEY"), { name: "PluginSettingEncryptionError" });
    const response = await handle({
      ...ctx,
      settings: {
        ...ctx.settings,
        set: async (key, value) => (key === "turnstileSecretKey" ? Promise.reject(refusing) : ctx.settings.set(key, value)),
      },
    });
    expect(await stored("siteName")).toBeNull();
    expect(await stored("turnstileSecretKey")).toBeNull();
    expect(toastOf(response)).toEqual({ type: "error", message: en["admin.settings.encryptionMissing"] });
  });
});
