import { expect, test } from "@playwright/test";
import { verifyUnsubscribeToken } from "../../src/core/tokens.js";
import { SERVERS } from "./fixture-env.js";
import { pluginDocument } from "./fixture-database.js";
import { address, csvRow, exportedCsv, subscribeAndConfirm, tokenOf } from "./helpers.js";

const storedSecret = (): string | null => {
  const document = pluginDocument(SERVERS.freshSecret.database, "meta", "secret");
  return typeof document === "object" && document !== null && "value" in document && typeof document.value === "string"
    ? document.value
    : null;
};

test("a fresh database signs up and confirms under a secret it generated and stored", async ({ request, baseURL }) => {
  const email = address("fresh-secret");
  const links = await subscribeAndConfirm(request, baseURL, email);
  expect(csvRow(await exportedCsv(request), email)).toBeDefined();

  const secret = storedSecret();
  expect(secret).toEqual(expect.any(String));
  expect(verifyUnsubscribeToken(secret ?? "", tokenOf(links.unsubscribe))).not.toBeNull();
});
