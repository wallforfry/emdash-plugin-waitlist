import { defineConfig, devices } from "@playwright/test";
import {
  databaseFile,
  FIXTURE_DIR,
  fixtureServerEnv,
  PORTS,
  SERVERS,
  TURNSTILE_REJECTED_TOKEN,
  TURNSTILE_TEST,
  type FixtureServer,
} from "./tests/e2e/fixture-env.js";

const isCI = Boolean(process.env["CI"]);

const turnstileStub = {
  command: `node tests/e2e/stub-turnstile.ts ${PORTS.turnstileStub} ${TURNSTILE_TEST.secretKey} ${TURNSTILE_REJECTED_TOKEN}`,
  port: PORTS.turnstileStub,
  reuseExistingServer: false,
};

/** `--ignore-lock` keeps `astro dev` in the foreground and lets several servers share the fixture directory. */
const fixtureServer = (server: FixtureServer) => {
  const file = databaseFile(server.database);
  return {
    command: [
      "mkdir -p data",
      `rm -f ${file} ${file}-*`,
      `pnpm exec emdash seed seed/seed.json --database ./${file}`,
      `pnpm exec astro dev --ignore-lock --port ${server.port}`,
    ].join(" && "),
    cwd: FIXTURE_DIR,
    port: server.port,
    reuseExistingServer: false,
    timeout: 120_000,
    env: fixtureServerEnv(server),
  };
};

/** No test reaches Cloudflare: the browser cannot resolve its host, and the widget is stubbed per page. */
const offline = { args: ["--host-resolver-rules=MAP challenges.cloudflare.com ~NOTFOUND"] };

const browser = (port: number) => ({
  ...devices["Desktop Chrome"],
  baseURL: `http://localhost:${port}`,
  launchOptions: offline,
});

const OWN_SERVER_SPECS = [
  /no-js\.spec\.ts$/,
  /purge-drift\.spec\.ts$/,
  /settings\.spec\.ts$/,
  /fresh-secret\.spec\.ts$/,
  /orphaned\.spec\.ts$/,
];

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
    /** Its test starts its own server, on a database it prepared beforehand (`prepared-server.ts`). */
    { name: "orphaned", testMatch: /orphaned\.spec\.ts$/, fullyParallel: false, workers: 1 },
  ],
  webServer: [turnstileStub, ...Object.values(SERVERS).map(fixtureServer)],
});
