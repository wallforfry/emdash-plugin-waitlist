import type { I18nConfig } from "emdash";
import { validateBlockResponse } from "@emdash-cms/blocks/server";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { MAX_TEXT_LENGTH, VISITOR_MESSAGE_KEYS } from "../../src/core/texts.js";
import { en } from "../../src/messages/en.js";
import { fr } from "../../src/messages/fr.js";
import { resolveMessages } from "../../src/messages/index.js";
import { createRoutes } from "../../src/plugin/routes.js";
import { createSecretSource } from "../../src/plugin/secret.js";
import { refusalMessage } from "../../src/plugin/texts-page.js";
import { fakeSite } from "./fake-context.js";

const i18n = vi.hoisted(() => {
  const state: { config: I18nConfig | null } = { config: null };
  return state;
});
vi.mock("emdash", async (original) => ({ ...(await original<typeof import("emdash")>()), getI18nConfig: () => i18n.config }));

let site: ReturnType<typeof fakeSite>;
let routes: ReturnType<typeof createRoutes>;

beforeEach(() => {
  i18n.config = null;
  site = fakeSite();
  routes = createRoutes({ basePath: "/waitlist" }, createSecretSource());
});

const admin = (input: unknown): Promise<unknown> => {
  const route = routes["admin"];
  if (route === undefined) throw new Error("no admin route");
  return route.handler(site.request(input));
};

const property = (value: unknown, name: string): unknown =>
  typeof value === "object" && value !== null && name in value ? Reflect.get(value, name) : undefined;

const blocksOf = (response: unknown): readonly unknown[] => {
  const blocks = property(response, "blocks");
  return Array.isArray(blocks) ? blocks : [];
};

const formOf = (response: unknown): unknown => blocksOf(response).find((block) => property(block, "type") === "form");

const fieldsOf = (response: unknown): readonly unknown[] => {
  const fields = property(formOf(response), "fields");
  return Array.isArray(fields) ? fields : [];
};

const fieldOf = (response: unknown, key: string): unknown =>
  fieldsOf(response).find((field) => property(field, "action_id") === key);

const formBlockId = (response: unknown): string => {
  const id = property(formOf(response), "block_id");
  if (typeof id !== "string") throw new Error("the form has no block_id");
  return id;
};

const LOAD = { type: "page_load", page: "/texts" } as const;

/**
 * As the admin posts it: `FormBlockComponent` in @emdash-cms/blocks 1.6.0 (dist/index.js:832) sends
 * `{ type, action_id, block_id, values }`, values keyed by field `action_id`, and `SandboxedPluginPage` in
 * @emdash-cms/admin 1.6.0 (dist/App-6p4snG9E.js:73271) adds the page path before posting.
 */
const formSubmit = (blockId: string, values: Readonly<Record<string, unknown>>) => ({
  type: "form_submit",
  action_id: "texts.save",
  block_id: blockId,
  values,
  page: "/texts",
});

/** `SelectElementComponent` (dist/index.js:350) outside a form sends a block action with the chosen value. */
const chooseLocale = (value: string) => ({ type: "block_action", action_id: "texts.locale", value, page: "/texts" });

/** `ButtonElementComponent` (dist/index.js:87) sends the button's `value`. */
const reset = (value: string) => ({ type: "block_action", action_id: "texts.reset", value, page: "/texts" });

const VALID_BODY = "Hello, confirm at {confirmUrl}, leave at {unsubscribeUrl}.";

