import { validateBlockResponse } from "@emdash-cms/blocks/server";
import { beforeEach, describe, expect, test } from "vitest";
import { subscribe } from "../../src/core/subscribers.js";
import { subscriberId, verifyExport } from "../../src/core/tokens.js";
import { formatMessage, resolveMessages } from "../../src/messages/index.js";
import { handleAdmin, type AdminDeps } from "../../src/plugin/admin/handler.js";
import { readInteraction } from "../../src/plugin/admin/interactions.js";
import type { Settings } from "../../src/core/settings.js";
import { policyOf } from "../../src/plugin/policy.js";
import type { LoadedSettings, TurnstileSecret } from "../../src/plugin/settings.js";
import { memoryStore } from "./memory-store.js";
import { settingsOf } from "./settings-fixture.js";

class InvalidCursorError extends Error {
  constructor(cursor: string) {
    super(`Invalid pagination cursor: ${cursor}`);
    this.name = "InvalidCursorError";
  }
}

const SECRET = "s".repeat(32);
const T0 = new Date("2026-11-30T10:00:00.000Z");
const MINUTE = 60_000;
const DAY = 86_400_000;
const ENDPOINT = "https://example.test/_emdash/api/plugins/waitlist/export-download";
const SETTINGS = settingsOf();
const POLICY = policyOf(SETTINGS, SECRET);
const MESSAGES = resolveMessages("en", {});

let store: ReturnType<typeof memoryStore>;
beforeEach(() => {
  store = memoryStore();
});

const loadedOf = (settings: Settings, turnstileSecret: TurnstileSecret = { kind: "unset" }): LoadedSettings => ({
  settings,
  stored: {},
  turnstileSecret,
  defaultSiteName: "Acme",
  unreadableTexts: [],
  invalidTexts: [],
});

const deps = (now = T0): AdminDeps => ({
  loaded: loadedOf(SETTINGS),
  reload: async () => loadedOf(SETTINGS),
  secret: { ok: true, secret: SECRET },
  store,
  access: { set: async () => undefined, delete: async () => false },
  adminLocale: "en",
  messages: MESSAGES,
  now,
  downloadEndpoint: ENDPOINT,
});

const seed = async (confirmed: number, pending: number) => {
  const rows = [
    ...Array.from({ length: confirmed }, (_, i) => ({
      id: subscriberId(SECRET, `c${String(i).padStart(3, "0")}@x.test`),
      email: `c${String(i).padStart(3, "0")}@x.test`,
      status: "confirmed" as const,
      createdAt: new Date(T0.getTime() + i * MINUTE).toISOString(),
      confirmedAt: new Date(T0.getTime() + i * MINUTE).toISOString(),
    })),
    ...Array.from({ length: pending }, (_, i) => ({
      id: subscriberId(SECRET, `p${i}@x.test`),
      email: `p${i}@x.test`,
      status: "pending" as const,
      createdAt: T0.toISOString(),
      confirmedAt: null,
    })),
  ];
  await Promise.all(
    rows.map(({ id, ...data }) => store.compareAndSet(id, null, { ...data, locale: "en", confirmTokenHash: null })),
  );
};

type Block = Readonly<Record<string, unknown>>;
const isBlock = (value: unknown): value is Block => typeof value === "object" && value !== null;
const listOf = (value: unknown): readonly Block[] => (Array.isArray(value) ? value.filter(isBlock) : []);
/** The page's own blocks, then those of its tab panels. */
const blocksOf = (response: unknown): readonly Block[] => {
  if (!isBlock(response)) throw new Error("not a Block Kit response");
  const top = listOf(response["blocks"]);
  const panels = top.flatMap((block) => listOf(block["panels"]).flatMap((panel) => listOf(panel["blocks"])));
  return [...top, ...panels];
};
const blockOf = (response: unknown, type: string): Block => {
  const found = blocksOf(response).find((block) => block["type"] === type);
  if (found === undefined) throw new Error(`no ${type} block`);
  return found;
};
const tableOf = (response: unknown) => {
  const table = blockOf(response, "table");
  const rows = table["rows"];
  if (!Array.isArray(rows)) throw new Error("table without rows");
  return { rows, nextCursor: table["next_cursor"], pageAction: table["page_action_id"] };
};
const toastOf = (response: unknown): unknown =>
  typeof response === "object" && response !== null && "toast" in response ? response.toast : undefined;

describe("readInteraction", () => {
  const SUBSCRIBERS = { tab: "subscribers", type: "load" } as const;
  test.each<[unknown, ReturnType<typeof readInteraction>]>([
    [{ type: "page_load", page: "/" }, SUBSCRIBERS],
    [{ type: "block_action", action_id: "subscribers.purge" }, { tab: "subscribers", type: "purge" }],
    [{ type: "block_action", action_id: "subscribers.delete", value: "abc" }, { tab: "subscribers", type: "delete", id: "abc" }],
    [{ type: "block_action", action_id: "subscribers.page", value: { cursor: "k" } }, { tab: "subscribers", type: "page", cursor: "k" }],
    [{ type: "block_action", action_id: "subscribers.delete" }, SUBSCRIBERS],
    [{ type: "block_action", action_id: "subscribers.page", value: { sort: {} } }, SUBSCRIBERS],
    [{ type: "block_action", action_id: "purge" }, SUBSCRIBERS],
    [{ type: "block_action", action_id: "other" }, SUBSCRIBERS],
    [null, SUBSCRIBERS],
    ["page_load", SUBSCRIBERS],
  ])("reads %j", (input, expected) => expect(readInteraction(input)).toEqual(expected));
});

