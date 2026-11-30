import {
  definePluginRoute,
  pluginResponse,
  PluginRouteError,
  type PluginRoute,
  type RouteContext,
} from "emdash";
import type { PluginFormData } from "emdash/plugin";
import { ROUTE_PREFIX } from "../core/links.js";
import type { FormEntry } from "../core/subscribe-form.js";
import { turnstileVerifyUrl } from "../core/turnstile.js";
import { resolveMessages } from "../messages/index.js";
import type { ResolvedOptions } from "../options.js";
import { handleAdmin } from "./admin.js";
import { currentEnvironment, storeOf } from "./context.js";
import type { Environment } from "./environment.js";
import { exportCsv, handleExportDownload, handleImport } from "./export-handlers.js";
import { ensurePurgeScheduled } from "./hooks.js";
import { handleConfirm, handleUnsubscribe, type LinkOutcome } from "./link-handlers.js";
import { policyOf } from "./policy.js";
import { handleSubscribe } from "./subscribe-handler.js";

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
const configuredSecret = (environment: Environment): string => {
  if (!environment.ok) throw new PluginRouteError("UNAVAILABLE", environment.reason, 503);
  return environment.secret;
};

const absoluteUrl = (ctx: RouteContext, path: string): string =>
  ctx.site.url === "" ? new URL(path, ctx.request.url).href : ctx.url(path);

const linkDeps = (options: ResolvedOptions, ctx: RouteContext) => ({
  options,
  environment: currentEnvironment(),
  store: storeOf(ctx),
  now: new Date(),
  log: errorLog(ctx),
});

/** Public routes answer a plain HTML form, hence redirects; the cache header is the host's: `private, no-store`. */
const publicRoutes = (options: ResolvedOptions): Record<string, PluginRoute> => ({
  subscribe: definePluginRoute({
    public: true,
    methods: ["POST"],
    request: { body: "form-data" },
    response: "raw",
    handler: async (ctx) => {
      await ensurePurgeScheduled(ctx, options);
      return seeOther(
        await handleSubscribe(
          {
            options,
            environment: currentEnvironment(),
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
    handler: async (ctx) => linkResponse(await handleConfirm(linkDeps(options, ctx), textEntries(ctx.input))),
  }),
  unsubscribe: definePluginRoute({
    public: true,
    methods: ["POST"],
    request: { body: "form-data" },
    response: "raw",
    handler: async (ctx) => linkResponse(await handleUnsubscribe(linkDeps(options, ctx), textEntries(ctx.input))),
  }),
  "export-download": definePluginRoute({
    public: true,
    methods: ["GET"],
    request: { body: "none" },
    response: "raw",
    handler: async (ctx) => {
      const environment = currentEnvironment();
      if (!environment.ok) {
        ctx.log.error(`Waitlist export refused: ${environment.reason}`);
        return pluginResponse({ status: 503 });
      }
      const deps = { store: storeOf(ctx), secret: environment.secret, siteUrl: ctx.site.url, basePath: options.basePath };
      const csv = await handleExportDownload({ ...deps, now: new Date() }, ctx.input);
      return csv === null ? pluginResponse({ status: 403 }) : csvResponse(csv);
    },
  }),
});

const privateRoutes = (options: ResolvedOptions): Record<string, PluginRoute> => ({
  export: definePluginRoute({
    methods: ["GET"],
    request: { body: "none" },
    response: "raw",
    handler: async (ctx) =>
      csvResponse(
        await exportCsv({
          store: storeOf(ctx),
          secret: configuredSecret(currentEnvironment()),
          siteUrl: ctx.site.url,
          basePath: options.basePath,
        }),
      ),
  }),
  import: definePluginRoute({
    methods: ["POST"],
    request: { body: "json" },
    handler: async (ctx) => {
      const policy = policyOf(options, configuredSecret(currentEnvironment()));
      const outcome = await handleImport({ store: storeOf(ctx), policy, locales: options.locales }, ctx.input);
      if (!outcome.ok) throw new PluginRouteError("VALIDATION_ERROR", "Invalid import body", 400, { issues: outcome.issues });
      return { imported: outcome.imported, skipped: outcome.skipped };
    },
  }),
  admin: definePluginRoute({
    methods: ["POST"],
    request: { body: "json" },
    handler: async (ctx) => {
      await ensurePurgeScheduled(ctx, options);
      return handleAdmin(
        {
          store: storeOf(ctx),
          policy: policyOf(options, configuredSecret(currentEnvironment())),
          pendingTtlDays: options.pendingTtlDays,
          messages: resolveMessages(options.defaultLocale, options.messages),
          now: new Date(),
          downloadEndpoint: absoluteUrl(ctx, `${ROUTE_PREFIX}/export-download`),
        },
        ctx.input,
      );
    },
  }),
});

export const createRoutes = (options: ResolvedOptions): Record<string, PluginRoute> => ({
  ...publicRoutes(options),
  ...privateRoutes(options),
});
