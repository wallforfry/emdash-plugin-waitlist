import { execFile, spawn } from "node:child_process";
import { mkdir, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { promisify } from "node:util";
import { expect, request, test } from "@playwright/test";
import { databaseFile, FIXTURE_DIR, fixtureServerEnv } from "./fixture-env.js";
import { fixtureDatabasePath } from "./fixture-database.js";

const run = promisify(execFile);
/** As long as Playwright waits for its own web servers. */
export const PREPARED_STARTUP_TIMEOUT_MS = 120_000;
const SHUTDOWN_TIMEOUT_MS = 10_000;
const LOOPBACK = "127.0.0.1";

export type PreparedServerInput = Readonly<{
  port: number;
  database: string;
  /** Writes the state under test, after the seed and before the server first runs. */
  prepare: (database: string) => void;
}>;

export type PreparedServer = Readonly<{ baseURL: string; stop: () => Promise<void> }>;

const responds = async (url: string): Promise<boolean> => {
  try {
    await fetch(url);
    return true;
  } catch {
    return false;
  }
};

/** Same database seed and dev command as the Playwright web servers, with `prepare` run between the two. */
export const startPreparedServer = async ({ port, database, prepare }: PreparedServerInput): Promise<PreparedServer> => {
  const cwd = FIXTURE_DIR;
  const file = fixtureDatabasePath(database);
  await mkdir(dirname(file), { recursive: true });
  await Promise.all(["", "-wal", "-shm", "-journal"].map((suffix) => rm(`${file}${suffix}`, { force: true })));
  await run("pnpm", ["exec", "emdash", "seed", "seed/seed.json", "--database", `./${databaseFile(database)}`], { cwd });
  prepare(database);

  const baseURL = `http://localhost:${port}`;
  // In the CI container `localhost` resolves to ::1 for the server's listen and to 127.0.0.1 for Node's fetch,
  // so the server is bound to one address and probed on that same one.
  const probeURL = `http://${LOOPBACK}:${port}`;
  // Its own process group, so that stopping it also stops the `astro` process `pnpm exec` starts.
  const server = spawn("pnpm", ["exec", "astro", "dev", "--ignore-lock", "--host", LOOPBACK, "--port", String(port)], {
    cwd,
    env: { ...process.env, ...fixtureServerEnv({ port, database }) },
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const output: string[] = [];
  server.stdout.on("data", (chunk: Buffer) => output.push(chunk.toString()));
  server.stderr.on("data", (chunk: Buffer) => output.push(chunk.toString()));
  const exited = new Promise<void>((resolve) => server.once("exit", () => resolve()));

  const stop = async (): Promise<void> => {
    if (server.pid !== undefined && server.exitCode === null) process.kill(-server.pid, "SIGTERM");
    await exited;
    await expect.poll(() => responds(probeURL), { timeout: SHUTDOWN_TIMEOUT_MS }).toBe(false);
    await test.info().attach(`server ${port}`, { body: output.join(""), contentType: "text/plain" });
  };

  try {
    await expect.poll(() => responds(probeURL), { timeout: PREPARED_STARTUP_TIMEOUT_MS }).toBe(true);
    const setup = await request.newContext({ baseURL });
    const finished = await setup.get("/_emdash/api/setup/dev-bypass?redirect=/");
    await setup.dispose();
    expect(finished.status()).toBe(200);
  } catch (error) {
    await stop();
    throw error;
  }
  return { baseURL, stop };
};