const LOAD = { type: "page_load", page: "/" } as const;

describe("handleAdmin", () => {
  test.each<[string, unknown]>([
    ["page load", { type: "page_load", page: "/" }],
    ["next page", { type: "block_action", action_id: "subscribers.page", value: { cursor: "x" } }],
    ["purge", { type: "block_action", action_id: "subscribers.purge" }],
    ["delete", { type: "block_action", action_id: "subscribers.delete", value: "gone" }],
  ])("the %s response passes EmDash's Block Kit validation", async (_name, input) => {
    await seed(30, 1);
    expect(validateBlockResponse(await handleAdmin(deps(), input), {}).errors).toEqual([]);
  });

  test("the Turnstile warning and the unavailable tab pass EmDash's Block Kit validation", async () => {
    const warned = await handleAdmin({ ...deps(), loaded: loadedOf(settingsOf({ turnstileSiteKey: "k" })) }, { type: "page_load", page: "/" });
    expect(blockOf(warned, "banner")).toEqual({
      type: "banner",
      variant: "alert",
      description: MESSAGES["admin.turnstileWithoutSecret"],
    });
    expect(validateBlockResponse(warned, {}).errors).toEqual([]);
    const unavailable = await handleAdmin({ ...deps(), secret: { ok: false, reason: "orphaned" } }, LOAD);
    expect(blockOf(unavailable, "banner")).toEqual({
      type: "banner",
      variant: "error",
      title: MESSAGES["admin.unavailable"],
      description: MESSAGES["admin.secret.orphaned"],
    });
    expect(blocksOf(unavailable).map((block) => block["type"])).not.toContain("table");
    expect(validateBlockResponse(unavailable, {}).errors).toEqual([]);
  });

  test("an undecryptable Turnstile secret shows an error banner that passes validation", async () => {
    const response = await handleAdmin(
      { ...deps(), loaded: loadedOf(settingsOf({ turnstileSiteKey: "k" }, true), { kind: "unreadable" }) },
      LOAD,
    );
    expect(blockOf(response, "banner")).toMatchObject({ variant: "error", title: MESSAGES["admin.signupsRefused"] });
    expect(validateBlockResponse(response, {}).errors).toEqual([]);
  });

  test("no banner shows while Turnstile is configured consistently", async () =>
    expect(blocksOf(await handleAdmin(deps(), { type: "page_load", page: "/" })).map((block) => block["type"])).not.toContain(
      "banner",
    ));

  test("the header carries the title and the stats render the counts", async () => {
    await seed(3, 2);
    const response = await handleAdmin(deps(), { type: "page_load", page: "/" });
    expect(blockOf(response, "header")["text"]).toBe(MESSAGES["admin.title"]);
    expect(blockOf(response, "stats")["items"]).toEqual([
      { label: MESSAGES["admin.confirmed"], value: 3 },
      { label: MESSAGES["admin.pending"], value: 2 },
    ]);
    expect(toastOf(response)).toBeUndefined();
  });

  test("the table lists every subscriber newest first, 25 at a time, and pages with the cursor", async () => {
    await seed(30, 1);
    const first = tableOf(await handleAdmin(deps(), { type: "page_load", page: "/" }));
    expect(first.rows).toHaveLength(25);
    expect(first.rows[0]).toMatchObject({ email: "c029@x.test", locale: "en", status: MESSAGES["admin.confirmed"] });
    expect(typeof first.nextCursor).toBe("string");
    const second = tableOf(
      await handleAdmin(deps(), { type: "block_action", action_id: first.pageAction, value: { cursor: first.nextCursor } }),
    );
    expect(second.rows.map((row) => row.email).sort()).toEqual(
      ["c000", "c001", "c002", "c003", "c004", "p0"].map((name) => `${name}@x.test`),
    );
    expect(second.rows.find((row) => row.email === "p0@x.test")).toMatchObject({
      status: MESSAGES["admin.pending"],
      confirmedAt: null,
    });
    expect(second.nextCursor).toBeUndefined();
  });

  test("the table names each source, and marks the one its owner has not confirmed", async () => {
    await seed(1, 0);
    await subscribe(store, POLICY, { now: T0 }, { email: "c000@x.test", locale: "en", source: "beta" });
    const table = tableOf(await handleAdmin(deps(), { type: "page_load", page: "/" }));
    expect(table.rows[0]).toMatchObject({ email: "c000@x.test", sources: "default, beta (pending)" });
  });

  test("a cursor the storage refuses renders the first page with a notice", async () => {
    await seed(2, 0);
    const refusing = {
      ...store,
      query: async (options?: Parameters<typeof store.query>[0]) => {
        if (options?.cursor !== undefined) throw new InvalidCursorError(options.cursor);
        return store.query(options);
      },
    };
    const response = await handleAdmin(
      { ...deps(), store: refusing },
      { type: "block_action", action_id: "subscribers.page", value: { cursor: "stale" } },
    );
    expect(tableOf(response).rows).toHaveLength(2);
    expect(toastOf(response)).toEqual({ type: "info", message: MESSAGES["admin.staleCursor"] });
  });

  test("any other storage failure on paging still surfaces", async () => {
    const failing = { ...store, query: async () => Promise.reject(new Error("db down")) };
    await expect(
      handleAdmin({ ...deps(), store: failing }, { type: "block_action", action_id: "subscribers.page", value: { cursor: "x" } }),
    ).rejects.toThrow("db down");
  });

  test("the download hint states the link lifetime from the constant", async () => {
    expect(MESSAGES["admin.downloadHint"]).toContain("{minutes}");
    expect(blockOf(await handleAdmin(deps(), { type: "page_load", page: "/" }), "context")["text"]).toBe(
      formatMessage(MESSAGES["admin.downloadHint"], { minutes: 5 }),
    );
  });

  test("each row carries a delete button with a confirmation", async () => {
    await seed(1, 0);
    const [row] = tableOf(await handleAdmin(deps(), { type: "page_load", page: "/" })).rows;
    expect(row.actions).toMatchObject({
      type: "button",
      action_id: "subscribers.delete",
      value: subscriberId(SECRET, "c000@x.test"),
      style: "danger",
      confirm: { confirm: MESSAGES["admin.delete"], deny: MESSAGES["admin.cancel"] },
    });
    expect(row.actions.confirm.text).toContain("c000@x.test");
  });

  test("the delete action removes the subscriber and says so", async () => {
    await seed(2, 0);
    const response = await handleAdmin(deps(), {
      type: "block_action",
      action_id: "subscribers.delete",
      value: subscriberId(SECRET, "c000@x.test"),
    });
    expect(toastOf(response)).toEqual({ type: "success", message: MESSAGES["admin.deleted"] });
    expect(store.all().map((entry) => entry.data.email)).toEqual(["c001@x.test"]);
    expect(blockOf(response, "stats")["items"]).toEqual([
      { label: MESSAGES["admin.confirmed"], value: 1 },
      { label: MESSAGES["admin.pending"], value: 0 },
    ]);
  });

  test("deleting an absent subscriber is reported", async () =>
    expect(toastOf(await handleAdmin(deps(), { type: "block_action", action_id: "subscribers.delete", value: "gone" }))).toEqual({
      type: "info",
      message: MESSAGES["admin.missing"],
    }));

  test("the purge action removes expired pending sign-ups and returns a toast", async () => {
    await seed(1, 2);
    const response = await handleAdmin(deps(new Date(T0.getTime() + 8 * DAY)), {
      type: "block_action",
      action_id: "subscribers.purge",
    });
    expect(toastOf(response)).toEqual({ type: "success", message: formatMessage(MESSAGES["admin.purged"], { count: 2 }) });
    expect(store.all().map((entry) => entry.data.status)).toEqual(["confirmed"]);
  });

  test("the purge button asks for confirmation", async () => {
    const actions = blockOf(await handleAdmin(deps(), { type: "page_load", page: "/" }), "actions")["elements"];
    expect(actions).toContainEqual(
      expect.objectContaining({ type: "button", action_id: "subscribers.purge", label: MESSAGES["admin.purge"], confirm: expect.anything() }),
    );
  });

  test("the download link carries an expiry five minutes ahead and a valid signature", async () => {
    const actions = blockOf(await handleAdmin(deps(), { type: "page_load", page: "/" }), "actions")["elements"];
    const link = Array.isArray(actions) ? actions.find((element) => element.type === "link") : undefined;
    expect(link?.label).toBe(MESSAGES["admin.download"]);
    expect(link?.target.kind).toBe("external");
    const url = new URL(link?.target.url);
    expect(`${url.origin}${url.pathname}`).toBe(ENDPOINT);
    const exp = Number(url.searchParams.get("exp"));
    expect(exp).toBe(T0.getTime() + 5 * MINUTE);
    expect(verifyExport(SECRET, exp, url.searchParams.get("sig") ?? "", T0.getTime())).toBe(true);
  });

  test("a stale page or unknown action renders the first page", async () => {
    await seed(1, 0);
    const response = await handleAdmin(deps(), { type: "block_action", action_id: "nope" });
    expect(tableOf(response).rows).toHaveLength(1);
    expect(toastOf(response)).toBeUndefined();
  });

  test("a pending sign-up is listed, so it can be erased", async () => {
    await subscribe(store, POLICY, { now: T0 }, { email: "new@x.test", locale: "en", source: "default" });
    expect(tableOf(await handleAdmin(deps(), { type: "page_load", page: "/" })).rows).toMatchObject([
      { email: "new@x.test", status: MESSAGES["admin.pending"], actions: { action_id: "subscribers.delete" } },
    ]);
  });
});
