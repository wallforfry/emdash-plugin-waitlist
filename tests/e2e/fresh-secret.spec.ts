import { expect, test } from "@playwright/test";
import { verifyUnsubscribeToken } from "../../src/core/tokens.js";
import { WAITLIST_TEST_SECRET } from "./fixture-env.js";
import { address, csvRow, exportedCsv, subscribeAndConfirm, tokenOf } from "./helpers.js";

test("with no WAITLIST_SECRET, a fresh database signs up and confirms under a secret of its own", async ({
  request,
  baseURL,
}) => {
  const email = address("fresh-secret");
  const links = await subscribeAndConfirm(request, baseURL, email);
  expect(csvRow(await exportedCsv(request), email)).toBeDefined();
  expect(verifyUnsubscribeToken(WAITLIST_TEST_SECRET, tokenOf(links.unsubscribe))).toBeNull();
});
