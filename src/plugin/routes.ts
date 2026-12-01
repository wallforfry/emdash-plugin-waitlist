import {
  definePluginRoute,
  pluginResponse,
  PluginRouteError,
  type PluginRoute,
  type RouteContext,
} from "emdash";
import type { PluginFormData } from "emdash/plugin";
import { z } from "zod";
import { ROUTE_PREFIX } from "../core/links.js";
import type { FormEntry } from "../core/subscribe-form.js";
import { turnstileVerifyUrl } from "../core/turnstile.js";
import { resolveMessages } from "../messages/index.js";
import type { BuildOptions } from "../options.js";
import { handleAdmin } from "./admin.js";
import { renderUnavailableAdminPage } from "./admin-page.js";
import { storeOf } from "./context.js";
import { exportCsv, handleExportDownload, handleImport } from "./export-handlers.js";
import { ensurePurgeScheduled } from "./hooks.js";
import { handleConfirm, handleUnsubscribe, type LinkDeps, type LinkOutcome } from "./link-handlers.js";
import { policyOf } from "./policy.js";
import type { SecretOutcome, SecretSource } from "./secret.js";
import { loadSettings } from "./settings.js";
import { importSettings } from "./settings-import.js";
import { handleSubscribe } from "./subscribe-handler.js";
import { handleTexts } from "./texts-admin.js";
import { isTextsPage } from "./texts-page.js";

const textEntries = (data: PluginFormData): readonly FormEntry[] =>
  data.entries.flatMap((entry) => (entry.kind === "text" ? [{ name: entry.name, value: entry.value }] : []));

const errorLog = (ctx: RouteContext) => ({ error: (message: string) => ctx.log.error(message) });

const seeOther = (location: string) => pluginResponse({ status: 303, headers: { location } });

const linkResponse = (outcome: LinkOutcome) =>
  outcome.status === 303 ? seeOther(outcome.location) : pluginResponse({ status: 503 });

const csvResponse = (csv: string) =>
  pluginResponse({
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="waitlist.csv"',
    },
    body: { kind: "text", value: csv },
  });

/** For private routes: the caller is an administrator, so the reason is worth showing. */
const configuredSecret = (outcome: SecretOutcome): string => {
  if (!outcome.ok) throw new PluginRouteError("UNAVAILABLE", outcome.reason, 503);
  return outcome.secret;
};

const absoluteUrl = (ctx: RouteContext, path: string): string =>
  ctx.site.url === "" ? new URL(path, ctx.request.url).href : ctx.url(path);

type Wiring = Readonly<{ options: BuildOptions; secrets: SecretSource }>;

const linkDeps = async ({ options, secrets }: Wiring, ctx: RouteContext): Promise<LinkDeps> => ({
  settings: (await loadSettings(ctx)).settings,
  basePath: options.basePath,
  secret: await secrets.signing(ctx),
  store: storeOf(ctx),
  now: new Date(),
  log: errorLog(ctx),
});

