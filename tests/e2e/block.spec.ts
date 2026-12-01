import { expect, test, type APIRequestContext } from "@playwright/test";
import { z } from "zod";
import { FORM_BLOCK_TYPE } from "../../src/core/form-block.js";
import { TURNSTILE_ACCEPTED_TOKEN } from "./fixture-env.js";
import { address, copy, EMDASH_REQUEST, mailsTo, openAdminSession, stubTurnstile } from "./helpers.js";

const CONTENT_API = "/_emdash/api/content/pages";
/** Served by `fixtures/site/src/pages/pages/[slug].astro`, which renders the entry with `emdash/ui`'s `PortableText`. */
const pagePath = (slug: string): string => `/pages/${slug}`;

const createdEntry = z.object({ data: z.object({ item: z.object({ id: z.string() }) }) });

type FormBlock = Readonly<{ _type: typeof FORM_BLOCK_TYPE; _key: string; locale: string }>;

/** Creates and publishes a page through the EmDash content API, as the editor does, and returns its path. */
const publishPage = async (request: APIRequestContext, slug: string, content: readonly FormBlock[]): Promise<string> => {
  await openAdminSession(request);
  const created = await request.post(CONTENT_API, {
    data: { slug, data: { title: slug, content } },
    headers: EMDASH_REQUEST,
  });
  expect(created.status(), await created.text()).toBe(201);
  const { id } = createdEntry.parse(await created.json()).data.item;
  const published = await request.post(`${CONTENT_API}/${id}/publish`, { headers: EMDASH_REQUEST });
  expect(published.status(), await published.text()).toBe(200);
  return pagePath(slug);
};

const uniqueSlug = (name: string): string => {
  const { project, workerIndex, repeatEachIndex } = test.info();
  return `${name}-${project.name}-${workerIndex}-${repeatEachIndex}`;
};

test.beforeEach(({ page }) => stubTurnstile(page, TURNSTILE_ACCEPTED_TOKEN));

test("two form blocks on one page: the French one signs up and lands back on its own anchor", async ({
  page,
  request,
}) => {
  const fr = copy("fr");
  const en = copy("en");
  const email = address("block-fr");
  const path = await publishPage(request, uniqueSlug("blocks"), [
    { _type: FORM_BLOCK_TYPE, _key: "k1", locale: "fr" },
    { _type: FORM_BLOCK_TYPE, _key: "k2", locale: "en" },
  ]);

  await page.goto(path);
  const french = page.locator("#waitlist-k1");
  const english = page.locator("#waitlist-k2");
  await expect(french).toHaveAttribute("lang", "fr");
  await expect(english).toHaveAttribute("lang", "en");

  await french.getByLabel(fr("form.emailLabel")).fill(email);
  await french.getByRole("checkbox", { name: fr("form.consent") }).check();
  await french.getByRole("button", { name: fr("form.submit") }).click();

  await expect(page).toHaveURL(new RegExp(`${path}\\?waitlist=ok&wl_form=waitlist-k1#waitlist-k1$`));
  await expect(french.getByRole("status")).toHaveText(fr("form.success"));
  await expect(english.getByRole("status")).toHaveCount(0);
  await expect(english.getByRole("button", { name: en("form.submit") })).toBeVisible();
  expect((await mailsTo(request, email)).map((mail) => mail.subject)).toEqual([fr("email.subject")]);
});

const manifestSchema = z.object({
  data: z.object({
    plugins: z.object({
      waitlist: z.object({
        portableTextBlocks: z.array(z.object({ fields: z.array(z.object({ action_id: z.string(), options: z.array(z.object({ value: z.string() })).optional() })) })),
      }),
    }),
  }),
});

test("the block's language field lists the site's languages, read from its i18n config when EmDash creates the plugin", async ({
  request,
}) => {
  await openAdminSession(request);
  const manifest = manifestSchema.parse(await (await request.get("/_emdash/api/manifest")).json());
  const field = manifest.data.plugins.waitlist.portableTextBlocks[0]?.fields.find((entry) => entry.action_id === "locale");
  expect(field?.options?.map((option) => option.value)).toEqual(["page", "default", "en", "fr", "de"]);
});

test("a block set to the page language renders in the language of the page", async ({ page, request }) => {
  const path = await publishPage(request, uniqueSlug("page-language"), [{ _type: FORM_BLOCK_TYPE, _key: "k1", locale: "page" }]);
  await page.goto(path);
  await expect(page.locator("#waitlist-k1")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("button", { name: copy("en")("form.submit") })).toBeVisible();
});
