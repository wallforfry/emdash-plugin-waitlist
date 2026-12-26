import { beforeEach, describe, expect, test } from "vitest";
import type { ConfirmationEmail } from "../../src/core/confirmation-email.js";
import { signExport, subscriberId, unsubscribeToken } from "../../src/core/tokens.js";
import type { Settings } from "../../src/core/settings.js";
import { exportCsv, handleExportDownload, handleImport } from "../../src/plugin/export-handlers.js";
import { handleConfirm, handleUnsubscribe } from "../../src/plugin/link-handlers.js";
import { policyOf } from "../../src/plugin/policy.js";
import { handleSubscribe, type SubscribeDeps } from "../../src/plugin/subscribe-handler.js";
import { memoryStore } from "./memory-store.js";
import { EN_FR, settingsOf } from "./settings-fixture.js";

const SECRET = "s".repeat(32);
const STORED = { ok: true, secret: SECRET } as const;
const REFUSED = { ok: false, reason: "orphaned" } as const;
const SITE = "https://example.test";
const T0 = new Date("2026-11-30T10:00:00.000Z");
const MINUTE = 60_000;
const DAY = 86_400_000;
const BILINGUAL = settingsOf({}, false, EN_FR);

const form = (fields: Readonly<Record<string, string>>) =>
  Object.entries(fields).map(([name, value]) => ({ name, value }));

const signUp = (fields: Readonly<Record<string, string>> = {}) =>
  form({ email: "Ada@Example.test", consent: "on", locale: "en", returnTo: "/", ...fields });

type Recorder = Readonly<{ mails: ConfirmationEmail[]; errors: string[]; fetches: string[] }>;

const turnstileReply = (success: boolean, fetches: string[]): typeof fetch => async (input) => {
  fetches.push(String(input));
  return new Response(JSON.stringify({ success }), { headers: { "content-type": "application/json" } });
};

let store: ReturnType<typeof memoryStore>;
let recorder: Recorder;

beforeEach(() => {
  store = memoryStore();
  recorder = { mails: [], errors: [], fetches: [] };
});

const deps = (overrides: Partial<SubscribeDeps> = {}): SubscribeDeps => ({
  settings: BILINGUAL,
  basePath: "/waitlist",
  secret: STORED,
  turnstileSecret: { kind: "unset" },
  store,
  mailer: { send: async (message) => void recorder.mails.push(message) },
  siteUrl: SITE,
  ip: null,
  fetch: turnstileReply(true, recorder.fetches),
  turnstileVerifyUrl: "http://127.0.0.1:9/verify",
  now: T0,
  log: { error: (message) => void recorder.errors.push(message) },
  ...overrides,
});

const withTurnstile = (overrides: Partial<SubscribeDeps> = {}): SubscribeDeps =>
  deps({
    settings: settingsOf({ turnstileSiteKey: "site-key" }, true),
    turnstileSecret: { kind: "set", value: "ts" },
    ...overrides,
  });

const expectNothingHappened = () => {
  expect(store.all()).toEqual([]);
  expect(recorder.mails).toEqual([]);
};

