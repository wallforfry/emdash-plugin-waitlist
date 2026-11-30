# emdash-plugin-waitlist: design

Status: approved, 2026-11-30.

## Intent

A production EmDash 1.6 site has a "notify me" waiting list: double opt-in,
hashed confirmation tokens, HMAC-signed unsubscribe links, purge of unconfirmed sign-ups after 7 days,
CSV export, an admin page. It is extracted into a public, generic npm package, published straight
away and used by its author's own sites, starting with the one it comes from.

Audience is the EmDash community, not just the author: English first for code, docs and default copy,
French shipped as a second locale.

## Goals

- `astro add`-able package `emdash-plugin-waitlist`, MIT, public repository `wallforfry/emdash-plugin-waitlist`.
- Exposes an Astro integration, an EmDash native plugin and a form component, configured from one
  options object.
- Same guarantees as the original: double opt-in, GET links never act (mail scanners), tokens stored
  hashed only, unsubscribe without login, unconfirmed data purged, no form JavaScript required
  (except Turnstile when enabled).
- Correct with several Node processes (no in-process serial queue).
- Options: locales and copy overrides, pending TTL, Turnstile on or off, reply-to and site name in the
  mail, public page path, return URL after sign-up.
- Tests: unit, storage integration against real EmDash SQLite, Playwright e2e on a fixture site.
- The originating site migrated onto the package with no regression.

## Non-goals (v1)

- Newsletter sending, segments, campaigns. This is a list, export is the hand-off.
- Rate limiting beyond Turnstile and a honeypot.
- Sandboxed / registry distribution (Cloudflare Worker Loader). Native plugin via npm only.
- A custom site layout around the injected pages (pages are self-contained, themable by CSS variables).
- Keeping unsubscribe links already sent by the original implementation valid (no second verifier).

## Anti-goals

- Anything specific to one site in the package: names, copy, colours, env var names, collection names.
- Workarounds for EmDash defects shipped to every user: lazy `applySeed`, `getDb()` on public routes,
  `withEmDashRuntime` for mail, serial queue for uniqueness, content-policy guards.
- A GET request that changes state.
- Secrets in `astro.config` options.

## Constraints (verified in emdash 1.6.0 sources)

- Native plugin: descriptor `{ id, version, format: "native", entrypoint, options }` in
  `emdash({ plugins })`; the entrypoint exports `createPlugin(options)` returning `definePlugin(...)`
  (`astro/integration/virtual-modules.ts:267-309`, `plugins/define-plugin.ts:36-40`).
- Plugin routes live at `/_emdash/api/plugins/<id>/<path>`. `public: true` skips auth and the
  `X-EmDash-Request` header; non-GET still passes the Origin CSRF check, which a same-origin form
  satisfies (`astro/middleware/auth.ts:236-245`, `api/csrf.ts:31-59`). `request.body: "form-data"` exists.
- Raw responses may not be HTML/CSS/JS/SVG/XML and carry a sandbox CSP; same-origin redirects are
  allowed on public routes (`plugins/route-wire.ts:27-40, 246-271`). Hence pages come from Astro.
- Plugins cannot inject Astro routes; an Astro integration with `injectRoute` is required.
- Plugins cannot create content collections. Plugin storage: `storage: { name: { indexes, uniqueIndexes } }`,
  with `compareAndSet(id, null, data)` = atomic insert-if-absent and revision-checked update, and
  `compareAndDelete(id, revision)` = revision-checked delete
  (`database/repositories/plugin-storage.ts:203-296`).
- `ctx.email.send({ to, replyTo, subject, text, html })` exists with capability `email:send` and a
  configured provider (built-in SMTP or console in dev) (`plugins/context.ts:1870-1901`). No `from`:
  the sender is EmDash's configured one (`EMAIL_SMTP_FROM`).
- `ctx.requestMeta.ip` is trusted only on Cloudflare or via `EMDASH_TRUSTED_PROXY_HEADERS`
  (`plugins/request-meta.ts:95-140`).
- Private routes accept EmDash API tokens with scope `admin`, without the CSRF header
  (`plugins/http-route-dispatch.ts:50-79`).
- `ctx.cron.schedule(name, { schedule })` and `ctx.cron.list()`, plus a `cron` hook.

## Approaches considered

- **A. Plugin owns data and actions; the Astro integration only renders pages and the form.** Chosen.
  Atomic uniqueness through plugin storage; no content to guard; immediate deletion; no runtime
  workarounds. Cost: subscribers leave the content screen (shown on the plugin admin page instead), and
  the originating site migrates its data once and loses its old unsubscribe links.
- B. Faithful port: content collection declared by the site's seed, injected Astro API routes, plugin
  for guards, cron and admin. Zero migration for the originating site, but every user inherits the workarounds and a
  single-process limit. Rejected.
- C. Astro routes over plugin storage. Rejected: plugin storage is not reachable outside plugin context
  through a public API.

## Design decided

### Package shape