describe("the Texts page", () => {
  test("renders one field per visitor text, the bundled text as placeholder", async () => {
    const page = await admin(LOAD);
    expect(fieldsOf(page).map((field) => property(field, "action_id"))).toEqual(VISITOR_MESSAGE_KEYS);
    expect(fieldsOf(page).map((field) => property(field, "placeholder"))).toEqual(VISITOR_MESSAGE_KEYS.map((key) => en[key]));
    expect(fieldsOf(page).some((field) => property(field, "initial_value") !== undefined)).toBe(false);
    expect(validateBlockResponse(page, {}).errors).toEqual([]);
  });

  test("labels each field in the admin's language, never by its key", async () => {
    const labels = fieldsOf(await admin(LOAD)).map((field) => property(field, "label"));
    expect(labels).toEqual(VISITOR_MESSAGE_KEYS.map((key) => en[`admin.texts.label.${key}`]));
    expect(labels.filter((label) => VISITOR_MESSAGE_KEYS.some((key) => key === label))).toEqual([]);
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels.slice(0, 1)).toEqual(["Form: email label"]);
  });

  test("loads for the page path with a trailing slash", async () => {
    expect(fieldsOf(await admin({ type: "page_load", page: "/texts/" }))).toHaveLength(VISITOR_MESSAGE_KEYS.length);
  });

  test("offers no admin text", async () => {
    const keys = fieldsOf(await admin(LOAD)).map((field) => String(property(field, "action_id")));
    expect(keys.filter((key) => key.startsWith("admin."))).toEqual([]);
  });

  test("makes only the mail body multiline", async () => {
    const multiline = fieldsOf(await admin(LOAD)).filter((field) => property(field, "multiline") === true);
    expect(multiline.map((field) => property(field, "action_id"))).toEqual(["email.body"]);
  });

  test("names the save and reset actions", async () => {
    const page = await admin(LOAD);
    expect(property(property(formOf(page), "submit"), "action_id")).toBe("texts.save");
    expect(JSON.stringify(blocksOf(page))).toContain('"action_id":"texts.reset"');
  });

  test("lists the offered languages and opens on the default one", async () => {
    i18n.config = { locales: ["fr", "en"], defaultLocale: "fr" };
    const page = await admin(LOAD);
    const select = blocksOf(page)
      .flatMap((block) => {
        const elements = property(block, "elements");
        return Array.isArray(elements) ? elements : [];
      })
      .find((element) => property(element, "action_id") === "texts.locale");
    expect(property(select, "type")).toBe("select");
    expect(property(select, "initial_value")).toBe("fr");
    expect(property(select, "options")).toEqual([
      { value: "fr", label: "fr" },
      { value: "en", label: "en" },
    ]);
    expect(property(fieldOf(page, "form.submit"), "placeholder")).toBe(fr["form.submit"]);
  });

  test("switches to the chosen language", async () => {
    i18n.config = { locales: ["en", "fr"], defaultLocale: "en" };
    const page = await admin(chooseLocale("fr"));
    expect(fieldsOf(page).map((field) => property(field, "placeholder"))).toEqual(VISITOR_MESSAGE_KEYS.map((key) => fr[key]));
  });

  test("ignores a language the site does not offer", async () => {
    const page = await admin(chooseLocale("fr"));
    expect(property(fieldOf(page, "form.submit"), "placeholder")).toBe(en["form.submit"]);
  });

  test("shows a stored text as the initial value", async () => {
    await site.settings.access.set("messages.en", { "form.submit": "Count me in" });
    expect(property(fieldOf(await admin(LOAD), "form.submit"), "initial_value")).toBe("Count me in");
  });
});