describe("handleSubscribe", () => {
  test("a valid sign-up stores a pending subscriber, sends one mail and redirects to success", async () => {
    expect(await handleSubscribe(deps(), signUp())).toBe("/?waitlist=ok");
    expect(store.all().map((entry) => entry.data.status)).toEqual(["pending"]);
    expect(recorder.mails).toHaveLength(1);
    const mail = recorder.mails[0];
    expect(mail?.to).toBe("ada@example.test");
    expect(mail?.text).toContain(`${SITE}/waitlist/confirm?t=`);
    expect(mail?.text).toContain(
      `${SITE}/waitlist/unsubscribe?t=${encodeURIComponent(unsubscribeToken(SECRET, subscriberId(SECRET, "ada@example.test")))}`,
    );
  });

  test("the mail follows the requested locale and keeps the return path", async () => {
    expect(await handleSubscribe(deps(), signUp({ locale: "fr", returnTo: "/fr/?a=1#waitlist" }))).toBe(
      "/fr/?a=1&waitlist=ok#waitlist",
    );
    expect(recorder.mails[0]?.text).toContain("&l=fr");
  });

  test("the redirect names the form that was submitted", async () => {
    expect(await handleSubscribe(deps(), signUp({ returnTo: "/p#waitlist-abc", wl_form: "waitlist-abc" }))).toBe(
      "/p?waitlist=ok&wl_form=waitlist-abc#waitlist-abc",
    );
    expect(await handleSubscribe(deps(), signUp({ email: "x", returnTo: "/p", wl_form: "waitlist-abc" }))).toBe(
      "/p?waitlist=error&field=email&wl_form=waitlist-abc",
    );
  });

  test("the reply-to option reaches the mail", async () => {
    await handleSubscribe(deps({ settings: settingsOf({ replyTo: "hi@acme.test" }) }), signUp());
    expect(recorder.mails[0]?.replyTo).toBe("hi@acme.test");
  });

  test("a second sign-up inside the cooldown sends nothing and still answers success", async () => {
    await handleSubscribe(deps(), signUp());
    expect(await handleSubscribe(deps({ now: new Date(T0.getTime() + MINUTE) }), signUp())).toBe("/?waitlist=ok");
    expect(recorder.mails).toHaveLength(1);
  });

  test.each<[string, (overrides: Partial<SubscribeDeps>) => SubscribeDeps, Partial<SubscribeDeps>, string]>([
    ["no signing secret", deps, { secret: REFUSED }, "No signing secret is stored"],
    ["no site URL", deps, { siteUrl: "" }, "site URL"],
    ["no mail provider", deps, { mailer: undefined }, "email"],
    [
      "an undecryptable Turnstile secret while Turnstile is on",
      withTurnstile,
      { turnstileSecret: { kind: "unreadable" } },
      "the Turnstile secret key cannot be decrypted (check EMDASH_ENCRYPTION_KEY)",
    ],
  ])("%s answers unavailable, writes and sends nothing, and logs once", async (_name, build, overrides, named) => {
    expect(await handleSubscribe(build(overrides), signUp({ returnTo: "/join" }))).toBe(
      "/join?waitlist=error&field=unavailable",
    );
    expectNothingHappened();
    expect(recorder.fetches).toEqual([]);
    expect(recorder.errors).toHaveLength(1);
    expect(recorder.errors[0]).toContain(named);
    expect(recorder.errors[0]).not.toContain(SECRET);
  });

  test("a missing prerequisite wins over an invalid field", async () =>
    expect(await handleSubscribe(deps({ siteUrl: "" }), signUp({ email: "nope" }))).toBe(
      "/?waitlist=error&field=unavailable",
    ));

  test.each([
    [{ email: "nope" }, "email"],
    [{ consent: "" }, "consent"],
  ])("an invalid form %j answers its field", async (fields, field) => {
    expect(await handleSubscribe(deps(), signUp(fields))).toBe(`/?waitlist=error&field=${field}`);
    expectNothingHappened();
  });

  test("a refused Turnstile token answers captcha and writes nothing", async () => {
    const outcome = await handleSubscribe(
      withTurnstile({ fetch: turnstileReply(false, recorder.fetches) }),
      signUp({ "cf-turnstile-response": "token" }),
    );
    expect(outcome).toBe("/?waitlist=error&field=captcha");
    expect(recorder.fetches).toEqual(["http://127.0.0.1:9/verify"]);
    expectNothingHappened();
  });

  test("an accepted Turnstile token lets the sign-up through", async () => {
    expect(await handleSubscribe(withTurnstile(), signUp({ "cf-turnstile-response": "token" }))).toBe("/?waitlist=ok");
    expect(recorder.mails).toHaveLength(1);
  });

  test("an undecryptable Turnstile secret without a site key lets the sign-up through", async () => {
    expect(await handleSubscribe(deps({ turnstileSecret: { kind: "unreadable" } }), signUp())).toBe("/?waitlist=ok");
    expect(recorder.mails).toHaveLength(1);
    expect(recorder.errors).toEqual([]);
  });

  test("a stored secret without a site key leaves Turnstile off", async () => {
    await handleSubscribe(deps({ turnstileSecret: { kind: "set", value: "ts" } }), signUp());
    expect(recorder.fetches).toEqual([]);
    expect(recorder.mails).toHaveLength(1);
  });

  test("Turnstile is not called when it is off", async () => {
    await handleSubscribe(deps(), signUp({ "cf-turnstile-response": "token" }));
    expect(recorder.fetches).toEqual([]);
  });

  test("the honeypot answers success at the root with no write and no mail", async () => {
    expect(await handleSubscribe(deps(), signUp({ wl_hp_field: "spam", returnTo: "/join" }))).toBe("/?waitlist=ok");
    expectNothingHappened();
  });

  test("a mail failure answers unavailable, logs, and removes the pending subscriber", async () => {
    const failing = deps({
      mailer: { send: async () => Promise.reject(new Error("550 <ada@example.test> rejected")) },
    });
    expect(await handleSubscribe(failing, signUp())).toBe("/?waitlist=error&field=unavailable");
    expect(recorder.errors).toHaveLength(1);
    expect(recorder.errors[0]).toContain("mail");
    expect(recorder.errors[0]).not.toMatch(/@|550/);
    expect(store.all()).toEqual([]);
  });

  test("a retry inside the cooldown after a mail failure sends the mail", async () => {
    const failing = deps({ mailer: { send: async () => Promise.reject(new Error("timeout")) } });
    await handleSubscribe(failing, signUp());
    expect(await handleSubscribe(deps({ now: new Date(T0.getTime() + MINUTE) }), signUp())).toBe("/?waitlist=ok");
    expect(recorder.mails).toHaveLength(1);
  });

  test("a mail failure keeps a document rewritten in the meantime", async () => {
    const rewriting = deps({
      mailer: {
        send: async () => {
          await handleSubscribe(deps({ now: new Date(T0.getTime() + 11 * MINUTE) }), signUp());
          throw new Error("timeout");
        },
      },
    });
    await handleSubscribe(rewriting, signUp());
    expect(recorder.mails).toHaveLength(1);
    expect(store.all().map((entry) => entry.data.status)).toEqual(["pending"]);
  });

  test("a failed clean-up after a mail failure is logged and still answers unavailable", async () => {
    const failing = deps({
      store: { ...store, compareAndDelete: async () => Promise.reject(new Error("locked")) },
      mailer: { send: async () => Promise.reject(new Error("timeout")) },
    });
    expect(await handleSubscribe(failing, signUp())).toBe("/?waitlist=error&field=unavailable");
    expect(recorder.errors).toEqual([
      "Waitlist sign-up failed while sending the confirmation mail (Error)",
      "Waitlist sign-up failed while withdrawing the unconfirmable sign-up (Error)",
    ]);
  });

  test("a mail failure for a new source leaves the confirmed subscriber as it was", async () => {
    await handleImport(importDeps(), [{ ...confirmedRows(1)[0], email: "ada@example.test" }]);
    const before = store.all();
    const failing = deps({ mailer: { send: async () => Promise.reject(new Error("timeout")) } });
    expect(await handleSubscribe(failing, signUp({ wl_source: "beta" }))).toBe("/?waitlist=error&field=unavailable");
    expect(store.all()).toEqual(before);
  });

  test("a storage failure answers unavailable and logs", async () => {
    const broken = { ...store, getVersioned: async () => Promise.reject(new Error("no row for ada@example.test")) };
    expect(await handleSubscribe(deps({ store: broken }), signUp())).toBe("/?waitlist=error&field=unavailable");
    expect(recorder.errors).toHaveLength(1);
    expect(recorder.errors[0]).toContain("storing");
    expect(recorder.errors[0]).not.toContain("@");
    expect(recorder.mails).toEqual([]);
  });
});