```js
// astro.config.mjs
import emdash from "emdash/astro";
import waitlist from "emdash-plugin-waitlist";

const list = waitlist({ siteName: "Acme", locales: ["en", "fr"], defaultLocale: "en" });

export default defineConfig({
  integrations: [emdash({ plugins: [list.plugin] }), list],
});
```

- Default export `waitlist(options)` returns the Astro integration with a `plugin` property holding the
  EmDash descriptor: one options object, one source of truth.
- `astro add emdash-plugin-waitlist` adds the integration; the README documents the `plugins` line. In
  `astro:config:setup` the integration fails the build when the plugin descriptor is not registered in
  emdash (missing input is a failure, never a silent no-op), whichever of the two integrations comes first.
- Exports: `.` (integration, types), `./plugin` (native entrypoint `createPlugin`),
  `./WaitlistForm.astro` (component), internal page modules for `injectRoute`.
- Plugin id `waitlist`, storage collection `subscribers`.
- Peer dependencies: `astro` `^7.3.0`, `emdash` `~1.6.0`, `zod` `^4.6.0`. No runtime dependency of its own.

### Options (validated once, at config time, by a schema)

| Option | Default | Notes |
| --- | --- | --- |
| `siteName` | required | Used in mail and pages |
| `locales` | `["en"]` | Subset of shipped `en`, `fr` |
| `defaultLocale` | first of `locales` | |
| `messages` | `{}` | Per-locale partial overrides of any string |
| `pendingTtlDays` | `7` | Integer from 1 to 90. Unconfirmed sign-ups purged after, confirmation refused after |
| `turnstile` | off | `{ siteKey }`; secret from env `TURNSTILE_SECRET_KEY` |
| `replyTo` | none | Sender itself is EmDash's SMTP config |
| `basePath` | `/waitlist` | Injected pages: `<basePath>/confirm`, `/unsubscribe`, `/done`. Slash-separated segments of `A-Z a-z 0-9 . _ ~ -`, none made of dots alone, no trailing slash |
| `stylesheet` | none | Same-origin absolute path of printable ASCII, linked by the injected pages after their default styles |
| `purgeSchedule` | `"17 3 * * *"` | Five-field cron expression. Reconciled on install, activate, every sign-up and every admin visit: the purge task is (re)scheduled when absent or on another schedule |

An `email.body` override must contain `{confirmUrl}` and `{unsubscribeUrl}`; validation names the
locale and the missing placeholder otherwise.

Secrets only from env, read at request time: `WAITLIST_SECRET` (at least 32 chars, required),
`TURNSTILE_SECRET_KEY` (when Turnstile is on). No build-time check. Missing or short secret: every
refused request logs the reason; subscribe answers "unavailable", confirm and unsubscribe answer `503`,
the export download answers `503`.

### Data

Document id: base64url HMAC-SHA256 of the normalised e-mail (trim, lowercase), key derived by HKDF from
`WAITLIST_SECRET` with info `emdash-plugin-waitlist/id/v1`. Deterministic, so uniqueness is enforced by
the storage primary key; the id does not reveal the address.

```ts
type Subscriber = Readonly<{
  email: string;
  locale: string;
  status: "pending" | "confirmed";
  createdAt: string;          // ISO, refreshed on re-subscribe while pending
  confirmedAt: string | null;
  confirmTokenHash: string | null; // sha256 hex of a 32-byte random token, kept after confirmation
}>;
```

Indexes: `status`, `createdAt`, `confirmTokenHash`, `["status", "createdAt"]`. The hash is kept after
confirmation so that a second click on the link still resolves to `confirmed`; imported subscribers have
none.

Rotating `WAITLIST_SECRET` changes every id and invalidates every unsubscribe link: documented as
"do not rotate without migrating"; no dual-key path in v1.

### Flows

All actions are public plugin routes answering `303` to a same-origin page. Feedback travels in the
query string (PRG).

1. **Subscribe** `POST .../subscribe` (form-data: `email`, `consent`, `locale`, `returnTo`,
   `cf-turnstile-response`, honeypot field). Validate (e-mail at most 254 chars, consent `on`, locale in
   `locales`, `returnTo` a same-origin path), honeypot, Turnstile (5 s timeout, fail closed). Then:
   - absent: insert-if-absent as pending, send mail;
   - pending, last mail less than 10 minutes ago: no write, no mail, same success answer (cooldown
     against mail-bombing an address, mainly when Turnstile is off);
   - pending otherwise: revision-checked update with a new token and `createdAt`, send mail;
   - confirmed: no write, no mail, same success answer (no enumeration).
   Redirect to `returnTo?waitlist=ok` or `?waitlist=error&field=<email|consent|captcha|unavailable>`.
   A filled honeypot answers `303` to `/?waitlist=ok` with no write. A failed mail answers
   "unavailable" and removes the pending document it wrote (revision-checked), so a retry inside the
   cooldown mails again. Turnstile on without `TURNSTILE_SECRET_KEY` answers "unavailable".
