import type { I18nConfig } from "emdash";
import { validateBlockResponse } from "@emdash-cms/blocks/server";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { sectionKeys, TEXT_SECTIONS, VISITOR_MESSAGE_KEYS } from "../../src/core/texts.js";
import { en } from "../../src/messages/en.js";
import { fr } from "../../src/messages/fr.js";
import { createRoutes } from "../../src/plugin/routes.js";
import { createSecretSource } from "../../src/plugin/secret.js";
import { fakeSite } from "./fake-context.js";

const i18n = vi.hoisted(() => {
  const state: { config: I18nConfig | null } = { config: null };
  return state;
});
vi.mock("emdash", async (original) => ({ ...(await original<typeof import("emdash")>()), getI18nConfig: () => i18n.config }));

let site: ReturnType<typeof fakeSite>;
let routes: ReturnType<typeof createRoutes>;

beforeEach(() => {
  i18n.config = { locales: ["en", "fr", "de"], defaultLocale: "en" };
  site = fakeSite();
  routes = createRoutes({ basePath: "/waitlist" }, createSecretSource());
});

const admin = (input: unknown, uiLocale?: string): Promise<unknown> => {
  const route = routes["admin"];
  if (route === undefined) throw new Error("no admin route");
  return route.handler(site.request(input, undefined, uiLocale));
};

type Block = Readonly<Record<string, unknown>>;
const isBlock = (value: unknown): value is Block => typeof value === "object" && value !== null && !Array.isArray(value);
const listOf = (value: unknown): readonly Block[] => (Array.isArray(value) ? value.filter(isBlock) : []);
const field = (value: unknown, name: string): unknown => (isBlock(value) ? value[name] : undefined);

const tabsOf = (response: unknown): Block | undefined =>
  listOf(field(response, "blocks")).find((block) => block["type"] === "tab");
const textsPanel = (response: unknown): readonly Block[] => listOf(field(listOf(field(tabsOf(response), "panels"))[1], "blocks"));
const accordions = (response: unknown) => textsPanel(response).filter((block) => block["type"] === "accordion");
const accordionOf = (response: unknown, label: string): Block => {
  const found = accordions(response).find((block) => block["label"] === label);
  if (found === undefined) throw new Error(`no accordion ${label}`);
  return found;
};
const formOf = (response: unknown, label: string): Block => {
  const form = listOf(accordionOf(response, label)["blocks"]).find((block) => block["type"] === "form");
  if (form === undefined) throw new Error(`no form in ${label}`);
  return form;
};
const fieldsOf = (response: unknown, label: string) => listOf(formOf(response, label)["fields"]);
const valueOf = (response: unknown, label: string, key: string): unknown =>
  fieldsOf(response, label).find((input) => input["action_id"] === key)?.["initial_value"];
const blockIdOf = (response: unknown, label: string): string => String(formOf(response, label)["block_id"]);
const selectOf = (response: unknown): Block | undefined =>
  textsPanel(response)
    .flatMap((block) => listOf(block["elements"]))
    .find((element) => element["action_id"] === "texts.locale");
const bannersOf = (response: unknown) => textsPanel(response).filter((block) => block["type"] === "banner");
const toastOf = (response: unknown): unknown => field(response, "toast");

const LOAD = { type: "page_load", page: "/" } as const;
const choose = (locale: string) => ({ type: "block_action", action_id: "texts.locale", value: locale, page: "/" });
/** As `FormBlockComponent` posts it, every field present since each has an initial value. */
const submit = (blockId: string, values: Readonly<Record<string, unknown>>) => ({
  type: "form_submit",
  action_id: "texts.save",
  block_id: blockId,
  values,
  page: "/",
});
const restore = (locale: string, section: string) => ({
  type: "block_action",
  action_id: "texts.restore",
  value: { locale, section },
  page: "/",
});

const SECTION = {
  form: en["admin.texts.section.form"],
  email: en["admin.texts.section.email"],
  done: en["admin.texts.section.done"],
} as const;

