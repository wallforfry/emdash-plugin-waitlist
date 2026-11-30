/** Test-only values shared by the Playwright config and the specs. None of them is a real secret. */
export const PORTS = { site: 4500, noJs: 4501, turnstileStub: 4502 } as const;

export const WAITLIST_TEST_SECRET = "e2e-waitlist-secret-for-tests-only-0123456789";

/** Cloudflare's published test keys; the stub below answers instead of Cloudflare anyway. */
export const TURNSTILE_TEST = {
  siteKey: "1x00000000000000000000AA",
  secretKey: "1x0000000000000000000000000000000AA",
} as const;

export const TURNSTILE_ACCEPTED_TOKEN = "e2e-token";
export const TURNSTILE_REJECTED_TOKEN = "rejected-token";
export const TURNSTILE_VERIFY_URL = `http://127.0.0.1:${PORTS.turnstileStub}/siteverify`;

export const FIXTURE_DIR = "fixtures/site";

/** One fresh SQLite file per server, relative to the fixture directory. */
export const databaseFile = (name: string): string => `data/${name}.db`;