const linkDeps = (overrides: Partial<Parameters<typeof handleConfirm>[0]> = {}) => ({
  settings: BILINGUAL,
  basePath: "/waitlist",
  secret: STORED,
  store,
  now: T0,
  log: { error: (message: string) => void recorder.errors.push(message) },
  ...overrides,
});

const confirmTokenOf = (mail: ConfirmationEmail | undefined): string => {
  const match = /confirm\?t=([^&\s]+)/.exec(mail?.text ?? "");
  if (match?.[1] === undefined) throw new Error("no confirmation link");
  return decodeURIComponent(match[1]);
};

describe("handleConfirm", () => {
  test("an unknown token redirects to the invalid result", async () =>
    expect(await handleConfirm(linkDeps(), form({ token: "nope", locale: "en" }))).toEqual({
      status: 303,
      location: "/waitlist/done?r=invalid&l=en",
    }));

  test("the token from the mail confirms, twice", async () => {
    await handleSubscribe(deps(), signUp());
    const entries = form({ token: confirmTokenOf(recorder.mails[0]), locale: "fr" });
    const expected = { status: 303, location: "/waitlist/done?r=confirmed&l=fr" };
    expect(await handleConfirm(linkDeps(), entries)).toEqual(expected);
    expect(await handleConfirm(linkDeps(), entries)).toEqual(expected);
    expect(store.all().map((entry) => entry.data.status)).toEqual(["confirmed"]);
  });

  test("a token past the pending TTL is expired", async () => {
    await handleSubscribe(deps(), signUp());
    const later = linkDeps({ now: new Date(T0.getTime() + 8 * DAY) });
    expect(await handleConfirm(later, form({ token: confirmTokenOf(recorder.mails[0]), locale: "en" }))).toEqual({
      status: 303,
      location: "/waitlist/done?r=expired&l=en",
    });
  });

  test("an unknown locale falls back to the default one", async () =>
    expect(await handleConfirm(linkDeps(), form({ token: "nope", locale: "de" }))).toEqual({
      status: 303,
      location: "/waitlist/done?r=invalid&l=en",
    }));

  test("without a secret it answers 503 and logs", async () => {
    expect(await handleConfirm(linkDeps({ secret: REFUSED }), form({ token: "x" }))).toEqual({
      status: 503,
    });
    expect(recorder.errors).toHaveLength(1);
  });
});