/** What the admin posts when the owner edits `changes` in a part and saves it. */
const saveIn = async (locale: string, section: keyof typeof SECTION, changes: Readonly<Record<string, string>>) => {
  const page = await admin(choose(locale));
  const values = Object.fromEntries(fieldsOf(page, SECTION[section]).map((input) => [input["action_id"], input["initial_value"]]));
  return admin(submit(blockIdOf(page, SECTION[section]), { ...values, ...changes }));
};

describe("the Texts tab", () => {
  test("is the second tab, and the page passes EmDash's Block Kit validation", async () => {
    const page = await admin(LOAD);
    expect(listOf(field(tabsOf(page), "panels")).map((panel) => panel["label"])).toEqual(["Subscribers", "Texts", "Settings"]);
    expect(validateBlockResponse(page, {}).errors).toEqual([]);
  });

  test("lists the site languages by name in the admin's language, the default one marked", async () => {
    expect(field(selectOf(await admin(LOAD)), "options")).toEqual([
      { value: "en", label: "English (default)" },
      { value: "fr", label: "French" },
      { value: "de", label: "German" },
    ]);
    expect(field(selectOf(await admin(LOAD, "fr")), "options")).toEqual([
      { value: "en", label: "Anglais (par défaut)" },
      { value: "fr", label: "Français" },
      { value: "de", label: "Allemand" },
    ]);
  });

  test("opens on the site's default language", async () => {
    i18n.config = { locales: ["en", "fr"], defaultLocale: "fr" };
    const page = await admin(LOAD);
    expect(field(selectOf(page), "initial_value")).toBe("fr");
    expect(valueOf(page, SECTION.form, "form.submit")).toBe(fr["form.submit"]);
  });

  test("explains the placeholders right under the language select", async () => {
    const [, hint] = textsPanel(await admin(LOAD));
    expect(hint).toEqual({ type: "context", text: en["admin.texts.placeholders"] });
    ["{siteName}", "{days}", "{confirmUrl}", "{unsubscribeUrl}"].forEach((placeholder) =>
      expect(en["admin.texts.placeholders"]).toContain(placeholder),
    );
  });

  test("holds one accordion per part, each with its own form of that part's texts and a restore button", async () => {
    const page = await admin(LOAD);
    expect(accordions(page).map((block) => block["label"])).toEqual(
      TEXT_SECTIONS.map((section) => en[`admin.texts.section.${section}`]),
    );
    TEXT_SECTIONS.forEach((section) =>
      expect(fieldsOf(page, en[`admin.texts.section.${section}`]).map((input) => input["action_id"])).toEqual(sectionKeys(section)),
    );
    expect(accordions(page).flatMap((block) => listOf(block["blocks"]).flatMap((inner) => listOf(inner["elements"])))).toHaveLength(5);
  });

  test("each field shows the text visitors read now, never a greyed placeholder", async () => {
    await site.settings.access.set("messages.en", { "form.submit": "Count me in" });
    const page = await admin(LOAD);
    expect(valueOf(page, SECTION.form, "form.submit")).toBe("Count me in");
    expect(valueOf(page, SECTION.form, "form.success")).toBe(en["form.success"]);
    TEXT_SECTIONS.flatMap((section) => fieldsOf(page, en[`admin.texts.section.${section}`])).forEach((input) =>
      expect(input).not.toHaveProperty("placeholder"),
    );
  });

  test("labels fields in the admin's language, by what they are, without the part's name", async () => {
    const page = await admin(LOAD, "fr");
    const labels = fieldsOf(page, fr["admin.texts.section.form"]).map((input) => input["label"]);
    expect(labels.slice(0, 2)).toEqual(["Libellé du champ e-mail", "Adresse d'exemple du champ e-mail"]);
    VISITOR_MESSAGE_KEYS.flatMap((key) => [en[`admin.texts.label.${key}`], fr[`admin.texts.label.${key}`]]).forEach((label) =>
      expect(label).not.toMatch(/^(Form|Mail|Confirm page|Unsubscribe page|Done page|Formulaire|E-mail|Page [^:]+) ?:/),
    );
  });

  test("makes the consent sentence and the e-mail message multiline", async () => {
    const page = await admin(LOAD);
    const multiline = TEXT_SECTIONS.flatMap((section) => fieldsOf(page, en[`admin.texts.section.${section}`])).filter(
      (input) => input["multiline"] === true,
    );
    expect(multiline.map((input) => input["action_id"])).toEqual(["form.consent", "email.body"]);
  });

  test("switching language shows that language's texts", async () => {
    const page = await admin(choose("fr"));
    expect(field(selectOf(page), "initial_value")).toBe("fr");
    expect(valueOf(page, SECTION.email, "email.body")).toBe(fr["email.body"]);
    expect(bannersOf(page)).toEqual([]);
  });

  test("a language without bundled copy shows the English text to start from, and says so", async () => {
    const page = await admin(choose("de"));
    expect(valueOf(page, SECTION.form, "form.submit")).toBe(en["form.submit"]);
    expect(bannersOf(page)).toEqual([
      {
        type: "banner",
        variant: "alert",
        title: "No original texts in German",
        description: en["admin.texts.untranslated.description"],
      },
    ]);
  });

  test("names the language in lower case inside a French sentence, capitalised only in the select", async () => {
    const page = await admin(choose("de"), "fr");
    expect(bannersOf(page)[0]).toMatchObject({ title: "Aucun texte d'origine en allemand" });
  });

  test("a language the site does not have falls back to the default one", async () =>
    expect(field(selectOf(await admin(choose("es"))), "initial_value")).toBe("en"));

  test("the old Texts page path opens the Subscribers tab, as any undeclared page does", async () =>
    expect(tabsOf(await admin({ type: "page_load", page: "/texts" }))).toMatchObject({ block_id: "tabs.subscribers", default_tab: 0 }));
});

