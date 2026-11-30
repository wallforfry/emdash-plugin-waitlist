import { defineConfig, devices } from "@playwright/test";
import {
  databaseFile,
  PURGE_DRIFT_DATABASE,
  SITE_DATABASE,
  FIXTURE_DIR,
  PORTS,
  TURNSTILE_REJECTED_TOKEN,
  TURNSTILE_TEST,
  TURNSTILE_VERIFY_URL,
  WAITLIST_TEST_SECRET,
} from "./tests/e2e/fixture-env.js";

const isCI = Boolean(process.env["CI"]);

type Server = Readonly<{ port: number; database: string; turnstile: boolean }>;

/** Turnstile on, for the browser tests with JavaScript. */
const site: Server = { port: PORTS.site, database: databaseFile(SITE_DATABASE), turnstile: true };
/** Turnstile off, for the sign-up without JavaScript. */
const noJs: Server = { port: PORTS.noJs, database: databaseFile("e2e-no-js"), turnstile: false };
/** Its own database: any other sign-up or admin call would restore the drifted schedule for the route under test. */
const purgeDrift: Server = { port: PORTS.purgeDrift, database: databaseFile(PURGE_DRIFT_DATABASE), turnstile: false };

const turnstileStub = {
  command: `node tests/e2e/stub-turnstile.ts ${PORTS.turnstileStub} ${TURNSTILE_TEST.secretKey} ${TURNSTILE_REJECTED_TOKEN}`,
  port: PORTS.turnstileStub,
  reuseExistingServer: false,
};

/** `--ignore-lock` keeps `astro dev` in the foreground and lets two servers share the fixture directory. */
const fixtureServer = ({ port, database, turnstile }: Server) => ({
  command: [
    "mkdir -p data",
    `rm -f ${database} ${database}-*`,
    `pnpm exec emdash seed seed/seed.json --database ./${database}`,
    `pnpm exec astro dev --ignore-lock --port ${port}`,
  ].join(" && "),
  cwd: FIXTURE_DIR,
  port,
  reuseExistingServer: false,
  timeout: 120_000,
  env: {
    DATABASE_URL: `file:./${database}`,
    EMDASH_SITE_URL: `http://localhost:${port}`,
    WAITLIST_SECRET: WAITLIST_TEST_SECRET,
    FIXTURE_TURNSTILE_SITE_KEY: turnstile ? TURNSTILE_TEST.siteKey : "",
    TURNSTILE_SECRET_KEY: turnstile ? TURNSTILE_TEST.secretKey : "",
    WAITLIST_TURNSTILE_VERIFY_URL: TURNSTILE_VERIFY_URL,
  },
});

/** No test reaches Cloudflare: the browser cannot resolve its host, and the widget is stubbed per page. */
const offline = { args: ["--host-resolver-rules=MAP challenges.cloudflare.com ~NOTFOUND"] };

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: 0,
  reporter: isCI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { trace: "retain-on-failure" },
  projects: [
    {
      name: "site",
      testIgnore: [/no-js\.spec\.ts$/, /purge-drift\.spec\.ts$/],
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${site.port}`, launchOptions: offline },
    },
    {
      name: "no-js",
      testMatch: /no-js\.spec\.ts$/,
      use: {
        ...devices["Desktop Chrome"],
        baseURL: `http://localhost:${noJs.port}`,
        javaScriptEnabled: false,
        launchOptions: offline,
      },
    },
    {
      name: "purge-drift",
      testMatch: /purge-drift\.spec\.ts$/,
      fullyParallel: false,
      workers: 1,
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${purgeDrift.port}`, launchOptions: offline },
    },
  ],
  webServer: [turnstileStub, fixtureServer(site), fixtureServer(noJs), fixtureServer(purgeDrift)],
});
