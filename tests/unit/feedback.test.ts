import { describe, expect, test } from "vitest";
import { feedbackLocation, readFeedback } from "../../src/core/feedback.js";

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

describe("readFeedback", () => {
  const read = (search: string) => readFeedback(new URLSearchParams(search));
  test("reads a success", () => expect(read("waitlist=ok")).toEqual({ ok: true }));
  test("reads the rejected field", () =>
    expect(read("waitlist=error&field=captcha")).toEqual({ ok: false, field: "captcha" }));
  test.each(["", "waitlist=maybe", "waitlist=error", "waitlist=error&field=bot", "field=email"])(
    "%s carries no feedback",
    (search) => expect(read(search)).toBeNull(),
  );
  test("round-trips what feedbackLocation writes", () => {
    const location = feedbackLocation("/?a=1#waitlist", { ok: false, field: "unavailable" });
    expect(readFeedback(new URL(location, "https://acme.test").searchParams)).toEqual({
      ok: false,
      field: "unavailable",
    });
  });
});