2. **Mail**: text body in the subscriber's locale with confirm and unsubscribe links to the injected
   pages (`<site>/<basePath>/confirm?t=...`, `/unsubscribe?t=...`). Site URL from EmDash's site config.
3. **Confirm**: GET page renders a single POST button to `.../confirm`; the route looks the token hash
   up, refuses past `pendingTtlDays`, sets confirmed (idempotent, the hash stays), redirects to
   `<basePath>/done?r=confirmed|invalid|expired&l=<locale>`.
4. **Unsubscribe**: token `id.HMAC(id)` (HKDF info `emdash-plugin-waitlist/unsubscribe/v1`, constant-time
   compare). GET page with POST button; the route deletes the document immediately (no trash), redirects
   to `done?r=unsubscribed|invalid`. Deleting an absent document still answers `unsubscribed`.
5. **Purge**: cron deletes pending documents older than `pendingTtlDays`, scheduled as described for
   `purgeSchedule`. It re-reads each listed document, re-checks status and age, and deletes it with a
   revision-checked `compareAndDelete`, so a confirmation or re-subscribe landing meanwhile survives.

### Admin (Block Kit, route `admin`)

Counts (confirmed, pending), a table of every subscriber whatever the status (e-mail, status, dates),
newest first, 25 per page; a stale cursor falls back to the first page with a notice. Delete one
subscriber (with confirm, for erasure requests), "purge now", "download CSV".

### Export and import

- `GET .../export`, private, EmDash API token with scope `admin`: CSV `email,locale,createdAt,confirmedAt,unsubscribeUrl`,
  confirmed only, cells starting with `=`, `+`, `-`, `@`, a tab or a carriage return neutralised.
- Browser download from the admin page: page load issues a URL to the public route `export-download`
  with `exp` and an HMAC `sig` (5-minute expiry), since a plain link cannot carry the CSRF header. A bad
  or expired signature answers `403`.
- `POST .../import`, private, API token: JSON array of at most 1000 `{ email, locale, createdAt, confirmedAt }`,
  imported as confirmed, insert-if-absent, report `{ imported, skipped }`. The whole body is validated
  first: any invalid row answers `400` with the issues and imports nothing. An existing address, whatever
  its status, is skipped. Generic (other list providers) and the path for migrating an existing list.

### Pages and form

- `WaitlistForm.astro` props: `locale`, `returnTo` (defaults to current path plus `#waitlist`),
  `class`. Semantic markup, class hooks, no imposed styles; shows feedback from the query string;
  Turnstile widget and its small enable-on-callback script only when enabled; the script also
  re-enables the button after 10 s or on a widget or script error, so the server stays the judge.
- Injected pages: minimal self-contained HTML, `noindex`, `Cache-Control: no-store`,
  `Referrer-Policy: same-origin` as a header and a `<meta name="referrer">` (`no-referrer` makes the
  browser post `Origin: null`, which EmDash's CSRF check rejects), styled through CSS custom properties
  a site can override in the `stylesheet` option.

### Repository and tooling

pnpm, TypeScript strict, ESLint, Vitest, Playwright, GitHub Actions CI (lint, types, unit, e2e).
English Conventional Commits with commitlint. A fixture Astro + EmDash site under `fixtures/site` for
e2e (Turnstile siteverify stub, mails read from EmDash's dev console endpoint). Nothing is pushed or
published on npm without the author's explicit go-ahead.

### Porting from the original implementation

Pure modules carry over generalised: validation, tokens, CSV, Turnstile verification, mail building,
page rendering. Test cases carry over with them (132 unit, 13 e2e today), minus those for removed
mechanisms (trash, guards, lazy seed, serial queue, migration from the older store).

### Migrating an existing list

Documented in the README: run the package beside the old flow until pending sign-ups have had
`pendingTtlDays` to confirm, then import confirmed subscribers through `import` with an API token, check
the counts, and remove the old code.

### Facts settled during review

- `plugin:install` fires on first boot for config-declared plugins, so the cron gets scheduled
  (`emdash-runtime.ts:1727-1802`). Install and activate run once per database, hence the reconcile of
  `purgeSchedule` on later requests.
- Storage supports range filters and `count`: purge and admin counts need no raw SQL
  (`plugins/types.ts:152`, `plugin-storage.ts:409,580`).
- Raw CSV with `content-disposition` passes (`plugins/route-wire.ts:18,27-43`); Block Kit has a `link`
  element for the signed download.
- `ctx.site.url` is `""` when unset: subscribe then answers "unavailable" instead of mailing relative
  links.
- Plugin options cross into a virtual module through `JSON.stringify`: options, `messages` included,
  must stay plain JSON (no functions).

## Left to the builder

- Module layout and names inside the package, as long as the pure core stays free of `emdash` imports
  and is unit-testable.
- How the integration detects the plugin registration in `astro:config:setup`.
- Exact Block Kit blocks, pagination size, and copy wording in both locales.
- How the fixture site boots for e2e (seed, dev bypass), reusing the original harness where it fits.