describe("saving a part", () => {
  test("writes only what differs from the bundled text, and answers on the Texts tab with that part open", async () => {
    const saved = await saveIn("fr", "form", { "form.submit": "Prévenez-moi" });
    expect(await site.settings.access.get("messages.fr")).toEqual({ "form.submit": "Prévenez-moi" });
    expect(await site.settings.access.get("messages.en")).toBeNull();
    expect(toastOf(saved)).toEqual({ type: "success", message: en["admin.texts.saved"] });
    expect(tabsOf(saved)).toMatchObject({ block_id: "tabs.texts", default_tab: 1 });
    expect(accordions(saved).map((block) => block["default_open"])).toEqual([true, false, false, false, false]);
    expect(field(selectOf(saved), "initial_value")).toBe("fr");
    expect(valueOf(saved, SECTION.form, "form.submit")).toBe("Prévenez-moi");
    expect(validateBlockResponse(saved, {}).errors).toEqual([]);
  });

  test("renders the saved part's form under a new id, so the admin shows the stored values", async () => {
    const before = await admin(LOAD);
    const saved = await saveIn("en", "form", { "form.submit": "Join" });
    expect(blockIdOf(saved, SECTION.form)).not.toBe(blockIdOf(before, SECTION.form));
    expect(blockIdOf(saved, SECTION.email)).toBe(blockIdOf(before, SECTION.email));
  });

  test("a save that leaves the stored texts as they were still remounts the part, with nothing to restore", async () => {
    const before = await admin(LOAD);
    const saved = await saveIn("en", "form", { "form.submit": "" });
    expect(await site.settings.access.get("messages.en")).toBeNull();
    expect(blockIdOf(saved, SECTION.form)).not.toBe(blockIdOf(before, SECTION.form));
    expect(valueOf(saved, SECTION.form, "form.submit")).toBe(en["form.submit"]);
  });

  test("an emptied field goes back to the original text", async () => {
    await site.settings.access.set("messages.en", { "form.submit": "Join", "email.subject": "Hi" });
    const saved = await saveIn("en", "form", { "form.submit": "" });
    expect(await site.settings.access.get("messages.en")).toEqual({ "email.subject": "Hi" });
    expect(valueOf(saved, SECTION.form, "form.submit")).toBe(en["form.submit"]);
  });

  test("saving the English start text unchanged for German stores nothing", async () => {
    await saveIn("de", "form", {});
    expect(await site.settings.access.get("messages.de")).toBeNull();
  });

  test("a German translation is stored under its language", async () => {
    await saveIn("de", "form", { "form.submit": "Benachrichtigen" });
    expect(await site.settings.access.get("messages.de")).toEqual({ "form.submit": "Benachrichtigen" });
  });

  test("an e-mail message without its links writes nothing and names the field by its label", async () => {
    await site.settings.access.set("messages.en", { "email.subject": "Hi" });
    const before = await admin(LOAD);
    const refused = await saveIn("en", "email", { "email.subject": "Changed", "email.body": "No links" });
    expect(await site.settings.access.get("messages.en")).toEqual({ "email.subject": "Hi" });
    expect(toastOf(refused)).toEqual({
      type: "error",
      message: 'Nothing saved: "Message" must contain {confirmUrl} and {unsubscribeUrl}.',
    });
    expect(blockIdOf(refused, SECTION.email)).toBe(blockIdOf(before, SECTION.email));
    expect(accordions(refused).map((block) => block["default_open"])).toEqual([false, true, false, false, false]);
  });

  test("words a refusal in the admin's language", async () => {
    const page = await admin(LOAD, "fr");
    const refused = await admin(
      submit(blockIdOf(page, fr["admin.texts.section.email"]), { "email.body": "Bonjour {confirmUrl}" }),
      "fr",
    );
    expect(toastOf(refused)).toEqual({
      type: "error",
      message: "Rien n'a été enregistré : « Message » doit contenir {unsubscribeUrl}.",
    });
  });

  test("a text over 5000 characters writes nothing", async () => {
    const refused = await saveIn("en", "done", { "done.back": "x".repeat(5001) });
    expect(await site.settings.access.get("messages.en")).toBeNull();
    expect(toastOf(refused)).toEqual({
      type: "error",
      message: 'Nothing saved: "Link back to the site" must be at most 5000 characters.',
    });
  });

  test("a language the site no longer has writes nothing", async () => {
    const page = await admin(choose("de"));
    i18n.config = { locales: ["en", "fr"], defaultLocale: "en" };
    const refused = await admin(submit(blockIdOf(page, SECTION.form), { "form.submit": "Los" }));
    expect(await site.settings.access.get("messages.de")).toBeNull();
    expect(toastOf(refused)).toEqual({ type: "error", message: en["admin.texts.notOffered"] });
  });

  test("an unrecognised form renders the Texts tab and writes nothing", async () => {
    const page = await admin(submit("other", { "form.submit": "x" }));
    expect(await site.settings.access.get("messages.en")).toBeNull();
    expect(toastOf(page)).toBeUndefined();
    expect(tabsOf(page)).toMatchObject({ block_id: "tabs.texts" });
  });
});

