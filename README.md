# emdash-plugin-waitlist

A double opt-in waiting list for [EmDash](https://emdashcms.com) sites. It ships as one package: an Astro
integration, a native EmDash plugin, a form block for the editor, a sign-up form component, the confirmation and
unsubscribe pages, and an admin page.

You install it once in `astro.config.mjs`. Everything after that happens in the EmDash admin, the way a
WordPress plugin is set up: the site name, the languages, the texts, Turnstile, and an editor places the form
in any page from the rich-text editor.

A visitor enters an address and ticks a consent box. The plugin sends a confirmation email, and the address
joins the list only when the visitor opens the link and confirms.

- Nobody is subscribed by someone else's typing: an address stays pending until its owner confirms.
- Opening a link never changes anything. The confirm and unsubscribe pages ask for one click, so mail
  scanners that prefetch links do not confirm or unsubscribe anyone.
- Every email carries an unsubscribe link, and so does every row of the CSV export.
- Unconfirmed sign-ups are deleted after a delay you choose.
- The form answers the same way whether or not an address is already on the list.

Upgrading? From 0.3, see [docs/migrating.md](docs/migrating.md#03-to-04): 0.4 needs EmDash 1.8. From 0.2, see [docs/migrating.md](docs/migrating.md#02-to-03): the languages now come from the site.
From 0.1, upgrade to 0.2.x first: see [docs/migrating.md](docs/migrating.md#01-to-02).

## Requirements

- EmDash 1.8 (`~1.8.0`) and Astro 7 (`^7.3.0`), with `zod` as a peer dependency.
- Node 22.23.4 or later.
- An email provider configured in EmDash. Without one, sign-ups answer "unavailable".
- The public site URL, set as described in [Site URL](#site-url). Confirmation links are absolute, so without it sign-ups answer "unavailable".
- Native plugins only: this package is not a sandboxed plugin and does not run on the Cloudflare sandbox.

## Install

```sh
pnpm astro add emdash-plugin-waitlist
pnpm add zod   # peer dependency, if your package manager does not install it
```

Or install it by hand with `pnpm add emdash-plugin-waitlist zod` and add the integration yourself.

`astro add` inserts a `waitlist()` call into the integrations of `astro.config.mjs`. The plugin half of the
package must also be handed to EmDash: keep the integration in a variable and pass its `plugin` to
`emdash({ plugins })`. This is a complete `astro.config.mjs` for a Node server. `emdash()` and the waitlist
integration must both be present, in either order.

```js
import node from "@astrojs/node";
import react from "@astrojs/react";
import { defineConfig } from "astro/config";
import emdash, { local } from "emdash/astro";
import { sqlite } from "emdash/db";
import waitlist from "emdash-plugin-waitlist";

const list = waitlist();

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

`waitlist()` takes two options, both optional. They shape the build, so they stay in code. Unknown options are
rejected, and every invalid field is listed in one error.

| Option | Type | Default | Notes |
| --- | --- | --- | --- |
| `basePath` | `string` | `"/waitlist"` | Where the pages are mounted. Slash-separated segments of letters, digits and `. _ ~ -`, no trailing slash, no segment made of dots only. |
| `stylesheet` | `string` | none | Same-origin absolute path of a stylesheet the pages load, such as `/waitlist.css`. |

```js
const list = waitlist({ basePath: "/list", stylesheet: "/waitlist.css" });
```

Every other setting lives in the EmDash admin, on the [Waitlist page](#the-waitlist-page). A 0.1 option passed
to `waitlist()` fails the build with a line saying where it went.

## Languages

The visitor languages are the site's own: the `i18n` config of `astro.config.mjs`, which EmDash reads.

```js
export default defineConfig({
  i18n: { locales: ["en", "fr", "de"], defaultLocale: "en" },
  // ...
});
```

- Every language of `i18n.locales` is offered, and `i18n.defaultLocale` is the default one, used when a form or
  a link names a language the site does not have.
- Without an `i18n` config the site has one language: the EmDash site locale (the `emdash:locale` option), else
  English.
- A locale written as an object, `{ path, codes }`, is offered under its `path`, which must then be a language
  tag such as `pt-BR`; its `codes` are not matched. A tag ICU cannot read is left out.
- English and French texts ship with the package, and a regional variant reads its language's texts: `fr-CA`
  gets the French ones. Any other language shows the English texts until they are translated in the
  [Texts tab](#texts-tab), and the form's `lang` attribute and the Turnstile widget then say `en`, the language
  shown.

## The Waitlist page

The package adds one entry to the EmDash admin sidebar, **Waitlist**, and one page with three tabs:
[Subscribers](#subscribers-tab), [Texts](#texts-tab) and [Settings](#settings-tab). The page is worded in the
language the administrator uses the EmDash admin in, English or French, and in English for any other. After an
action, the page opens again on the tab it came from. Edits not yet saved are dropped when you switch tab or
language.

Two things stay in English, because EmDash 1.8 shows them as the plugin declares them and a plugin cannot
translate them:

- the sidebar label, **Waitlist**;
- EmDash's own settings form for the plugin, under the plugins manager. It edits the same settings as the
  [Settings tab](#settings-tab) and is not needed for daily use.

### Subscribers tab

The confirmed and pending counts and the subscribers, newest sign-up first, 25 per page, with the
[sources](#sources) of each. An administrator can
delete one subscriber, purge the expired pending sign-ups right away, and download the CSV through a link valid
for five minutes.

The tab also shows a banner when something stops sign-ups or Turnstile: subscribers whose signing secret is no
longer stored (see [Signing secret](#signing-secret)), a Turnstile secret key that cannot be decrypted, or a site
key without a secret key.

### Texts tab

Edits what visitors read, one site language at a time. Pick the language at the top; a line under it says what
the placeholders stand for. The texts come in five parts, each folded under its name, each with its own **Save**
and **Restore the original texts** buttons:

| Part | Texts |
| --- | --- |
| Sign-up form | email label and example, consent sentence, button, success message, the four error messages |
| Confirmation email | subject and message |
| Confirmation page | title, text, button |
| Unsubscribe page | title, text, button |
| Final messages | address confirmed, unsubscribed, link expired, link not valid, link back to the site |

- Each field shows the text visitors read now: yours if you changed it, else the original text of that
  language, else the English one. For a language the package has no texts for, a banner says so, and the fields
  start from the English text.
- **Save** checks the part first. A text longer than 5000 characters, or an email message without
  `{confirmUrl}` or `{unsubscribeUrl}`, is refused: nothing is saved and the field is named. Without the first link nobody can
  confirm, and without the second the message has no way out. Only the texts that differ from the original are
  stored, so a field left as it was follows the package's updates. An emptied field goes back to the original.
- **Restore the original texts** brings every text of that part, in that language, back to the original.
- When the stored texts of a language cannot be read, or are no longer valid, the tab says so, naming their
  `messages.<locale>` setting, and refuses to save or restore any part of it, so they are not overwritten unseen.
  Visitors see the original texts meanwhile. Texts that could not be read may read again on the next request;
  invalid ones never will, so the tab offers **Discard the stored texts**, after a confirmation, to delete them
  and make the language editable again.

Placeholders, written `{name}`:

- `{siteName}`: form, email and page texts, filled from the Site name setting.
- `{days}`: the email message, the number of days a confirmation link stays valid.
- `{confirmUrl}` and `{unsubscribeUrl}`: the email message only.

An unknown placeholder is left as written. The texts of a language are stored under the `messages.<locale>`
setting, for any site language.

### Settings tab

Every setting that does not shape the build. On a fresh install only the purge delay and schedule are filled
in, with their defaults; a line under the form states what an empty field falls back to. The form, the pages and the plugin read the settings on every request,
so a saved change shows on the next page view, with no restart and no rebuild.

| Key | Label | Default | Notes |
| --- | --- | --- | --- |
| `siteName` | Site name | the EmDash site title, then the host name | Named in the consent text, the email and the pages. The site title is the General settings title, or else the title given in the EmDash setup wizard. |
| `replyTo` | Reply-to address | none | Reply-To of the confirmation email. |
| `pendingTtlDays` | Days before an unconfirmed sign-up is deleted | `7` | Integer from 1 to 90. Also how long a confirmation link is valid. |
| `purgeSchedule` | Purge schedule | `17 3 * * *` | Five-field cron expression of the purge of expired pending sign-ups, read in UTC, as EmDash runs its cron. A changed schedule applies at the next sign-up or admin page visit. |
| `turnstileSiteKey` | Turnstile site key | empty | Site key of a Cloudflare Turnstile widget. |
| `turnstileSecretKey` | Turnstile secret key | empty | Secret key of the same widget. Saving it needs `EMDASH_ENCRYPTION_KEY`: see [Environment variables](#environment-variables). |

- **Save** checks every field with the rules the plugin reads them with. An invalid field, or a secret key
  EmDash cannot encrypt, is refused and nothing is saved.
  An emptied field, or one set back to its default, is removed from storage, so the default keeps applying.
- The secret key is write-only. EmDash stores it encrypted and never sends it back to the admin or to the
  browser: the field only shows that one is set. Leave it empty to keep the stored key, or use **Remove the
  secret key**.
- A stored value that fails validation is ignored: the default applies and the plugin logs a warning naming the
  key.

**Turnstile** is on when both keys are set. With a site key and no secret key, it stays off and the Subscribers
and Settings tabs show a warning.

## The form block

An editor places the form from the rich-text editor: type `/` and choose **Waitlist form**, in the Forms
category. The block has two fields:

| Field | Default | Notes |
| --- | --- | --- |
| Language | Page language | Page language, Site default, or one of the site's languages. Page language is the language Astro routes the page in, the site default on a page outside the i18n routing. A language the site does not have falls back to the default one. |
| Return path | the page holding the block | Same-origin path the visitor comes back to after submitting, such as `/thanks`. An unsafe value (not a same-origin path) gives `/`. |

The site renders the block through EmDash's `<PortableText>` from `emdash/ui`, with no code from the site:
EmDash picks the component up from the plugin.

- The page that renders the block must render on demand (`export const prerender = false`). The result of a
  sign-up comes back in the query string and the form reads it at render time, so on a prerendered page the
  visitor never sees the success or error message. Rendering on demand also lets each view read the current
  settings.
- Each block gets its own anchor, `waitlist-<block key>`, and the result of a sign-up shows only on the block
  that was submitted. Several blocks can therefore share a page.
- A return path without a `#` fragment gets the block's anchor appended, so the visitor lands back on the form.
- A return path on another page shows no feedback there: the result is meant for the submitted block, and that
  page does not hold it. Use it for a page that says thank you on its own.

## The form in code

`WaitlistForm.astro` places the same form from code, for a layout or a page that is not edited in the admin.
Each render reads the settings, as the block does.

```astro
---
import WaitlistForm from "emdash-plugin-waitlist/WaitlistForm.astro";
export const prerender = false;
---

<WaitlistForm locale="en" returnTo="/launch" anchor="launch-form" class="my-form" />
```

| Prop | Default | Notes |
| --- | --- | --- |
| `locale` | default language | Language of the form, the email and the pages the visitor lands on. A language the site does not offer falls back to the default. |
| `returnTo` | current path plus the anchor | Same-origin path the visitor comes back to. An unsafe value (not a same-origin path) gives `/`. |
| `anchor` | `waitlist` | Id of the form's wrapper and name of the form instance. Letters, digits, `_` and `-`, at most 64 characters. |
| `source` | `default` | Which [list](#sources) the sign-up joins. Lowercase letters, digits, `_` and `-`, starting with a letter or a digit, at most 64 characters; anything else is removed. |
| `consent` | the consent sentence of the Texts tab | Consent sentence of this form only. `{siteName}` is replaced. |
| `class` | none | Added to the form's wrapper. |

- The host page must render on demand (`export const prerender = false`), for the reason given for the block.
- Without `anchor`, the form behaves as in 0.1: its wrapper has `id="waitlist"`, the redirect targets
  `#waitlist`, and a custom `returnTo` is kept as written. Give each form its own `anchor` to put two on one
  page: the result then shows only on the form that was submitted, and a `returnTo` without a fragment gets
  `#<anchor>` appended.
- The markup is plain and carries no styles. Class hooks: `waitlist`, `waitlist-form`, `waitlist-field`,
  `waitlist-label`, `waitlist-email`, `waitlist-consent`, `waitlist-submit`, `waitlist-success`,
  `waitlist-error`, `waitlist-captcha`.
- The form works without JavaScript and carries a hidden honeypot field. With Turnstile on, a small inline
  script keeps the button disabled until the widget answers, and enables it again if the widget cannot load.

### Sources

Two forms of a site can ask for two different things. Name each one with `source`, and say what it is for with
`consent`:

```astro
<WaitlistForm source="beta" consent="I agree to receive an email when the {siteName} beta opens." />
```

The source is stored with the address, shown in the Subscribers tab and exported in the CSV. A form without a
`source`, the form block included, belongs to the source `default`, as does every address collected before 0.4.

An address is stored once, whatever the number of forms it went through:

- a confirmed address that signs up from another form gets a new confirmation email, and gains the source only
  when its owner confirms. Until then the Subscribers tab marks the source as pending;
- within ten minutes of the previous email, the source joins that request and no other email goes out: one
  confirmation covers both;
- the unsubscribe link removes the address from every source.

The confirmation email and the pages read the same for every source, so word them for all your forms.

## Environment variables

The package needs no variable of its own. These are needed only in the cases listed.

| Variable | Needed | Purpose |
| --- | --- | --- |
| `EMDASH_ENCRYPTION_KEY` | to store the Turnstile secret key | EmDash's key for encrypting plugin secret settings. |
| `EMDASH_SITE_URL` | unless EmDash gets the site URL another way | Public origin of the site, such as `https://example.com`. See [Site URL](#site-url). |
| `EMDASH_TRUSTED_PROXY_HEADERS` | off Cloudflare, with Turnstile | Comma-separated header names EmDash reads the visitor IP from, such as `x-real-ip`. |

Set them where the server runs.

### `EMDASH_ENCRYPTION_KEY`

The Turnstile secret key is an EmDash secret setting, encrypted at rest with this key. Without it, EmDash refuses
to save the secret key and says so. Generate one with the EmDash CLI:

```sh
pnpm emdash secrets generate
```

The value is `emdash_enc_v1_` followed by 43 base64url characters. EmDash also accepts a comma-separated list
to rotate keys: the first one encrypts new values, and every listed key still decrypts. If the key is lost or
changed, the stored secret key can no longer be decrypted. While a Turnstile site key is set, sign-ups then
answer "unavailable", the reason is logged and shown on the Subscribers tab, and confirm and unsubscribe keep
working. Enter the secret key again, or clear the site key, to recover.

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

## Signing secret

The plugin signs unsubscribe and export links, and derives subscriber ids, from one signing secret. It
generates that secret on the first request that needs it, 32 random bytes, and keeps it in its own plugin
storage. It is never a setting, so it never shows in the admin, in the admin API or in a page.

The secret lives in the database, in the plugin's `meta` storage collection under the document `secret`, beside
the subscribers. A backup of the database must include it: subscribers restored without their secret can no
longer be unsubscribed nor found by their address.

If no secret is stored and the list already holds subscribers, the plugin refuses to generate a secret: a random
one would orphan every subscriber, for good. Sign-ups answer "unavailable", confirm, unsubscribe and the CSV
download answer HTTP 503, and the Subscribers tab gives the reason. Restore the `secret` document of the
plugin's `meta` storage from a backup and reload.

### Do not rotate the signing secret

The secret derives every subscriber id and signs every unsubscribe link. Replacing it, for instance by deleting
the plugin's stored secret, changes every id: all the unsubscribe links already sent, in emails and in
exported CSVs, stop working, and the subscribers already stored can no longer be found by their address, so a
returning address is stored again beside the old document.

## Pages

Mounted under `basePath` (default `/waitlist`), rendered on demand.

| Path | Purpose |
| --- | --- |
| `/waitlist/confirm?t=...&l=...` | Linked from the confirmation email. Shows a button that posts the token to confirm. |
| `/waitlist/unsubscribe?t=...&l=...` | Linked from the email and from the CSV. Shows a button that posts the token to unsubscribe. |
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

The form is not styled by the package: style it through the class hooks above.

## Export and import

Both routes are private: they need an EmDash API token with the admin scope. An administrator creates the token in the EmDash admin, under **Settings > API Tokens**: **Create Token**,
with the **Admin** scope.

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
| `sources` | Confirmed [sources](#sources), separated by a space. |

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
- `locale` must be one of the languages the site offers. Both instants are ISO 8601 with a `Z` or an offset,
  and `confirmedAt` must not precede `createdAt`.
- `sources`, optional, is an array of [source](#sources) names, `["default"]` when absent.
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

- the normalised email address;
- the locale chosen at sign-up;
- the sources it signed up from, and those still to be confirmed with the instant they were asked for;
- the status, pending or confirmed;
- the sign-up instant, refreshed whenever a new confirmation email goes out while the address is pending;
- the confirmation instant, once confirmed;
- the SHA-256 hash of the confirmation token, never the token itself.

No IP address or user agent is stored. The document id is an HMAC of the address under a key derived from the
signing secret: one address always maps to one id, and the id does not reveal the address. When Turnstile is
on, Cloudflare receives the visitor's IP address and the widget token.

The signing secret sits in the same database, in the plugin's storage. Whoever reads the database can therefore
forge unsubscribe and export links, but that reader already holds the addresses themselves, so the secret adds
no new exposure. A confirmation token cannot be recovered from its stored hash.

Data is deleted:

- immediately, when the subscriber uses their unsubscribe link: the whole document goes;
- for a pending sign-up, after `pendingTtlDays`, by the purge (`purgeSchedule`, 03:17 every night by
  default). The purge needs EmDash cron: without it the plugin logs a warning, and the purge button of the
  Subscribers tab does the job. Every sign-up and admin page visit checks the scheduled task and reschedules
  it when it is missing or when `purgeSchedule` changed;
- on demand, by an administrator, from the Subscribers tab.

A visitor who signs up again within ten minutes of the previous attempt gets no new email, and an address
already confirmed for that source gets none. A sign-up whose confirmation email fails to send is withdrawn, so
trying again sends one. The answer does not show either case.

## Limits and non-goals

- EmDash 1.8 only (`~1.8.0`) and Astro 7. Another EmDash minor needs a new release of this package.
- Native plugins only: no sandboxed or Cloudflare sandbox build.
- Texts ship in English and French only; any other site language is translated from the [Texts tab](#texts-tab).
- What EmDash 1.8 shows as a plugin declares it stays in English: the sidebar label, EmDash's own settings form
  for the plugin, and the fields of the form block in the editor.
- `basePath` and `stylesheet` cannot be changed from the admin: the pages are mounted at build time, and the
  stylesheet is a site asset.
- Import is capped at 1000 rows per request.
- The package collects addresses and sends the confirmation email, as plain text. It does not send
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