describe("handleUnsubscribe", () => {
  test("a valid token deletes the subscriber", async () => {
    await handleSubscribe(deps(), signUp());
    const token = unsubscribeToken(SECRET, subscriberId(SECRET, "ada@example.test"));
    expect(await handleUnsubscribe(linkDeps(), form({ token, locale: "en" }))).toEqual({
      status: 303,
      location: "/waitlist/done?r=unsubscribed&l=en",
    });
    expect(store.all()).toEqual([]);
  });

  test("a forged token is invalid", async () =>
    expect(await handleUnsubscribe(linkDeps(), form({ token: "id.forged" }))).toEqual({
      status: 303,
      location: "/waitlist/done?r=invalid&l=en",
    }));

  test("the done page follows the base path", async () =>
    expect(
      await handleUnsubscribe(
        linkDeps({ basePath: "/list" }),
        form({ token: "x" }),
      ),
    ).toEqual({ status: 303, location: "/list/done?r=invalid&l=en" }));
});

const confirmedRows = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    email: `user${String(i).padStart(3, "0")}@x.test`,
    locale: "en",
    createdAt: new Date(T0.getTime() + i * MINUTE).toISOString(),
    confirmedAt: new Date(T0.getTime() + i * MINUTE + 1).toISOString(),
  }));

const importDeps = (settings: Settings = settingsOf()) => ({
  store,
  policy: policyOf(settings, SECRET),
  locales: settings.locales,
});

