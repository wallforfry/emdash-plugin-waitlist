# Changelog

## 0.4.0 (2026-12-26)

### Breaking changes

- EmDash 1.8 is required (`~1.8.0`), instead of 1.6.
- The CSV export has a sixth column, `sources`, after `unsubscribeUrl`.

### Features

- `WaitlistForm` takes a `source`, stored with the address, shown in the Subscribers tab and exported. A form
  without one, and every address already stored, belongs to the source `default`.
- `WaitlistForm` takes a `consent` sentence of its own, so that two forms can ask for two different things.
- A confirmed address that signs up from another form gains that source once its owner confirms it by email.
- The import accepts the `sources` of each row.

## 0.3.0 (2026-12-01)

### Breaking changes

- `WAITLIST_SECRET` is no longer read. The signing secret is the one stored in the plugin's storage, generated on
  first use. A 0.1 site must upgrade to 0.2.x first, which stores its 0.1 secret, before upgrading to 0.3: see
  [docs/migrating.md](docs/migrating.md#01-to-02).
- With subscribers and no stored secret, the reason given names the backup to restore instead of the variable.
- The private `settings-import` route is gone. A 0.1 site moves its options during the 0.2.x step, as the
  [0.2.0 guide](https://github.com/wallforfry/emdash-plugin-waitlist/blob/v0.2.0/docs/migrating.md#01-to-02) describes.
- The `locales` setting is gone. The visitor languages are the site's: `i18n.locales` and `i18n.defaultLocale`
  of `astro.config.mjs`, or without an `i18n` config the EmDash site locale, then English. A 0.2 site in French
  either sets its site locale or adds an `i18n` config, or it switches to English: see
  [docs/migrating.md](docs/migrating.md#02-to-03). Its stored texts stay under `messages.en` and `messages.fr`.
- The Texts page is merged into the Waitlist page, now one sidebar entry with three tabs: Subscribers, Texts and
  Settings. The admin route's action ids carry their tab, such as
  `subscribers.purge`, and Texts are reset per part with `texts.restore` instead of per language.
- The admin page follows the language of the EmDash admin, no longer the site's default language.
- The form block's Language field starts on Page language. Blocks saved with Site default keep it.

### Features

- Texts for every language of the site. A language without bundled texts shows the English ones to visitors
  and as the starting point in the Texts tab, which says so. A regional variant such as `fr-CA` reads its
  language's bundled texts, and its own texts once saved.
- The admin page is worded in French or English after the EmDash admin's language: labels, buttons, toasts,
  banners and the names of the site's languages.
- The Texts tab shows the texts in five parts, each with its own Save and "Restore the original texts". Every
  field starts from the text visitors read now, no longer a greyed placeholder. A save stores only what differs
  from the bundled text, so later package updates still reach the fields left unchanged.
- A Settings tab, in the admin's language, edits the same settings as EmDash's English settings form. The
  Turnstile secret key there is write-only, with a button to remove it, and is encrypted by EmDash as before.
  An emptied or default value is removed from storage, so the default keeps applying.
- The form block lists the site's languages, and its new Page language choice follows the language Astro
  renders the page in.

## 0.2.0 (2026-12-01)

The waiting list is configured from the EmDash admin, under Plugins > Waiting list. Upgrade with the steps of
[docs/migrating.md](docs/migrating.md#01-to-02).

### Breaking changes

- `waitlist()` accepts only `basePath` and `stylesheet`. `siteName`, `locales`, `defaultLocale`, `messages`,
  `pendingTtlDays`, `turnstile`, `replyTo` and `purgeSchedule` move to the admin, and passing one fails the build
  with a line naming the admin page that replaces it.
- `TURNSTILE_SECRET_KEY` is no longer read. The Turnstile secret key is an encrypted admin setting, which needs
  `EMDASH_ENCRYPTION_KEY` to be saved.
- `WAITLIST_SECRET` is no longer the signing secret. The plugin generates one and keeps it in its storage. A 0.1
  site must keep the variable set until the first request that needs the secret, for example the first admin
  visit, which stores its value; without it a list that already
  holds subscribers refuses to start rather than orphan them. This seed will be removed in 0.3.
- `admin.*` texts can no longer be overridden.
- The `ResolvedOptions` type is gone. The package exports `WaitlistOptions`, `BuildOptions` and `Settings`.

### Features

- A Settings form in the admin for the site name, languages, reply-to address, purge delay and schedule, and the
  Turnstile keys. Settings are read on every request, so a change shows without a restart or a rebuild. An
  invalid stored value falls back to its default and is logged.
- The site name defaults to the EmDash site title, then to the host name.
- A Texts page in the admin edits the visitor texts per language, with the bundled text shown in each empty
  field, a whole-language check on save and a reset per language.
- A "Waiting list form" block for the rich-text editor, with Language and Return path fields, rendered by
  EmDash's `<PortableText>` with no code from the site. Several blocks can share a page: each has its own
  anchor, and the result of a sign-up shows only on the block that was submitted.
- `<WaitlistForm>` takes an `anchor` prop, which gives a form placed in code the same per-instance behaviour.
  Without it, a form behaves as in 0.1.
- The package needs no variable of its own: a fresh site generates its signing secret on first use.
- A private `settings-import` route fills the admin settings and texts from a 0.1 options object in one request.
  It writes unset keys only, each with a compare-and-set, reports each skipped key with its reason, and lists
  what it drops: `admin.*` texts, unknown text keys and unknown top-level options, `basePath` and `stylesheet`
  included.
- A Turnstile secret key that cannot be decrypted, for instance after `EMDASH_ENCRYPTION_KEY` changed, refuses
  sign-ups while a site key is set, rather than dropping the bot check. Confirm, unsubscribe, export and the
  admin keep working.
- The subscribers page shows a banner when the signing secret is missing on a 0.1 site, when the Turnstile
  secret key cannot be decrypted, and when a site key has no secret key.

## 0.1.1 (2026-11-30)

- When EmDash runs without a scheduler, the warning that expired sign-ups will not be purged automatically is
  logged once per process instead of on every sign-up and admin page visit. Errors while scheduling the purge
  are still logged each time.
- A sign-up or an admin page visit restoring a purge schedule that differs from `purgeSchedule` is now covered
  by end-to-end tests.
- CI type-checks the `.astro` components with `astro check` and lints the commit messages of pull requests.

## 0.1.0 (2026-11-30)

First release.

- Double opt-in sign-up: the address joins the list only after its owner confirms from the e-mail.
- Astro integration plus native EmDash plugin (`emdash` 1.6, `astro` 7), registered with
  `emdash({ plugins: [list.plugin] })`.
- `WaitlistForm.astro` component with consent box, honeypot, optional Cloudflare Turnstile, and success and
  error feedback.
- Confirm, unsubscribe and done pages under a configurable `basePath`. A GET request never acts: the change
  happens on the POST behind a button.
- Confirmation e-mail with an unsubscribe link, optional `replyTo`, and a delay (`pendingTtlDays`) after which
  unconfirmed sign-ups are purged by a scheduled task (`purgeSchedule`).
- English and French copy, overridable per key with `messages`.
- Pages themed through `--waitlist-*` custom properties and an optional `stylesheet`.
- Admin page with counts, subscriber list, delete, manual purge and a signed CSV download.
- Authenticated CSV export (`export` route) and JSON import (`import` route, 1000 rows per request) for
  migrating an existing list.
- Subscriber ids are an HMAC of the address under `WAITLIST_SECRET`; no IP address or user agent is stored.
