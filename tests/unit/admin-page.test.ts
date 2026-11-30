import { validateBlockResponse } from "@emdash-cms/blocks/server";
import { beforeEach, describe, expect, test } from "vitest";
import { subscribe } from "../../src/core/subscribers.js";
import { subscriberId, verifyExport } from "../../src/core/tokens.js";
import { formatMessage, resolveMessages } from "../../src/messages/index.js";
import { resolveOptions } from "../../src/options.js";
import { handleAdmin, type AdminDeps } from "../../src/plugin/admin.js";
import { readInteraction } from "../../src/plugin/admin-page.js";
import { policyOf } from "../../src/plugin/policy.js";
import { memoryStore } from "./memory-store.js";

const SECRET = "s".repeat(32);
const T0 = new Date("2026-11-30T10:00:00.000Z");
const MINUTE = 60_000;
const DAY = 86_400_000;
const ENDPOINT = "https://example.test/_emdash/api/plugins/waitlist/export-download";
const OPTIONS = resolveOptions({ siteName: "Acme" });
const POLICY = policyOf(OPTIONS, SECRET);
const MESSAGES = resolveMessages("en", undefined);

let store: ReturnType<typeof memoryStore>;
beforeEach(() => {
  store = memoryStore();
});

const deps = (now = T0): AdminDeps => ({
  store,
  policy: POLICY,
  pendingTtlDays: OPTIONS.pendingTtlDays,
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
const blocksOf = (response: unknown): readonly Block[] => {
  if (typeof response !== "object" || response === null || !("blocks" in response) || !Array.isArray(response.blocks)) {
    throw new Error("not a Block Kit response");
  }
  return response.blocks;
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
  test.each<[unknown, ReturnType<typeof readInteraction>]>([
    [{ type: "page_load", page: "/" }, { type: "load" }],
    [{ type: "block_action", action_id: "purge" }, { type: "purge" }],
    [{ type: "block_action", action_id: "delete", value: "abc" }, { type: "delete", id: "abc" }],
    [{ type: "block_action", action_id: "page", value: { cursor: "k" } }, { type: "page", cursor: "k" }],
    [{ type: "block_action", action_id: "delete" }, { type: "load" }],
    [{ type: "block_action", action_id: "page", value: { sort: {} } }, { type: "load" }],
    [{ type: "block_action", action_id: "other" }, { type: "load" }],
    [null, { type: "load" }],
    ["page_load", { type: "load" }],
  ])("reads %j", (input, expected) => expect(readInteraction(input)).toEqual(expected));
});

describe("handleAdmin", () => {
  test.each<[string, unknown]>([
    ["page load", { type: "page_load", page: "/" }],
    ["next page", { type: "block_action", action_id: "page", value: { cursor: "x" } }],
    ["purge", { type: "block_action", action_id: "purge" }],
    ["delete", { type: "block_action", action_id: "delete", value: "gone" }],
  ])("the %s response passes EmDash's Block Kit validation", async (_name, input) => {
    await seed(30, 1);
    expect(validateBlockResponse(await handleAdmin(deps(), input), {}).errors).toEqual([]);
  });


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

  test("the table lists confirmed subscribers 25 at a time and pages with the cursor", async () => {
    await seed(30, 1);
    const first = tableOf(await handleAdmin(deps(), { type: "page_load", page: "/" }));
    expect(first.rows).toHaveLength(25);
    expect(first.rows[0]).toMatchObject({ email: "c000@x.test", locale: "en" });
    expect(typeof first.nextCursor).toBe("string");
    const second = tableOf(
      await handleAdmin(deps(), { type: "block_action", action_id: first.pageAction, value: { cursor: first.nextCursor } }),
    );
    expect(second.rows.map((row) => row.email)).toEqual(["c025@x.test", "c026@x.test", "c027@x.test", "c028@x.test", "c029@x.test"]);
    expect(second.nextCursor).toBeUndefined();
  });

  test("each row carries a delete button with a confirmation", async () => {
    await seed(1, 0);
    const [row] = tableOf(await handleAdmin(deps(), { type: "page_load", page: "/" })).rows;
    expect(row.actions).toMatchObject({
      type: "button",
      action_id: "delete",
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
      action_id: "delete",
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
    expect(toastOf(await handleAdmin(deps(), { type: "block_action", action_id: "delete", value: "gone" }))).toEqual({
      type: "info",
      message: MESSAGES["admin.missing"],
    }));

  test("the purge action removes expired pending sign-ups and returns a toast", async () => {
    await seed(1, 2);
    const response = await handleAdmin(deps(new Date(T0.getTime() + 8 * DAY)), {
      type: "block_action",
      action_id: "purge",
    });
    expect(toastOf(response)).toEqual({ type: "success", message: formatMessage(MESSAGES["admin.purged"], { count: 2 }) });
    expect(store.all().map((entry) => entry.data.status)).toEqual(["confirmed"]);
  });

  test("the purge button asks for confirmation", async () => {
    const actions = blockOf(await handleAdmin(deps(), { type: "page_load", page: "/" }), "actions")["elements"];
    expect(actions).toContainEqual(
      expect.objectContaining({ type: "button", action_id: "purge", label: MESSAGES["admin.purge"], confirm: expect.anything() }),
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

  test("a subscribed address reaches the admin list once confirmed only", async () => {
    await subscribe(store, POLICY, { now: T0 }, { email: "new@x.test", locale: "en" });
    expect(tableOf(await handleAdmin(deps(), { type: "page_load", page: "/" })).rows).toEqual([]);
  });
});
