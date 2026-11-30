import { cp, stat } from "node:fs/promises";
import { URL } from "node:url";

const source = new URL("../src/astro/", import.meta.url);
const target = new URL("../dist/astro/", import.meta.url);

await cp(source, target, {
  recursive: true,
  filter: async (path) => path.endsWith(".astro") || (await stat(path)).isDirectory(),
});
