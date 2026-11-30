import { cp, readdir, rm, stat } from "node:fs/promises";
import { URL } from "node:url";

const source = new URL("../src/astro/", import.meta.url);
const target = new URL("../dist/astro/", import.meta.url);
const isAstro = (path) => path.endsWith(".astro");

// tsc has already written its output into dist/astro: only the stale components go.
const existing = await readdir(target, { recursive: true });
await Promise.all(existing.filter(isAstro).map((path) => rm(new URL(path, target))));

await cp(source, target, {
  recursive: true,
  filter: async (path) => isAstro(path) || (await stat(path)).isDirectory(),
});
