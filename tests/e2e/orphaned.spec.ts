import { expect, test } from "@playwright/test";
import type { Subscriber } from "../../src/core/store.js";
import { hashConfirmToken, subscriberId } from "../../src/core/tokens.js";
import { PORTS } from "./fixture-env.js";
import { insertPluginDocument, pluginDocument } from "./fixture-database.js";
import { postForm, ROUTES, subscribeForm } from "./helpers.js";
import { PREPARED_STARTUP_TIMEOUT_MS, startPreparedServer } from "./prepared-server.js";

/** A confirmed subscriber whose signing secret is gone, as after restoring the subscribers without the `meta` storage. */
const ORPHANED_EMAIL = "orphaned@example.com";
const ORPHANED_ID = subscriberId("a-signing-secret-no-longer-stored-0123456789", ORPHANED_EMAIL);
const ORPHANED_SUBSCRIBER: Subscriber = {
  email: ORPHANED_EMAIL,
  locale: "en",
  status: "confirmed",
  createdAt: "2026-11-02T09:00:00.000Z",
  confirmedAt: "2026-11-02T09:05:00.000Z",
  confirmTokenHash: hashConfirmToken("orphaned-confirm-token"),
};

const DATABASE = "e2e-orphaned";

/** Room for `PREPARED_STARTUP_TIMEOUT_MS`, then the first plugin request and the shutdown. */
test.describe.configure({ timeout: PREPARED_STARTUP_TIMEOUT_MS + 60_000 });

test("subscribers without a stored secret refuse sign-ups, and no secret is generated", async ({ playwright }) => {
  const server = await startPreparedServer({
    port: PORTS.orphaned,
    database: DATABASE,
    prepare: (database) => insertPluginDocument(database, "subscribers", ORPHANED_ID, ORPHANED_SUBSCRIBER),
  });
  const request = await playwright.request.newContext({ baseURL: server.baseURL });
  try {
    const response = await postForm(request, server.baseURL, ROUTES.subscribe, subscribeForm("new@example.com", "en"));
    expect(response.status()).toBe(303);
    expect(response.headers()["location"]).toBe("/?waitlist=error&field=unavailable#waitlist");

    expect(pluginDocument(DATABASE, "meta", "secret")).toBeUndefined();
    expect(pluginDocument(DATABASE, "subscribers", ORPHANED_ID)).toEqual(ORPHANED_SUBSCRIBER);
  } finally {
    await request.dispose();
    await server.stop();
  }
});
