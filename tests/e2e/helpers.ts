import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { ROUTE_PREFIX } from "../../src/core/links.js";
import { TURNSTILE_SCRIPT_URL } from "../../src/astro/form-model.js";

export const ROUTES = {
  subscribe: `${ROUTE_PREFIX}/subscribe`,
  confirm: `${ROUTE_PREFIX}/confirm`,
  unsubscribe: `${ROUTE_PREFIX}/unsubscribe`,
  export: `${ROUTE_PREFIX}/export`,
  exportDownload: `${ROUTE_PREFIX}/export-download`,
  import: `${ROUTE_PREFIX}/import`,
  admin: `${ROUTE_PREFIX}/admin`,
} as const;

export const ADMIN_PAGE = "/_emdash/admin/plugins/waitlist/";

/** EmDash refuses a state-changing API call from a script without this header. */
export const EMDASH_REQUEST = { "x-emdash-request": "1" } as const;

/** Unique per project, worker and repetition: the tests of one project share the server's database. */
export const address = (name: string): string => {
  const { project, workerIndex, repeatEachIndex } = test.info();
  return `${name}-${project.name}-${workerIndex}-${repeatEachIndex}@example.com`;
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;

/** Opens an administrator session in `request`; `global-setup.ts` has finished EmDash's setup. */
export const openAdminSession = async (request: APIRequestContext): Promise<void> => {
  expect((await request.get("/_emdash/api/auth/dev-bypass")).ok()).toBe(true);
};

export type Mail = Readonly<{ subject: string; text: string }>;

/** In development, EmDash's console provider keeps every mail sent; reading them takes an admin session. */
export const mailsTo = async (request: APIRequestContext, email: string): Promise<readonly Mail[]> => {
  await openAdminSession(request);
  const body: unknown = await (await request.get("/_emdash/api/dev/emails")).json();
  const items = isRecord(body) && isRecord(body["data"]) ? body["data"]["items"] : undefined;
  return (Array.isArray(items) ? items : []).flatMap((item: unknown) => {
    const message = isRecord(item) ? item["message"] : undefined;
    if (!isRecord(message) || message["to"] !== email) return [];
    const { subject, text } = message;
    return typeof subject === "string" && typeof text === "string" ? [{ subject, text }] : [];
  });
};

export type MailLinks = Readonly<{ confirm: string; unsubscribe: string }>;

/** The confirm and unsubscribe links of the only mail sent to `email`. */
export const linksOfOnlyMail = async (request: APIRequestContext, email: string): Promise<MailLinks> => {
  const mails = await mailsTo(request, email);
  expect(mails).toHaveLength(1);
  const links = mails[0]?.text.match(/https?:\/\/\S+/g) ?? [];
  const confirm = links.find((link) => new URL(link).pathname === "/waitlist/confirm");
  const unsubscribe = links.find((link) => new URL(link).pathname === "/waitlist/unsubscribe");
  if (confirm === undefined || unsubscribe === undefined) throw new Error(`Links missing from ${links.join(" ")}`);
  return { confirm, unsubscribe };
};

/** The export through the administrator session of `request`. */
export const exportedCsv = async (request: APIRequestContext): Promise<string> => {
  await openAdminSession(request);
  const response = await request.get(ROUTES.export, { headers: EMDASH_REQUEST });
  expect(response.status()).toBe(200);
  return response.text();
};

export const csvRow = (csv: string, email: string): string | undefined =>
  csv.split("\r\n").find((line) => line.startsWith(`${email},`));

/** Replaces the widget script: each widget gets its hidden token field and calls its callback, as after a solved challenge. */
export const stubTurnstile = (page: Page, token: string) =>
  page.route(TURNSTILE_SCRIPT_URL, (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `for (const widget of document.querySelectorAll(".cf-turnstile")) {
        const field = document.createElement("input");
        field.type = "hidden";
        field.name = "cf-turnstile-response";
        field.value = ${JSON.stringify(token)};
        widget.append(field);
        window[widget.dataset.callback]?.();
      }`,
    }),
  );
