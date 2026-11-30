/** Test-only values shared by the Playwright config and the specs. None of them is a real secret. */
export const PORTS = { site: 4500, noJs: 4501, turnstileStub: 4502, purgeDrift: 4503 } as const;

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

/** Served by the `purge-drift` project's own server. */
export const PURGE_DRIFT_DATABASE = "e2e-purge-drift";
/** Served by the `site` project's server. */
export const SITE_DATABASE = "e2e-site";
