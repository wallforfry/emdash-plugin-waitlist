import { describe, expect, test } from "vitest";
import { DEFAULT_FORM_ANCHOR, feedbackLocation, formAnchor, readFeedback } from "../../src/core/feedback.js";

describe("formAnchor", () => {
  test("keeps letters, digits, dash and underscore", () => expect(formAnchor("waitlist-a_B9")).toBe("waitlist-a_B9"));
  test("drops every other character", () => expect(formAnchor("wait list#<x>\"")).toBe("waitlistx"));
  test.each([undefined, "", "#?& "])("%j falls back to the default anchor", (raw) =>
    expect(formAnchor(raw)).toBe(DEFAULT_FORM_ANCHOR));
  test("is capped, so a posted value cannot grow the redirect", () =>
    expect(formAnchor("a".repeat(500))).toHaveLength(64));
  test("the default anchor is the 0.1 one", () => expect(DEFAULT_FORM_ANCHOR).toBe("waitlist"));
});

describe("feedbackLocation", () => {
  test("success keeps the fragment after the query", () =>
    expect(feedbackLocation("/fr/#waitlist", { ok: true }, "waitlist")).toBe("/fr/?waitlist=ok#waitlist"));
  test("error carries the field", () =>
    expect(feedbackLocation("/", { ok: false, field: "consent" }, "waitlist")).toBe("/?waitlist=error&field=consent"));
  test("existing query is preserved", () =>
    expect(feedbackLocation("/fr/?a=1#x", { ok: false, field: "email" }, "waitlist")).toBe(
      "/fr/?a=1&waitlist=error&field=email#x",
    ));
  test("stale feedback params are replaced", () =>
    expect(feedbackLocation("/?waitlist=error&field=email&wl_form=waitlist-old", { ok: true }, "waitlist")).toBe(
      "/?waitlist=ok",
    ));
  test("another anchor is named in the query", () =>
    expect(feedbackLocation("/p#waitlist-abc", { ok: true }, "waitlist-abc")).toBe(
      "/p?waitlist=ok&wl_form=waitlist-abc#waitlist-abc",
    ));
});

describe("readFeedback", () => {
  const read = (search: string, anchor = "waitlist") => readFeedback(new URLSearchParams(search), anchor);
  test("reads a success", () => expect(read("waitlist=ok")).toEqual({ ok: true }));
  test("reads the rejected field", () =>
    expect(read("waitlist=error&field=captcha")).toEqual({ ok: false, field: "captcha" }));
  test.each(["", "waitlist=maybe", "waitlist=error", "waitlist=error&field=bot", "field=email"])(
    "%s carries no feedback",
    (search) => expect(read(search)).toBeNull(),
  );
  test("feedback naming an anchor belongs to that anchor only", () => {
    expect(read("waitlist=ok&wl_form=waitlist-abc", "waitlist-abc")).toEqual({ ok: true });
    expect(read("waitlist=ok&wl_form=waitlist-abc", "waitlist")).toBeNull();
    expect(read("waitlist=ok&wl_form=waitlist-abc", "waitlist-def")).toBeNull();
  });
  test("feedback naming no anchor belongs to the default one", () => {
    expect(read("waitlist=ok", "waitlist-abc")).toBeNull();
    expect(read("waitlist=ok&wl_form=waitlist", "waitlist")).toEqual({ ok: true });
  });
  test.each(["waitlist", "waitlist-abc"])("round-trips what feedbackLocation writes for %s", (anchor) => {
    const location = feedbackLocation(`/?a=1#${anchor}`, { ok: false, field: "unavailable" }, anchor);
    expect(readFeedback(new URL(location, "https://acme.test").searchParams, anchor)).toEqual({
      ok: false,
      field: "unavailable",
    });
  });
});
