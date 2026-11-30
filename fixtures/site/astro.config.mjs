import process from "node:process";
import node from "@astrojs/node";
import react from "@astrojs/react";
import { defineConfig } from "astro/config";
import emdash, { local } from "emdash/astro";
import { sqlite } from "emdash/db";
import waitlist from "emdash-plugin-waitlist";

const turnstileSiteKey = process.env.FIXTURE_TURNSTILE_SITE_KEY ?? "";

const list = waitlist({
  siteName: "Fixture",
  locales: ["en", "fr"],
  turnstile: turnstileSiteKey === "" ? false : { siteKey: turnstileSiteKey },
  stylesheet: "/waitlist-test.css",
});

export default defineConfig({
  output: "server",
  adapter: node({ mode: "standalone" }),
  integrations: [
    react(),
    emdash({
      database: sqlite({ url: process.env.DATABASE_URL ?? "file:./data/fixture.db" }),
      storage: local({ directory: "./data/uploads", baseUrl: "/_emdash/api/media/file" }),
      plugins: [list.plugin],
    }),
    list,
  ],
  devToolbar: { enabled: false },
});
