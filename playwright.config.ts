import { defineConfig, devices } from "@playwright/test";
import {
  databaseFile,
  ENCRYPTION_TEST_KEY,
  FIXTURE_DIR,
  PORTS,
  SERVERS,
  TURNSTILE_REJECTED_TOKEN,
  TURNSTILE_TEST,
  TURNSTILE_VERIFY_URL,
  WAITLIST_TEST_SECRET,
  type FixtureServer,
} from "./tests/e2e/fixture-env.js";

const isCI = Boolean(process.env["CI"]);

const turnstileStub = {
  command: `node tests/e2e/stub-turnstile.ts ${PORTS.turnstileStub} ${TURNSTILE_TEST.secretKey} ${TURNSTILE_REJECTED_TOKEN}`,
  port: PORTS.turnstileStub,
  reuseExistingServer: false,
};

/**
 * `--ignore-lock` keeps `astro dev` in the foreground and lets several servers share the fixture directory. An empty
 * `WAITLIST_SECRET` overrides one inherited from the shell, which the plugin would otherwise adopt.
 */
const fixtureServer = ({ port, database, secretSeed }: FixtureServer) => {
  const file = databaseFile(database);
  return {
    command: [
      "mkdir -p data",
      `rm -f ${file} ${file}-*`,
      `pnpm exec emdash seed seed/seed.json --database ./${file}`,
      `pnpm exec astro dev --ignore-lock --port ${port}`,
    ].join(" && "),
    cwd: FIXTURE_DIR,
    port,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      DATABASE_URL: `file:./${file}`,
      EMDASH_SITE_URL: `http://localhost:${port}`,
      EMDASH_ENCRYPTION_KEY: ENCRYPTION_TEST_KEY,
      WAITLIST_SECRET: secretSeed ? WAITLIST_TEST_SECRET : "",
      WAITLIST_TURNSTILE_VERIFY_URL: TURNSTILE_VERIFY_URL,
    },
  };
};

/** No test reaches Cloudflare: the browser cannot resolve its host, and the widget is stubbed per page. */
const offline = { args: ["--host-resolver-rules=MAP challenges.cloudflare.com ~NOTFOUND"] };

const browser = (port: number) => ({
  ...devices["Desktop Chrome"],
  baseURL: `http://localhost:${port}`,
  launchOptions: offline,
});

const OWN_SERVER_SPECS = [/no-js\.spec\.ts$/, /purge-drift\.spec\.ts$/, /settings\.spec\.ts$/, /fresh-secret\.spec\.ts$/];

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: 0,
  reporter: isCI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { trace: "retain-on-failure" },
  projects: [
    { name: "site", testIgnore: OWN_SERVER_SPECS, use: browser(SERVERS.site.port) },
    {
      name: "no-js",
      testMatch: /no-js\.spec\.ts$/,
      use: { ...browser(SERVERS.noJs.port), javaScriptEnabled: false },
    },
    {
      name: "purge-drift",
      testMatch: /purge-drift\.spec\.ts$/,
      fullyParallel: false,
      workers: 1,
      use: browser(SERVERS.purgeDrift.port),
    },
    {
      name: "settings",
      testMatch: /settings\.spec\.ts$/,
      fullyParallel: false,
      workers: 1,
      use: browser(SERVERS.settings.port),
    },
    { name: "fresh-secret", testMatch: /fresh-secret\.spec\.ts$/, use: browser(SERVERS.freshSecret.port) },
  ],
  webServer: [turnstileStub, ...Object.values(SERVERS).map(fixtureServer)],
});
