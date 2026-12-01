/** Test-only values shared by the Playwright config and the specs. None of them is a real secret. */
export const PORTS = {
  site: 4500,
  noJs: 4501,
  turnstileStub: 4502,
  purgeDrift: 4503,
  settings: 4504,
  freshSecret: 4505,
  migration: 4506,
  lostSeed: 4507,
} as const;

/** The 0.1 seed, which every server but `freshSecret` starts with and therefore stores as its secret. */
export const WAITLIST_TEST_SECRET = "e2e-waitlist-secret-for-tests-only-0123456789";

/** EmDash's format, `emdash_enc_v1_` then 32 bytes in base64url. Required to store the Turnstile secret setting. */
export const ENCRYPTION_TEST_KEY = `emdash_enc_v1_${Buffer.alloc(32).toString("base64url")}`;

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

export type FixtureServer = Readonly<{
  port: number;
  database: string;
  /** Whether the Turnstile keys are seeded into its settings. */
  turnstile: boolean;
  /** Whether it starts with `WAITLIST_SECRET`. */
  secretSeed: boolean;
}>;

export const SERVERS = {
  /** Turnstile on, for the browser tests with JavaScript. */
  site: { port: PORTS.site, database: SITE_DATABASE, turnstile: true, secretSeed: true },
  /** Turnstile off, for the sign-up without JavaScript. */
  noJs: { port: PORTS.noJs, database: "e2e-no-js", turnstile: false, secretSeed: true },
  /** Its own database: any other sign-up or admin call would restore the drifted schedule for the route under test. */
  purgeDrift: { port: PORTS.purgeDrift, database: PURGE_DRIFT_DATABASE, turnstile: false, secretSeed: true },
  /** Its own database: the settings and texts its tests change would show on every other project's pages. */
  settings: { port: PORTS.settings, database: "e2e-settings", turnstile: false, secretSeed: true },
  /** No seed and no subscribers, so the plugin generates its secret. */
  freshSecret: { port: PORTS.freshSecret, database: "e2e-fresh-secret", turnstile: false, secretSeed: false },
} as const satisfies Readonly<Record<string, FixtureServer>>;

/**
 * What every fixture server is started with. An empty `WAITLIST_SECRET` overrides one inherited from the shell, which
 * the plugin would otherwise adopt.
 */
export const fixtureServerEnv = ({ port, database, secretSeed }: Omit<FixtureServer, "turnstile">) => ({
  DATABASE_URL: `file:./${databaseFile(database)}`,
  EMDASH_SITE_URL: `http://localhost:${port}`,
  EMDASH_ENCRYPTION_KEY: ENCRYPTION_TEST_KEY,
  WAITLIST_SECRET: secretSeed ? WAITLIST_TEST_SECRET : "",
  WAITLIST_TURNSTILE_VERIFY_URL: TURNSTILE_VERIFY_URL,
});
