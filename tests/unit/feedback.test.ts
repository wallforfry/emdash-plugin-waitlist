import { describe, expect, test } from "vitest";
import { feedbackLocation } from "../../src/core/feedback.js";

describe("feedbackLocation", () => {
  test("success keeps the fragment after the query", () =>
    expect(feedbackLocation("/fr/#waitlist", { ok: true })).toBe("/fr/?waitlist=ok#waitlist"));
  test("error carries the field", () =>
    expect(feedbackLocation("/", { ok: false, field: "consent" })).toBe("/?waitlist=error&field=consent"));
  test("existing query is preserved", () =>
    expect(feedbackLocation("/fr/?a=1#x", { ok: false, field: "email" })).toBe(
      "/fr/?a=1&waitlist=error&field=email#x",
    ));
  test("stale feedback params are replaced", () =>
    expect(feedbackLocation("/?waitlist=error&field=email", { ok: true })).toBe("/?waitlist=ok"));
});
