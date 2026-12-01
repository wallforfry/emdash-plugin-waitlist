import { expect, test, type APIRequestContext, type PlaywrightWorkerArgs } from "@playwright/test";
import type { Subscriber } from "../../src/core/store.js";
import { hashConfirmToken, subscriberId, unsubscribeToken } from "../../src/core/tokens.js";
import { PORTS, WAITLIST_TEST_SECRET } from "./fixture-env.js";
import { insertPluginDocument, pluginDocument } from "./fixture-database.js";
import { postForm, ROUTES, subscribeForm } from "./helpers.js";
import { LEGACY_STARTUP_TIMEOUT_MS, startLegacyServer } from "./legacy-server.js";

/**
 * A database as 0.1 left it: one confirmed subscriber, keyed and linked with `WAITLIST_SECRET`, and no stored secret,
 * which 0.1 never wrote. `src/core/tokens.ts` is unchanged since 0.1, so its links are the ones 0.1 mailed.
 */
const LEGACY_EMAIL = "legacy@example.com";
const LEGACY_ID = subscriberId(WAITLIST_TEST_SECRET, LEGACY_EMAIL);
const LEGACY_SUBSCRIBER: Subscriber = {
  email: LEGACY_EMAIL,
  locale: "en",
  status: "confirmed",
  createdAt: "2026-11-02T09:00:00.000Z",
  confirmedAt: "2026-11-02T09:05:00.000Z",
  confirmTokenHash: hashConfirmToken("legacy-confirm-token"),
};

const writtenBy01 = (database: string): void =>
  insertPluginDocument(database, "subscribers", LEGACY_ID, LEGACY_SUBSCRIBER);

const storedSecret = (database: string): unknown => pluginDocument(database, "meta", "secret");
const legacyRow = (database: string): unknown => pluginDocument(database, "subscribers", LEGACY_ID);

/** Starts a server on a database 0.1 left, hands `use` a request context on it, then stops it. */
const onLegacyServer = async (
  playwright: PlaywrightWorkerArgs["playwright"],
  input: Readonly<{ port: number; database: string; secretSeed: boolean }>,
  use: (request: APIRequestContext, baseURL: string) => Promise<void>,
): Promise<void> => {
  const server = await startLegacyServer({ ...input, prepare: writtenBy01 });
  const request = await playwright.request.newContext({ baseURL: server.baseURL });
  try {
    await use(request, server.baseURL);
  } finally {
    await request.dispose();
    await server.stop();
  }
};

/** Room for `LEGACY_STARTUP_TIMEOUT_MS`, then the first plugin request and the shutdown. */
test.describe.configure({ timeout: LEGACY_STARTUP_TIMEOUT_MS + 60_000 });

test("a link 0.1 mailed unsubscribes on the first request after the upgrade, and the seed becomes the secret", async ({
  playwright,
}) => {
  const database = "e2e-migration";
  await onLegacyServer(playwright, { port: PORTS.migration, database, secretSeed: true }, async (request, baseURL) => {
    expect(legacyRow(database)).toEqual(LEGACY_SUBSCRIBER);
    expect(storedSecret(database)).toBeUndefined();

    const token = unsubscribeToken(WAITLIST_TEST_SECRET, LEGACY_ID);
    const response = await postForm(request, baseURL, ROUTES.unsubscribe, { token, locale: "en" });
    expect(response.status()).toBe(303);
    expect(response.headers()["location"]).toBe("/waitlist/done?r=unsubscribed&l=en");

    expect(legacyRow(database)).toBeUndefined();
    expect(storedSecret(database)).toEqual({ value: WAITLIST_TEST_SECRET });
  });
});

test("without WAITLIST_SECRET, a database with 0.1 subscribers refuses sign-ups and generates no secret", async ({
  playwright,
}) => {
  const database = "e2e-lost-seed";
  await onLegacyServer(playwright, { port: PORTS.lostSeed, database, secretSeed: false }, async (request, baseURL) => {
    const response = await postForm(request, baseURL, ROUTES.subscribe, subscribeForm("new@example.com", "en"));
    expect(response.status()).toBe(303);
    expect(response.headers()["location"]).toBe("/?waitlist=error&field=unavailable#waitlist");

    expect(storedSecret(database)).toBeUndefined();
    expect(legacyRow(database)).toEqual(LEGACY_SUBSCRIBER);
  });
});