describe("handleImport", () => {
  test("imports confirmed subscribers and reports what it skipped", async () => {
    const rows = confirmedRows(2);
    expect(await handleImport(importDeps(), rows)).toEqual({ ok: true, imported: 2, skipped: 0 });
    expect(await handleImport(importDeps(), rows)).toEqual({ ok: true, imported: 0, skipped: 2 });
  });

  test("a language is matched as the forms match it, without regard to case, and stored as the site spells it", async () => {
    await handleImport(importDeps(BILINGUAL), [
      { email: "a@x.test", locale: "FR", createdAt: "2026-11-30T12:00:00Z", confirmedAt: "2026-11-30T12:00:00Z" },
    ]);
    expect(store.all()[0]?.data.locale).toBe("fr");
  });

  test("dates with an offset are stored in UTC", async () => {
    await handleImport(importDeps(), [
      { email: "a@x.test", locale: "en", createdAt: "2026-11-30T12:00:00+02:00", confirmedAt: "2026-11-30T12:00:00+02:00" },
    ]);
    expect(store.all()[0]?.data.createdAt).toBe("2026-11-30T10:00:00.000Z");
  });

  test.each<[string, unknown]>([
    ["a non-array body", { rows: [] }],
    ["a bad e-mail", [{ ...confirmedRows(1)[0], email: "nope" }]],
    ["a malformed source", [{ ...confirmedRows(1)[0], sources: ["Beta 2"] }]],
    ["an unknown locale", [{ ...confirmedRows(1)[0], locale: "de" }]],
    ["a non-ISO date", [{ ...confirmedRows(1)[0], createdAt: "yesterday" }]],
    ["a confirmation before the sign-up", [{ ...confirmedRows(1)[0], confirmedAt: "2026-01-01T00:00:00.000Z" }]],
    ["more than 1000 rows", confirmedRows(1001)],
  ])("refuses %s without importing anything", async (_name, body) => {
    const valid = { ...confirmedRows(1)[0], email: "valid@x.test" };
    const outcome = await handleImport(importDeps(), Array.isArray(body) ? [valid, ...body] : body);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.issues.length).toBeGreaterThan(0);
    expect(store.all()).toEqual([]);
  });
});

const exportDeps = () => ({ store, secret: SECRET, siteUrl: SITE, basePath: "/waitlist" });

describe("exportCsv", () => {
  test("lists every confirmed subscriber across pages with an unsubscribe link", async () => {
    await handleImport(importDeps(), confirmedRows(60));
    await handleSubscribe(deps(), signUp({ email: "pending@x.test" }));
    const lines = (await exportCsv(exportDeps())).trimEnd().split("\r\n");
    expect(lines[0]).toBe("email,locale,createdAt,confirmedAt,unsubscribeUrl,sources");
    expect(lines).toHaveLength(61);
    expect(lines.some((line) => line.startsWith("pending@"))).toBe(false);
    const token = unsubscribeToken(SECRET, subscriberId(SECRET, "user000@x.test"));
    expect(lines[1]).toContain(`${SITE}/waitlist/unsubscribe?t=${encodeURIComponent(token)}&l=en`);
  });
});

describe("sources in the export and the import", () => {
  test("an imported row keeps its sources, and one without any gets the default", async () => {
    const [first, second] = confirmedRows(2);
    await handleImport(importDeps(), [{ ...first, sources: ["default", "beta", "beta"] }, second]);
    const lines = (await exportCsv(exportDeps())).trimEnd().split("\r\n");
    expect(lines.slice(1).map((line) => line.split(",").at(-1))).toEqual(["default beta", "default"]);
  });
});

describe("handleExportDownload", () => {
  const expiresAt = T0.getTime() + 5 * MINUTE;
  const download = (query: Readonly<Record<string, string | string[]>>, now = T0) =>
    handleExportDownload({ ...exportDeps(), now }, query);

  test("a valid signature returns the CSV", async () => {
    await handleImport(importDeps(), confirmedRows(1));
    expect(await download({ exp: String(expiresAt), sig: signExport(SECRET, expiresAt) })).toContain("user000@x.test");
  });

  test.each<[string, Readonly<Record<string, string | string[]>>, Date]>([
    ["an expired link", { exp: String(expiresAt), sig: signExport(SECRET, expiresAt) }, new Date(expiresAt + 1)],
    ["a forged signature", { exp: String(expiresAt), sig: signExport("o".repeat(32), expiresAt) }, T0],
    ["a moved expiry", { exp: String(expiresAt + 1), sig: signExport(SECRET, expiresAt) }, T0],
    ["a missing signature", { exp: String(expiresAt) }, T0],
    ["a non-numeric expiry", { exp: "soon", sig: "x" }, T0],
    ["repeated parameters", { exp: [String(expiresAt), String(expiresAt)], sig: signExport(SECRET, expiresAt) }, T0],
  ])("%s is refused", async (_name, query, now) => expect(await download(query, now)).toBeNull());
});