/** Public routes answer a plain HTML form, hence redirects; the cache header is the host's: `private, no-store`. */
const publicRoutes = (wiring: Wiring): Record<string, PluginRoute> => ({
  subscribe: definePluginRoute({
    public: true,
    methods: ["POST"],
    request: { body: "form-data" },
    response: "raw",
    handler: async (ctx) => {
      const { settings, turnstileSecret } = await loadSettings(ctx);
      await ensurePurgeScheduled(ctx, settings.purgeSchedule);
      return seeOther(
        await handleSubscribe(
          {
            settings,
            basePath: wiring.options.basePath,
            secret: await wiring.secrets.signing(ctx),
            turnstileSecret,
            store: storeOf(ctx),
            mailer: ctx.email,
            siteUrl: ctx.site.url,
            ip: ctx.requestMeta.ip,
            fetch: globalThis.fetch,
            turnstileVerifyUrl: turnstileVerifyUrl(process.env),
            now: new Date(),
            log: errorLog(ctx),
          },
          textEntries(ctx.input),
        ),
      );
    },
  }),
  confirm: definePluginRoute({
    public: true,
    methods: ["POST"],
    request: { body: "form-data" },
    response: "raw",
    handler: async (ctx) => linkResponse(await handleConfirm(await linkDeps(wiring, ctx), textEntries(ctx.input))),
  }),
  unsubscribe: definePluginRoute({
    public: true,
    methods: ["POST"],
    request: { body: "form-data" },
    response: "raw",
    handler: async (ctx) => linkResponse(await handleUnsubscribe(await linkDeps(wiring, ctx), textEntries(ctx.input))),
  }),
  "export-download": definePluginRoute({
    public: true,
    methods: ["GET"],
    request: { body: "none" },
    response: "raw",
    handler: async (ctx) => {
      const secret = await wiring.secrets.stored(ctx);
      if (!secret.ok) {
        ctx.log.error(`Waitlist export refused: ${secret.reason}`);
        return pluginResponse({ status: 503 });
      }
      const deps = { store: storeOf(ctx), secret: secret.secret, siteUrl: ctx.site.url, basePath: wiring.options.basePath };
      const csv = await handleExportDownload({ ...deps, now: new Date() }, ctx.input);
      return csv === null ? pluginResponse({ status: 403 }) : csvResponse(csv);
    },
  }),
});

const privateRoutes = (wiring: Wiring): Record<string, PluginRoute> => ({
  export: definePluginRoute({
    methods: ["GET"],
    request: { body: "none" },
    response: "raw",
    handler: async (ctx) =>
      csvResponse(
        await exportCsv({
          store: storeOf(ctx),
          secret: configuredSecret(await wiring.secrets.stored(ctx)),
          siteUrl: ctx.site.url,
          basePath: wiring.options.basePath,
        }),
      ),
  }),
  import: definePluginRoute({
    methods: ["POST"],
    request: { body: "json" },
    handler: async (ctx) => {
      const { settings } = await loadSettings(ctx);
      const policy = policyOf(settings, configuredSecret(await wiring.secrets.signing(ctx)));
      const outcome = await handleImport({ store: storeOf(ctx), policy, locales: settings.locales }, ctx.input);
      if (!outcome.ok) throw new PluginRouteError("VALIDATION_ERROR", "Invalid import body", 400, { issues: outcome.issues });
      return { imported: outcome.imported, skipped: outcome.skipped };
    },
  }),
  "settings-import": definePluginRoute({
    methods: ["POST"],
    request: { body: "json" },
    handler: async (ctx) => {
      const options = z.record(z.string(), z.unknown()).safeParse(ctx.input);
      if (!options.success) throw new PluginRouteError("VALIDATION_ERROR", "Invalid settings-import body", 400);
      return importSettings(ctx.settings, options.data);
    },
  }),
  admin: definePluginRoute({
    methods: ["POST"],
    request: { body: "json" },
    handler: async (ctx) => {
      const { settings, turnstileSecret } = await loadSettings(ctx);
      await ensurePurgeScheduled(ctx, settings.purgeSchedule);
      const messages = resolveMessages(settings.defaultLocale, settings.messages);
      if (isTextsPage(ctx.input)) return handleTexts({ settings: ctx.settings, current: settings, messages }, ctx.input);
      const secret = await wiring.secrets.signing(ctx);
      if (!secret.ok) return renderUnavailableAdminPage(messages, secret.reason);
      return handleAdmin(
        {
          store: storeOf(ctx),
          policy: policyOf(settings, secret.secret),
          pendingTtlDays: settings.pendingTtlDays,
          turnstileWithoutSecret: settings.turnstileSiteKeyWithoutSecret,
          turnstileSecretUnreadable: turnstileSecret.kind === "unreadable" && settings.turnstile !== false,
          messages,
          now: new Date(),
          downloadEndpoint: absoluteUrl(ctx, `${ROUTE_PREFIX}/export-download`),
        },
        ctx.input,
      );
    },
  }),
});

export const createRoutes = (options: BuildOptions, secrets: SecretSource): Record<string, PluginRoute> => {
  const wiring = { options, secrets };
  return { ...publicRoutes(wiring), ...privateRoutes(wiring) };
};
