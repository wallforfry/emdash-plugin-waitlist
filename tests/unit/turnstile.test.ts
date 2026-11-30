import { describe, expect, test } from "vitest";
import { turnstileVerifyUrl, verifyTurnstile } from "../../src/core/turnstile.js";

type Call = Readonly<{ url: string; body: string }>;

const CLOUDFLARE = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

const fakeFetch =
  (reply: () => Promise<Response>, calls: Call[] = []): typeof fetch =>
  async (input, init) => {
    calls.push({ url: String(input), body: String(init?.body) });
    return reply();
  };

const json = (body: unknown, status = 200) => async () =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const verify = (fetchImpl: typeof fetch, ip: string | null = null, url = CLOUDFLARE) =>
  verifyTurnstile({ fetch: fetchImpl, secret: "secret", token: "token", ip, url, timeoutMs: 5_000 });

describe("verifyTurnstile", () => {
  test("posts the token, secret and IP to the verify URL", async () => {
    const calls: Call[] = [];
    expect(await verify(fakeFetch(json({ success: true }), calls), "1.2.3.4")).toBe(true);
    expect(calls[0]?.url).toBe(CLOUDFLARE);
    const body = new URLSearchParams(calls[0]?.body);
    expect([body.get("secret"), body.get("response"), body.get("remoteip")]).toEqual([
      "secret",
      "token",
      "1.2.3.4",
    ]);
  });

  test("omits remoteip without an IP", async () => {
    const calls: Call[] = [];
    await verify(fakeFetch(json({ success: true }), calls));
    expect(new URLSearchParams(calls[0]?.body).has("remoteip")).toBe(false);
  });

  test("uses the URL it is given", async () => {
    const calls: Call[] = [];
    await verify(fakeFetch(json({ success: true }), calls), null, "http://127.0.0.1:4402/siteverify");
    expect(calls[0]?.url).toBe("http://127.0.0.1:4402/siteverify");
  });

  test("passes an abort signal to fetch", async () => {
    const signals: (AbortSignal | null | undefined)[] = [];
    const spy: typeof fetch = async (_input, init) => {
      signals.push(init?.signal);
      return new Response(JSON.stringify({ success: true }));
    };
    await verify(spy);
    expect(signals[0]).toBeInstanceOf(AbortSignal);
  });

  test("refuses when the request times out", async () =>
    expect(
      await verify(fakeFetch(() => Promise.reject(new DOMException("timed out", "TimeoutError")))),
    ).toBe(false));
  test("refuses when Cloudflare refuses", async () =>
    expect(await verify(fakeFetch(json({ success: false })))).toBe(false));
  test("refuses a non-2xx response", async () =>
    expect(await verify(fakeFetch(json({ success: true }, 500)))).toBe(false));
  test("refuses a body that is not JSON", async () =>
    expect(await verify(fakeFetch(async () => new Response("<html>")))).toBe(false));
  test("refuses a success that is not boolean true", async () =>
    expect(await verify(fakeFetch(json({ success: "true" })))).toBe(false));
  test("refuses on a network error", async () =>
    expect(await verify(fakeFetch(() => Promise.reject(new Error("network"))))).toBe(false));
});

describe("turnstileVerifyUrl", () => {
  test("defaults to Cloudflare", () => expect(turnstileVerifyUrl({})).toBe(CLOUDFLARE));

  test.each([["http://127.0.0.1:4402/siteverify"], ["http://localhost:9/x"], ["http://[::1]:80/x"]])(
    "honours the loopback override %s",
    (url) => expect(turnstileVerifyUrl({ WAITLIST_TURNSTILE_VERIFY_URL: url })).toBe(url),
  );

  test.each([
    ["http://evil.test/"],
    ["https://challenges.cloudflare.com.evil.test/"],
    ["http://127.0.0.1.evil.test/"],
    ["ftp://127.0.0.1/"],
    ["http://localhost@evil.test/"],
    ["http://[::2]/"],
    ["http://[::ffff:127.0.0.1]/"],
    ["not a url"],
    [""],
  ])("ignores the override %j", (url) =>
    expect(turnstileVerifyUrl({ WAITLIST_TURNSTILE_VERIFY_URL: url })).toBe(CLOUDFLARE),
  );
});
