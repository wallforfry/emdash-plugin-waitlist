/** Test-only values shared by the Playwright config and the specs. None of them is a real secret. */
export const PORTS = {
  site: 4500,
  noJs: 4501,
  turnstileStub: 4502,
  purgeDrift: 4503,
  settings: 4504,
  freshSecret: 4505,
  orphaned: 4506,
} as const;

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
}>;

export const SERVERS = {
  /** Turnstile on, for the browser tests with JavaScript. */
  site: { port: PORTS.site, database: SITE_DATABASE, turnstile: true },
  /** Turnstile off, for the sign-up without JavaScript. */
  noJs: { port: PORTS.noJs, database: "e2e-no-js", turnstile: false },
  /** Its own database: any other sign-up or admin call would restore the drifted schedule for the route under test. */
  purgeDrift: { port: PORTS.purgeDrift, database: PURGE_DRIFT_DATABASE, turnstile: false },
  /** Its own database: the settings and texts its tests change would show on every other project's pages. */
  settings: { port: PORTS.settings, database: "e2e-settings", turnstile: false },
  /** Its own database, so that no request but its test stores a secret in it. */
  freshSecret: { port: PORTS.freshSecret, database: "e2e-fresh-secret", turnstile: false },
} as const satisfies Readonly<Record<string, FixtureServer>>;

/** What every fixture server is started with. */
export const fixtureServerEnv = ({ port, database }: Pick<FixtureServer, "port" | "database">) => ({
  DATABASE_URL: `file:./${databaseFile(database)}`,
  EMDASH_SITE_URL: `http://localhost:${port}`,
  EMDASH_ENCRYPTION_KEY: ENCRYPTION_TEST_KEY,
  WAITLIST_TURNSTILE_VERIFY_URL: TURNSTILE_VERIFY_URL,
});