const REFUSED = { type: "error", message: "The stored texts for French could not be read; nothing was saved." };
const discardOf = (response: unknown): Block | undefined =>
  textsPanel(response)
    .flatMap((block) => listOf(block["elements"]))
    .find((element) => element["action_id"] === "texts.discard");
const discard = (locale: string) => ({ type: "block_action", action_id: "texts.discard", value: { locale }, page: "/" });

describe("a language whose stored texts could not be read", () => {
  test("says so, naming the key, and refuses a save and a restore, with nothing to discard", async () => {
    site.settings.fail("messages.fr");
    const page = await admin(choose("fr"));
    expect(bannersOf(page)).toEqual([
      {
        type: "banner",
        variant: "error",
        title: "The stored texts for French could not be read",
        description: expect.stringContaining("The messages.fr setting could not be read"),
      },
    ]);
    expect(discardOf(page)).toBeUndefined();
    expect(toastOf(await admin(submit(blockIdOf(page, SECTION.form), { "form.submit": "Allez" })))).toEqual(REFUSED);
    expect(toastOf(await admin(restore("fr", "form")))).toEqual(REFUSED);
    expect(toastOf(await admin(discard("fr")))).toBeUndefined();
  });

  test("leaves the other languages editable", async () => {
    site.settings.fail("messages.fr");
    await saveIn("de", "form", { "form.submit": "Los" });
    expect(await site.settings.access.get("messages.de")).toEqual({ "form.submit": "Los" });
  });
});

