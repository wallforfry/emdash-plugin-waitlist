import { z } from "zod";
import { subscribersCsv } from "../core/csv.js";
import { normalizeEmail } from "../core/email-address.js";
import { pageLink } from "../core/links.js";
import { offeredLocale } from "../core/locales.js";
import { formSource, sourcesOf } from "../core/sources.js";
import type { Subscriber, SubscriberStore } from "../core/store.js";
import { importConfirmed, listConfirmed, type ImportRow, type Policy } from "../core/subscribers.js";
import { unsubscribeToken, verifyExport } from "../core/tokens.js";

export const IMPORT_MAX_ROWS = 1000;

export type ExportDeps = Readonly<{ store: SubscriberStore; secret: string; siteUrl: string; basePath: string }>;

type Entry = Readonly<{ id: string; data: Subscriber }>;

const allConfirmed = async (store: SubscriberStore, cursor?: string): Promise<readonly Entry[]> => {
  const page = await listConfirmed(store, cursor);
  return page.cursor === undefined ? page.items : [...page.items, ...(await allConfirmed(store, page.cursor))];
};

/** Every confirmed subscriber, each with a working unsubscribe link. */
export const exportCsv = async (deps: ExportDeps): Promise<string> =>
  subscribersCsv(
    (await allConfirmed(deps.store)).map(({ id, data }) => ({
      email: data.email,
      locale: data.locale,
      createdAt: data.createdAt,
      confirmedAt: data.confirmedAt ?? "",
      unsubscribeUrl: pageLink({
        siteUrl: deps.siteUrl,
        basePath: deps.basePath,
        page: "unsubscribe",
        token: unsubscribeToken(deps.secret, id),
        locale: data.locale,
      }),
      sources: sourcesOf(data).join(" "),
    })),
  );

const EXPIRY = /^\d{1,15}$/;

/** The CSV when `exp` and `sig` form a valid, unexpired signature, otherwise null. */
export const handleExportDownload = async (
  deps: ExportDeps & Readonly<{ now: Date }>,
  query: Readonly<Record<string, string | readonly string[]>>,
): Promise<string | null> => {
  const { exp, sig } = query;
  if (typeof exp !== "string" || typeof sig !== "string" || !EXPIRY.test(exp)) return null;
  return verifyExport(deps.secret, Number(exp), sig, deps.now.getTime()) ? exportCsv(deps) : null;
};

const isoInstant = z.iso.datetime({ offset: true }).transform((value) => new Date(value).toISOString());

const SOURCE_RULE = "must be at most 64 lowercase letters, digits, _ or -, starting with a letter or a digit";

const importSchema = (locales: readonly string[]) =>
  z
    .array(
      z
        .object({
          email: z.string().transform((value, ctx) => {
            const email = normalizeEmail(value);
            if (email === null) ctx.addIssue({ code: "custom", message: "must be a valid email address" });
            return email ?? z.NEVER;
          }),
          locale: z.string().transform((value, ctx) => {
            const locale = offeredLocale(value, { locales });
            if (locale === undefined) ctx.addIssue({ code: "custom", message: `must be one of ${locales.join(", ")}` });
            return locale ?? z.NEVER;
          }),
          createdAt: isoInstant,
          confirmedAt: isoInstant,
          sources: z
            .array(z.string().refine((value) => formSource(value) === value, SOURCE_RULE))
            .min(1)
            .transform((sources) => [...new Set(sources)])
            .optional(),
        })
        .refine((row) => row.confirmedAt >= row.createdAt, {
          path: ["confirmedAt"],
          message: "must not be before createdAt",
        }),
    )
    .max(IMPORT_MAX_ROWS);

export type ImportDeps = Readonly<{ store: SubscriberStore; policy: Policy; locales: readonly string[] }>;

export type ImportOutcome = Readonly<
  { ok: true; imported: number; skipped: number } | { ok: false; issues: readonly z.core.$ZodIssue[] }
>;

/** Validates the whole body first, so an invalid row imports nothing. */
export const handleImport = async (deps: ImportDeps, body: unknown): Promise<ImportOutcome> => {
  const parsed = importSchema(deps.locales).safeParse(body);
  if (!parsed.success) return { ok: false, issues: parsed.error.issues };
  const rows: readonly ImportRow[] = parsed.data.map(({ sources, ...row }) =>
    sources === undefined ? row : { ...row, sources },
  );
  return { ok: true, ...(await importConfirmed(deps.store, deps.policy, rows)) };
};
