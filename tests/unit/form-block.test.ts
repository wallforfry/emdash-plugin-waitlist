import type { I18nConfig } from "emdash";
import { describe, expect, test, vi } from "vitest";
import { formBlockProps } from "../../src/core/form-block.js";
import { createPlugin } from "../../src/plugin/index.js";

const i18n = vi.hoisted(() => {
  const state: { config: I18nConfig | null } = { config: null };
  return state;
});
vi.mock("emdash", async (original) => ({ ...(await original<typeof import("emdash")>()), getI18nConfig: () => i18n.config }));
vi.mock("../../src/astro/WaitlistBlock.astro", () => ({ default: "WaitlistBlock" }));
const { blockComponents } = await import("../../src/astro/blocks.js");

const blocks = createPlugin({}).admin.portableTextBlocks ?? [];

/** What the editor saves for a plugin block: `{ _type, _key }` plus each field value under its `action_id`. */
const savedNode = (values: Readonly<Record<string, string>>) => ({ _type: "waitlistForm", _key: "k3y", ...values });

describe("formBlockProps", () => {
  test("reads each declared field from the node the editor saves", () => {
    const fields = blocks[0]?.fields ?? [];
    const ids = fields.flatMap((field) => ("action_id" in field ? [field.action_id] : []));
    expect(ids).toEqual(["locale", "returnTo"]);
    expect(formBlockProps(savedNode({ locale: "fr", returnTo: "/thanks" }))).toEqual({
      locale: "fr",
      returnTo: "/thanks",
      anchor: "waitlist-k3y",
    });
  });

  test("the site default choice leaves the form's default language", () =>
    expect(formBlockProps(savedNode({ locale: "default" }), "fr")).toEqual({ anchor: "waitlist-k3y" }));

  test("the page language choice takes the language of the page it renders on", () =>
    expect(formBlockProps(savedNode({ locale: "page" }), "de")).toEqual({ locale: "de", anchor: "waitlist-k3y" }));

  test("the page language choice leaves the default on a page with no language", () =>
    expect(formBlockProps(savedNode({ locale: "page" }), undefined)).toEqual({ anchor: "waitlist-k3y" }));

  test("the block can be inserted untouched: its initial values are not all empty", () => {
    const initial = (blocks[0]?.fields ?? []).flatMap((field) =>
      "initial_value" in field && field.initial_value !== undefined && field.initial_value !== "" ? [field.initial_value] : [],
    );
    expect(initial).toEqual(["page"]);
  });

  test("a block saved with no locale renders with the default", () =>
    expect(formBlockProps({ _type: "waitlistForm", _key: "k3y" })).toEqual({ anchor: "waitlist-k3y" }));

  test("empty fields leave the form's defaults", () =>
    expect(formBlockProps(savedNode({ locale: "", returnTo: "  " }))).toEqual({ anchor: "waitlist-k3y" }));

  test("a return path is trimmed", () =>
    expect(formBlockProps(savedNode({ returnTo: " /thanks " }))).toMatchObject({ returnTo: "/thanks" }));

  test("non-string values are ignored", () =>
    expect(formBlockProps({ _type: "waitlistForm", _key: 4, locale: ["fr"], returnTo: null })).toEqual({}));
});

describe("the language field", () => {
  const options = () => {
    const field = createPlugin({}).admin.portableTextBlocks?.[0]?.fields?.[0];
    return field?.type === "select" ? field.options : [];
  };

  test("lists the site languages when EmDash has the i18n config at plugin creation", () => {
    i18n.config = { locales: ["en", "fr", "de"], defaultLocale: "en" };
    expect(options()).toEqual([
      { value: "page", label: "Page language" },
      { value: "default", label: "Site default" },
      { value: "en", label: "English (en)" },
      { value: "fr", label: "French (fr)" },
      { value: "de", label: "German (de)" },
    ]);
    i18n.config = null;
  });

  test("leaves out a tag ICU refuses rather than throw while EmDash creates the plugin", () => {
    i18n.config = { locales: ["en-12", "de"], defaultLocale: "de" };
    expect(options().map((option) => option.value)).toEqual(["page", "default", "de"]);
    i18n.config = null;
  });

  test("offers only the two relative choices without i18n", () =>
    expect(options().map((option) => option.value)).toEqual(["page", "default"]));
});

describe("blockComponents", () => {
  test("renders the waiting list form block", () => expect(blockComponents.waitlistForm).toBe("WaitlistBlock"));

  test("covers exactly the block types the plugin declares", () =>
    expect(Object.keys(blockComponents)).toEqual(blocks.map((block) => block.type)));
});
