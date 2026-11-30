import { request } from "@playwright/test";
import { PORTS } from "./fixture-env.js";

const finishSetupOn = async (port: number): Promise<void> => {
  const context = await request.newContext({ baseURL: `http://localhost:${port}` });
  const status = (await context.get("/_emdash/api/setup/dev-bypass?redirect=/")).status();
  await context.dispose();
  if (status !== 200) throw new Error(`EmDash setup failed on port ${port}: ${status}`);
};

/** EmDash's setup bypass creates the dev administrator; two concurrent calls on a fresh database race. */
export default async function finishSetup(): Promise<void> {
  await Promise.all([PORTS.site, PORTS.noJs].map(finishSetupOn));
}