describe("saving texts", () => {
  test("stores the language's texts, empty ones meaning the bundled text", async () => {
    const page = await admin(LOAD);
    const saved = await admin(formSubmit(formBlockId(page), { "form.submit": "Count me in", "form.success": "", "email.body": VALID_BODY }));
    expect(await site.settings.access.get("messages.en")).toEqual({ "form.submit": "Count me in", "email.body": VALID_BODY });
    expect(property(property(saved, "toast"), "type")).toBe("success");
    expect(property(fieldOf(saved, "form.submit"), "initial_value")).toBe("Count me in");
    expect(validateBlockResponse(saved, {}).errors).toEqual([]);
  });

  test("saves the language the form was rendered for", async () => {
    i18n.config = { locales: ["en", "fr"], defaultLocale: "en" };
    const page = await admin(chooseLocale("fr"));
    await admin(formSubmit(formBlockId(page), { "form.submit": "Prévenez-moi" }));
    expect(await site.settings.access.get("messages.fr")).toEqual({ "form.submit": "Prévenez-moi" });
    expect(await site.settings.access.get("messages.en")).toBeNull();
  });

  test("writes nothing and names the field when the mail body loses a link", async () => {
    await site.settings.access.set("messages.en", { "form.submit": "Count me in" });
    const page = await admin(LOAD);
    const refused = await admin(formSubmit(formBlockId(page), { "form.submit": "Changed", "email.body": "No links" }));
    expect(await site.settings.access.get("messages.en")).toEqual({ "form.submit": "Count me in" });
    expect(property(refused, "toast")).toMatchObject({ type: "error" });
    expect(property(property(refused, "toast"), "message")).toBe(
      'Nothing saved: "Mail: body" must contain {confirmUrl} and {unsubscribeUrl}.',
    );
    expect(formBlockId(refused)).toBe(formBlockId(page));
  });

  test("words a refusal in the site's default language", async () => {
    i18n.config = { locales: ["fr", "en"], defaultLocale: "fr" };
    const page = await admin(LOAD);
    const refused = await admin(formSubmit(formBlockId(page), { "email.body": "Bonjour {confirmUrl}" }));
    expect(property(property(refused, "toast"), "message")).toBe(
      "Rien n'a été enregistré : « E-mail : corps » doit contenir {unsubscribeUrl}.",
    );
    expect(await site.settings.access.get("messages.fr")).toBeNull();
  });

  test("refuses a value that is not text", async () => {
    const page = await admin(LOAD);
    const refused = await admin({ ...formSubmit(formBlockId(page), {}), values: { "email.body": 3 } });
    expect(property(property(refused, "toast"), "message")).toBe('Nothing saved: "Mail: body" must be text.');
  });

  test("writes nothing and names the field when a text is too long", async () => {
    const page = await admin(LOAD);
    const refused = await admin(formSubmit(formBlockId(page), { "done.back": "x".repeat(MAX_TEXT_LENGTH + 1) }));
    expect(await site.settings.access.get("messages.en")).toBeNull();
    expect(property(property(refused, "toast"), "message")).toBe('Nothing saved: "Done page: back link" must be at most 5000 characters.');
  });

  test("writes nothing for a language the site stopped offering", async () => {
    i18n.config = { locales: ["en", "fr"], defaultLocale: "en" };
    const page = await admin(chooseLocale("fr"));
    i18n.config = { locales: ["en"], defaultLocale: "en" };
    const refused = await admin(formSubmit(formBlockId(page), { "form.submit": "Prévenez-moi" }));
    expect(await site.settings.access.get("messages.fr")).toBeNull();
    expect(property(refused, "toast")).toMatchObject({ type: "error" });
  });

  test("renders the default language for an unrecognised form", async () => {
    const page = await admin(formSubmit("other", { "form.submit": "x" }));
    expect(await site.settings.access.get("messages.en")).toBeNull();
    expect(property(page, "toast")).toBeUndefined();
    expect(fieldsOf(page)).toHaveLength(VISITOR_MESSAGE_KEYS.length);
  });
});

describe("resetting a language", () => {
  test("clears the stored texts and renders a fresh form", async () => {
    await site.settings.access.set("messages.en", { "form.submit": "Count me in" });
    const before = await admin(LOAD);
    const after = await admin(reset("en"));
    expect(await site.settings.access.get("messages.en")).toBeNull();
    expect(property(property(after, "toast"), "type")).toBe("success");
    expect(property(fieldOf(after, "form.submit"), "initial_value")).toBeUndefined();
    expect(formBlockId(after)).not.toBe(formBlockId(before));
  });

  test("leaves the other language alone", async () => {
    i18n.config = { locales: ["en", "fr"], defaultLocale: "en" };
    await site.settings.access.set("messages.fr", { "form.submit": "Prévenez-moi" });
    await admin(reset("en"));
    expect(await site.settings.access.get("messages.fr")).toEqual({ "form.submit": "Prévenez-moi" });
  });
});

describe("the admin route", () => {
  test("still renders the list for the main page", async () => {
    const page = await admin({ type: "page_load", page: "/" });
    expect(blocksOf(page).some((block) => property(block, "type") === "stats")).toBe(true);
    expect(formOf(page)).toBeUndefined();
  });
});

describe("refusalMessage", () => {
  const messages = resolveMessages("en", {});
  test("names a key the form does not show as it came", () =>
    expect(refusalMessage(messages, "en", { field: "nope", reason: "unknown-key" })).toBe(
      'Nothing saved: "nope" is not an editable text.',
    ));
  test("says the form could not be read when the values are not an object", () =>
    expect(refusalMessage(messages, "en", { field: "texts", reason: "not-an-object" })).toBe(
      "Nothing saved: the form could not be read.",
    ));
});