describe("a language whose stored texts are invalid", () => {
  const INVALID = { "form.submit": "Hop", "email.body": "No links" };
  beforeEach(() => site.settings.access.set("messages.fr", INVALID));

  test("says so, naming the key, refuses a save and a restore, and offers to discard them after a confirmation", async () => {
    const page = await admin(choose("fr"));
    expect(bannersOf(page)).toEqual([
      {
        type: "banner",
        variant: "error",
        title: "The stored texts for French are not valid",
        description: expect.stringContaining("the messages.fr setting"),
      },
    ]);
    expect(discardOf(page)).toMatchObject({
      label: "Discard the stored texts of French",
      value: { locale: "fr" },
      confirm: { text: expect.stringContaining("messages.fr") },
    });
    expect(toastOf(await admin(submit(blockIdOf(page, SECTION.form), { "form.submit": "Allez" })))).toEqual(REFUSED);
    expect(toastOf(await admin(restore("fr", "form")))).toEqual(REFUSED);
    expect(await site.settings.access.get("messages.fr")).toEqual(INVALID);
  });

  test("once discarded, the key is gone and the language is editable again", async () => {
    const discarded = await admin(discard("fr"));
    expect(await site.settings.access.get("messages.fr")).toBeNull();
    expect(toastOf(discarded)).toEqual({ type: "success", message: "Stored texts of French discarded." });
    expect(bannersOf(discarded)).toEqual([]);
    expect(valueOf(discarded, SECTION.form, "form.submit")).toBe(fr["form.submit"]);
    await saveIn("fr", "form", { "form.submit": "Allez" });
    expect(await site.settings.access.get("messages.fr")).toEqual({ "form.submit": "Allez" });
  });

  test("a discard of a language that is not invalid deletes nothing", async () => {
    await site.settings.access.set("messages.de", { "form.submit": "Los" });
    await admin(discard("de"));
    expect(await site.settings.access.get("messages.de")).toEqual({ "form.submit": "Los" });
  });
});

describe("restoring a part", () => {
  test("removes that part's texts only, for that language only", async () => {
    await site.settings.access.set("messages.en", { "form.submit": "Join", "email.subject": "Hi" });
    await site.settings.access.set("messages.fr", { "form.submit": "Hop" });
    const restored = await admin(restore("en", "form"));
    expect(await site.settings.access.get("messages.en")).toEqual({ "email.subject": "Hi" });
    expect(await site.settings.access.get("messages.fr")).toEqual({ "form.submit": "Hop" });
    expect(toastOf(restored)).toEqual({ type: "success", message: en["admin.texts.restored"] });
    expect(valueOf(restored, SECTION.form, "form.submit")).toBe(en["form.submit"]);
    expect(tabsOf(restored)).toMatchObject({ block_id: "tabs.texts", default_tab: 1 });
  });

  test("removes the language's key once nothing is left", async () => {
    await site.settings.access.set("messages.de", { "form.submit": "Los" });
    await admin(restore("de", "form"));
    expect(await site.settings.access.get("messages.de")).toBeNull();
  });

  test("asks for confirmation", async () => {
    const button = listOf(accordionOf(await admin(LOAD), SECTION.form)["blocks"])
      .flatMap((block) => listOf(block["elements"]))
      .find((element) => element["action_id"] === "texts.restore");
    expect(button).toMatchObject({
      label: "Restore the original texts",
      value: { locale: "en", section: "form" },
      confirm: { text: en["admin.texts.restoreConfirm"] },
    });
  });
});

describe("the other tabs", () => {
  test("an action on the Subscribers tab answers on it, the Texts tab rendered as it stands", async () => {
    await site.settings.access.set("messages.en", { "form.submit": "Join" });
    const page = await admin({ type: "block_action", action_id: "subscribers.purge", page: "/" });
    expect(tabsOf(page)).toMatchObject({ block_id: "tabs.subscribers", default_tab: 0 });
    expect(valueOf(page, SECTION.form, "form.submit")).toBe("Join");
    expect(accordions(page).every((block) => block["default_open"] === false)).toBe(true);
  });
});
