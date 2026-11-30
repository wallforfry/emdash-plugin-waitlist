# emdash-plugin-waitlist

A double opt-in waiting list for [EmDash](https://emdashcms.com) sites. It ships as one package: an Astro
integration, a native EmDash plugin, a sign-up form component, the confirmation and unsubscribe pages, and
an admin page.

A visitor enters an address and ticks a consent box. The plugin sends a confirmation e-mail, and the address
joins the list only when the visitor opens the link and confirms.

- Nobody is subscribed by someone else's typing: an address stays pending until its owner confirms.
- Opening a link never changes anything. The confirm and unsubscribe pages ask for one click, so mail
  scanners that prefetch links do not confirm or unsubscribe anyone.
- Every e-mail carries an unsubscribe link, and so does every row of the CSV export.
- Unconfirmed sign-ups are deleted after a delay you choose.
- The form answers the same way whether or not an address is already on the list.

## Requirements

- EmDash 1.6 (`~1.6.0`) and Astro 7 (`^7.3.0`), with `zod` as a peer dependency.
- Node 22.23.4 or later.
- An e-mail provider configured in EmDash. Without one, sign-ups answer "unavailable".
- The public site URL, set as described in [Site URL](#site-url). Confirmation links are absolute, so without it sign-ups answer "unavailable".
- Native plugins only: this package is not a sandboxed plugin and does not run on the Cloudflare sandbox.

## Install

```sh
pnpm astro add emdash-plugin-waitlist
pnpm add zod   # peer dependency, if your package manager does not install it
```

`astro add` inserts a bare `waitlist()` call into `astro.config.mjs`. That call throws, because `siteName`
is required: replace it with the configuration below. This is a complete `astro.config.mjs` for a Node
server. `emdash()` and the waitlist integration must both be present, in either order.

```js
import node from "@astrojs/node";
import react from "@astrojs/react";
import { defineConfig } from "astro/config";
import emdash, { local } from "emdash/astro";
import { sqlite } from "emdash/db";
import waitlist from "emdash-plugin-waitlist";

const list = waitlist({ siteName: "My site" });

export default defineConfig({
  output: "server",
  adapter: node({ mode: "standalone" }),
  integrations: [
    react(),
    emdash({
      database: sqlite({ url: "file:./data/site.db" }),
      storage: local({ directory: "./data/uploads", baseUrl: "/_emdash/api/media/file" }),
      plugins: [list.plugin],
    }),
    list,
  ],
});
```

Database, storage and adapter are EmDash's own choices: see the EmDash documentation for the other options.
`list.plugin` must be passed to `emdash({ plugins })`; the build fails with an error naming that line until it
is.

## Environment variables

| Variable | Needed | Purpose |
| --- | --- | --- |
| `WAITLIST_SECRET` | always | At least 32 characters. Derives subscriber ids and signs unsubscribe and export links. |
| `EMDASH_SITE_URL` | unless `siteUrl` is set or EmDash has a stored Site URL | Public origin of the site, such as `https://example.com`. See [Site URL](#site-url). |
| `TURNSTILE_SECRET_KEY` | when `turnstile` is on | Secret key of the Cloudflare Turnstile widget. |
| `EMDASH_TRUSTED_PROXY_HEADERS` | off Cloudflare, with Turnstile | Comma-separated header names EmDash reads the visitor IP from, such as `x-real-ip`. |

Generate a secret with:

```sh
openssl rand -base64 48
```

The variables are read from the process environment at request time, so set them where the server runs. When
`WAITLIST_SECRET` is missing or too short, the form answers "unavailable", the confirm and unsubscribe
actions and the admin CSV download answer HTTP 503, and the reason is logged.

Off Cloudflare, EmDash sees the address of your reverse proxy unless you declare which header carries the
client address. Without `EMDASH_TRUSTED_PROXY_HEADERS`, Turnstile verifies the proxy's address instead of the
visitor's.

### Site URL

Confirmation and unsubscribe links are absolute, and EmDash tells the plugin the site URL from one of these
sources, in this order:

1. the `siteUrl` option of `emdash()` in `astro.config.mjs`, for example `emdash({ siteUrl: "https://example.com", ... })`;
2. the `EMDASH_SITE_URL` environment variable, or `SITE_URL` if it is not set;
3. the Site URL setting stored by EmDash. The EmDash setup wizard stores one when none is stored yet: the
   configured URL if there is one, otherwise the origin the wizard was opened on, which EmDash accepts only in
   development on a loopback host and on Cloudflare Workers. Elsewhere, setup refuses to run without one of
   the first two.

The first two take an origin only (no path) with the `http` or `https` scheme. For the stored setting, EmDash
accepts `https`, and `http` on loopback hosts only. The sample above sets neither of the first two: it relies
on the stored setting, so in production export `EMDASH_SITE_URL=https://example.com` where the server runs.

## Options

Passed to `waitlist({...})`. Unknown options are rejected, and every invalid field is listed in one error.
Options must be plain JSON: no functions.

| Option | Type | Default | Notes |
| --- | --- | --- | --- |
| `siteName` | `string` | required | Shown in the consent text, the e-mail and the pages. Not empty. |
| `locales` | `("en" \| "fr")[]` | `["en"]` | Languages served. At least one. |
| `defaultLocale` | `"en" \| "fr"` | first of `locales` | Must be in `locales`. Used when a form or a link names a language the site does not serve. |
| `messages` | `{ en?, fr? }` | `{}` | Per-key copy overrides. See [Copy and locales](#copy-and-locales). |
| `pendingTtlDays` | `number` | `7` | Integer from 1 to 90. How long a confirmation link is valid and a pending sign-up is kept. |
| `turnstile` | `false \| { siteKey: string }` | `false` | Cloudflare Turnstile on the form. Needs `TURNSTILE_SECRET_KEY`. |
| `replyTo` | `string` | none | Reply-To of the confirmation e-mail. A valid address. |
| `basePath` | `string` | `"/waitlist"` | Where the pages are mounted. Slash-separated segments of letters, digits and `. _ ~ -`, no trailing slash, no segment made of dots only. |
| `stylesheet` | `string` | none | Same-origin absolute path of a stylesheet the pages load, such as `/waitlist.css`. |
| `purgeSchedule` | `string` | `"17 3 * * *"` | Five-field cron expression of the purge of expired pending sign-ups. A changed schedule takes effect on the next sign-up or admin page visit. |

## The form

```astro
---
import WaitlistForm from "emdash-plugin-waitlist/WaitlistForm.astro";
export const prerender = false;
---

<WaitlistForm locale="en" returnTo="/launch" class="my-form" />
```

| Prop | Default | Notes |
| --- | --- | --- |
| `locale` | `defaultLocale` | Language of the form, the e-mail and the pages the visitor lands on. A language the site does not serve falls back to the default. |
| `returnTo` | current path plus `#waitlist` | Same-origin path the visitor comes back to. An omitted value gives the current path plus `#waitlist`; an unsafe value (not a same-origin path) gives `/`. |
| `class` | none | Added to the form's wrapper. |

- The host page must render on demand (`export const prerender = false`). The result of a sign-up comes back
  in the query string and the form reads it at render time, so on a prerendered page the visitor never sees
  the success or error message.
- Use one form per page: the wrapper has a fixed `id="waitlist"`, which the redirect targets.
- The markup is plain and carries no styles. Class hooks: `waitlist`, `waitlist-form`, `waitlist-field`,
  `waitlist-label`, `waitlist-email`, `waitlist-consent`, `waitlist-submit`, `waitlist-success`,
  `waitlist-error`, `waitlist-captcha`.
- The form works without JavaScript and carries a hidden honeypot field. With Turnstile on, a small inline
  script keeps the button disabled until the widget answers, and enables it again if the widget cannot load.

## Pages

Mounted under `basePath` (default `/waitlist`), rendered on demand.

| Path | Purpose |
| --- | --- |
| `/waitlist/confirm?t=...&l=...` | Linked from the confirmation e-mail. Shows a button that posts the token to confirm. |
| `/waitlist/unsubscribe?t=...&l=...` | Linked from the e-mail and from the CSV. Shows a button that posts the token to unsubscribe. |
| `/waitlist/done?r=...&l=...` | Announces the result: confirmed, unsubscribed, expired or invalid. |

A GET request never confirms or unsubscribes anyone: the action happens on the POST behind the button. The
pages are `noindex`, `no-store`, and send `Referrer-Policy: same-origin`.

The form posts to `/_emdash/api/plugins/waitlist/subscribe` and the answer is a 303 redirect back to it.

## Styling

The pages define these custom properties on `:root`, at zero specificity. Override them in the stylesheet
named by the `stylesheet` option, which loads after the built-in styles.

| Property | Light default | Dark default |
| --- | --- | --- |
| `--waitlist-bg` | `#ffffff` | `#141414` |
| `--waitlist-fg` | `#1c1c1c` | `#ececec` |
| `--waitlist-muted` | `#5a5a5a` | `#a6a6a6` |
| `--waitlist-accent` | `#1c1c1c` | `#ececec` |
| `--waitlist-accent-fg` | `#ffffff` | `#141414` |
| `--waitlist-radius` | `8px` | same |
| `--waitlist-font` | `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif` | same |

The dark values apply under `prefers-color-scheme: dark`. The pages use the classes `waitlist-page`,
`waitlist-lead`, `waitlist-message` and `waitlist-button`.

```css
/* public/waitlist.css */
:root {
  --waitlist-accent: #0b5fff;
  --waitlist-accent-fg: #ffffff;
}
```

The form component is not styled by the package: style it through the class hooks above.

## Copy and locales

Two locales ship: `en` and `fr`. Every string, including the e-mail and the admin page, has a key, and
`messages` overrides any of them per locale:

```js
waitlist({
  siteName: "My site",
  messages: {
    en: {
      "form.submit": "Count me in",
      "form.consent": "Write to me about {siteName}. I can unsubscribe at any time.",
    },
  },
});
```

Keys: `form.emailLabel`, `form.emailPlaceholder`, `form.consent`, `form.submit`, `form.success`,
`form.error.email`, `form.error.consent`, `form.error.captcha`, `form.error.unavailable`, `email.subject`,
`email.body`, `confirm.title`, `confirm.lead`, `confirm.button`, `unsubscribe.title`, `unsubscribe.lead`,
`unsubscribe.button`, `done.confirmed`, `done.unsubscribed`, `done.expired`, `done.invalid`, `done.back`, and
the admin keys `admin.title`, `admin.confirmed`, `admin.pending`, `admin.purge`, `admin.purged`,
`admin.download`, `admin.delete`, `admin.deleted`, `admin.missing`, `admin.cancel`, `admin.deleteConfirm`,
`admin.purgeConfirm`, `admin.downloadHint`, `admin.staleCursor`, `admin.status`, `admin.empty`, `admin.email`,
`admin.locale`, `admin.createdAt`, `admin.confirmedAt`. An unknown key is rejected.

Placeholders, written `{name}`:

- `{siteName}`: form, e-mail and page copy.
- `{days}`: `email.body` and `admin.purgeConfirm`, the value of `pendingTtlDays`.
- `{confirmUrl}` and `{unsubscribeUrl}`: `email.body` only.
- `{email}`: `admin.deleteConfirm`. `{count}`: `admin.purged`. `{minutes}`: `admin.downloadHint`.

An unknown placeholder is left as written. An `email.body` override must keep `{confirmUrl}` and
`{unsubscribeUrl}`: without the first nobody can confirm, without the second the message has no way out. An
override missing either fails the build with an error naming the locale and the missing placeholder.

The admin page is shown in `defaultLocale`.

## Admin page

The plugin adds a "Waiting list" page to the EmDash admin. It shows the confirmed and pending counts and the
subscribers, newest sign-up first, 25 per page. An administrator can delete one subscriber, purge the expired
pending sign-ups right away, and download the CSV through a link valid for five minutes.

## Export and import

Both routes are private: they need an EmDash API token with the admin scope.

### Export

```sh
curl -H "Authorization: Bearer <EmDash API token with admin scope>" \
  https://example.com/_emdash/api/plugins/waitlist/export -o waitlist.csv
```

The CSV lists the confirmed subscribers, oldest sign-up first, with a CRLF after every row:

| Column | Content |
| --- | --- |
| `email` | Normalised address. |
| `locale` | `en` or `fr`. |
| `createdAt` | ISO 8601 UTC instant of the sign-up. |
| `confirmedAt` | ISO 8601 UTC instant of the confirmation. |
| `unsubscribeUrl` | Absolute link to that subscriber's unsubscribe page. |

A cell starting with `=`, `+`, `-`, `@`, a tab or a carriage return is prefixed with `'`, so a spreadsheet
does not run it as a formula.

### Import

`POST /_emdash/api/plugins/waitlist/import` takes a JSON array of confirmed subscribers:

```json
[
  {
    "email": "reader@example.com",
    "locale": "en",
    "createdAt": "2025-03-02T09:15:00Z",
    "confirmedAt": "2025-03-02T09:21:00Z"
  }
]
```

- At most 1000 rows per request: split a larger list.
- `locale` must be one of your `locales`. Both instants are ISO 8601 with a `Z` or an offset, and
  `confirmedAt` must not precede `createdAt`.
- The whole body is validated first: one invalid row imports nothing, and the answer is a 400 listing the
  issues.
- An address already on the list, pending or confirmed, is skipped and never overwritten.
- EmDash wraps the answer: `{ "success": true, "data": { "imported": 12, "skipped": 3 } }`. An invalid body
  gives a 400 with `{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "Invalid import body", "details": { "issues": [...] } } }`.

```sh
curl -X POST -H "Authorization: Bearer <EmDash API token with admin scope>" \
  -H "Content-Type: application/json" --data @subscribers.json \
  https://example.com/_emdash/api/plugins/waitlist/import
```

Only import addresses whose owners already gave a double opt-in consent. See
[docs/migrating.md](docs/migrating.md).

## Data and privacy

The plugin stores one document per subscriber, in EmDash's plugin storage:

- the normalised e-mail address;
- the locale chosen at sign-up;
- the status, pending or confirmed;
- the sign-up instant, refreshed whenever a new confirmation e-mail goes out while the address is pending;
- the confirmation instant, once confirmed;
- the SHA-256 hash of the confirmation token, never the token itself.

No IP address or user agent is stored. The document id is an HMAC of the address under a key derived from
`WAITLIST_SECRET`: one address always maps to one id, and the id does not reveal the address. When Turnstile
is on, Cloudflare receives the visitor's IP address and the widget token.

Data is deleted:

- immediately, when the subscriber uses their unsubscribe link: the whole document goes;
- for a pending sign-up, after `pendingTtlDays`, by the purge (`purgeSchedule`, 03:17 every night by
  default). The purge needs EmDash cron: without it the plugin logs a warning, and the purge button of the
  admin page does the job. Every sign-up and admin page visit checks the scheduled task and reschedules it
  when it is missing or when `purgeSchedule` changed;
- on demand, by an administrator, from the admin page.

A visitor who signs up again within ten minutes of the previous attempt gets no new e-mail, and an address
that is already confirmed gets none. A sign-up whose confirmation e-mail fails to send is withdrawn, so
trying again sends one. The answer does not show either case.

## Rotating `WAITLIST_SECRET`

Do not rotate `WAITLIST_SECRET` on a live list. The secret derives every subscriber id and signs every
unsubscribe link. Changing it changes every id: all the unsubscribe links already sent, in e-mails and in
exported CSVs, stop working, and the subscribers already stored can no longer be found by their address, so
a returning address is stored again beside the old document.

## Limits and non-goals

- EmDash 1.6 only (`~1.6.0`) and Astro 7. Another EmDash minor needs a new release of this package.
- Native plugins only: no sandboxed or Cloudflare sandbox build.
- Two locales, `en` and `fr`.
- Import is capped at 1000 rows per request.
- The package collects addresses and sends the confirmation e-mail, as plain text. It does not send
  newsletters or campaigns: take the CSV to the tool that does.

## Development

```sh
pnpm install
pnpm test        # unit and integration tests
pnpm test:e2e    # Playwright against fixtures/site
pnpm build       # tsc, then copies the .astro files into dist
```

`pnpm lint` runs ESLint and `pnpm typecheck` runs `tsc --noEmit`. `fixtures/site` is a working EmDash and
Astro site that uses the package.

Releases are published to npm from CI when a version tag is pushed: see [RELEASING.md](RELEASING.md).

## License

[MIT](LICENSE)
