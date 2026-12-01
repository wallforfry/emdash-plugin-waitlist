# emdash-plugin-waitlist: settings in the EmDash admin

Status: implemented on branch `feat/admin-settings` for 0.2.0, with the deviations listed at the end. Approach A
chosen by the owner on 2026-12-01. Calls marked *(builder call)* were settled after the builder check.

## Intent

The package should work out of the box, the way a WordPress plugin does. You install it, set it
up from the EmDash admin, and an editor drops the form into any page from the rich-text editor.
After the install, nobody edits code or environment variables to change a text, the sender, the
purge delay or Turnstile.

## Goals

- **Admin settings.** Every setting that does not shape the build moves to the EmDash admin, in a
  settings form generated from `admin.settingsSchema`.
- **Texts page.** The visitor-facing texts are edited per language on a Block Kit admin page,
  "Texts". This covers the form, the mail and the confirm, unsubscribe and done pages.
- **A Portable Text block, "Waiting list form".** It appears in the editor's slash menu, and the
  site renders it through `<PortableText>` with no code from the site.
- **No required environment variable.** The signing secret is generated on first use and kept in
  the plugin's storage.
- **A tested migration for 0.1 sites.** Subscribers, sent unsubscribe links and texts all survive
  it.

## Non-goals

- Changing `basePath` at runtime. The pages come from `injectRoute` at build time.
- Moving the stylesheet to the admin. It is a site asset, served by the site.
- Translating the admin page itself beyond the bundled English and French.
- A React admin bundle (`admin.entry`). Block Kit and the settings schema are enough.

## Anti-goals

- **Two sources for one setting.** A value set both in `astro.config` and in the admin, with a
  precedence rule to learn, is out.
- **A secret readable from the admin API or sent to the browser.**
- **A rotation of the signing secret on upgrade.** Every subscriber id is an HMAC of the address
  under that secret, so a new secret orphans every existing subscriber.

## Constraints (read in emdash 1.6.0)

- **Settings schema.** `admin.settingsSchema: Record<string, SettingField>` renders the form.
  - Field types are string (optionally `multiline`), number (`min`, `max`), boolean,
    select (`options`), secret, url and email (`plugins/types.ts:2022-2085`).
  - Defaults are not materialised, so readers apply their own (`settings/index.ts:~605`).
  - The admin API rejects keys missing from the schema and never echoes secrets
    (`api/handlers/plugin-settings.ts:150-200`).
  - `ctx.settings.set` accepts any key (`plugins/settings.ts:280`).
- **Secret fields.** They are encrypted with `EMDASH_ENCRYPTION_KEY`. Writing one without that key
  throws `PLUGIN_SETTING_ENCRYPTION_KEY_MISSING`.
- **Reading settings in Astro pages.** `getPluginSettings(pluginId)` and
  `getPluginSetting(pluginId, key)` read them at render time and decrypt secrets server-side
  (`index.ts:603-604`, `settings/index.ts:559-640`). Plugin storage and `ctx.kv` are not readable
  from pages.
- **Site name.** `ctx.site.name` carries the EmDash site title (`plugins/types.ts:962`).
- **Portable Text blocks.** `admin.portableTextBlocks: [{ type, label, icon, description, category,
  fields }]` adds the block to the slash menu. `fields` are Block Kit elements, which replace the
  URL input with a form.
  - The editor saves `{ _type, _key, ...fieldValues }` (admin `schema-*.js`, `convertPMNode`, case
    `pluginBlock`).
- **Rendering blocks.** The descriptor's `componentsEntry` names a module exporting
  `blockComponents: Record<_type, AstroComponent>`. It is native-only.
  - EmDash merges it into `virtual:emdash/block-components`, and `emdash/ui`'s `<PortableText>`
    uses it, between the core blocks and the site's own `components` prop
    (`astro/integration/virtual-modules.ts:475-492`, `components/PortableText.astro`).

## Approaches

- **A. The admin owns everything runtime; the config keeps the build** (chosen).
  - One source per setting, and no environment variable.
  - It costs a breaking 0.2.0 and a migration note.
- **B. The config gives defaults, the admin overrides them.**
  - Nothing breaks.
  - Every setting has two origins and a precedence rule to learn: the dual path the project rules
    out.
- **C. Split by audience.** Editor texts go to the admin, technical settings (Turnstile, purge,
  secret) stay in code.
  - It is not turnkey: a developer is still needed for Turnstile.

## Design

### What lives where

| Setting | Where | Default when unset |
| --- | --- | --- |
| `basePath` | `waitlist({ basePath })` | `/waitlist` |
| `stylesheet` | `waitlist({ stylesheet })` | none |
| Site name in texts | admin settings, `siteName` | `ctx.site.name`, then the host name |
| Languages offered | admin settings, `locales`: `en`, `fr`, `en,fr`, `fr,en` (first is default) | `en` |
| Reply-to address | admin settings, `replyTo` (email) | none |
| Days before an unconfirmed sign-up is purged | admin settings, `pendingTtlDays` (1 to 90) | 7 |
| Purge schedule | admin settings, `purgeSchedule` (5-field cron) | `17 3 * * *` |
| Turnstile site key | admin settings, `turnstileSiteKey` | empty, meaning Turnstile is off |
| Turnstile secret key | admin settings, `turnstileSecretKey` (secret) | none |
| Visitor texts, per language | "Texts" admin page, stored as setting `messages.<locale>` | bundled copy |
| Signing secret | plugin storage, generated | see below |

- `waitlist()` accepts only `basePath` and `stylesheet`. Every other 0.1 option fails validation
  with a message naming the admin setting that replaces it, so an upgrade fails loudly at build
  instead of silently dropping copy.
- **Turnstile.** It is on when both keys are set.
  - With a site key and no secret key, Turnstile stays off, and the admin page shows a warning.
  - With a secret key and no `EMDASH_ENCRYPTION_KEY`, EmDash refuses the save with its own error.
    The README documents that key.

### Reading settings at runtime

- **One reader.** `readSettings(raw, site) -> Settings` lives in `src/core`, pure. It validates
  the raw values with zod, drops invalid values field by field, applies the defaults and logs what
  it dropped.
  - Its output keeps the 0.1 `ResolvedOptions` shape, minus `basePath` and `stylesheet`, so the
    form, page and handler models keep their signatures.
- **Two adapters.**
  - Plugin side: `ctx.settings.list()` (or `get` per key).
  - Astro side: `getPluginSettings("waitlist")`.

  Both feed the same reader.
- **Per-key reads, never `list()` or `getPluginSettings()`.** Both decrypt every secret and throw
  when `EMDASH_ENCRYPTION_KEY` is missing or changed (`plugins/settings.ts:134-147`). The adapters
  read each key with its own catch.
- **The Astro side only learns whether the Turnstile secret is set.** Its adapter reads the key
  with `getPluginSetting` in a catch and keeps `turnstileSecretSet: boolean`: true for a value or a
  decryption error, false for `undefined`. The value is discarded on the spot and never reaches the
  reader or the page, and both sides agree on whether Turnstile is on. *(builder call)*
- **An unreadable Turnstile secret fails closed, on sign-up only.** The form still shows the
  widget, a sign-up answers "unavailable" and logs the reason, and confirm and unsubscribe keep
  working. Silently dropping bot protection is not an option. *(builder call)*
- **The schema declares no `default`.** EmDash's admin form fills declared defaults into the GET
  and writes them back on the first save, which would freeze the package's defaults into storage.
  Each field's `description` states the default instead. *(builder call)*
- **The virtual config module keeps only `basePath` and `stylesheet`.**
- **Settings are read on every request.** A change in the admin applies without a restart or a
  rebuild.
- **The purge schedule.** The existing reconcile (on sign-up and admin visit) compares the stored
  cron with the setting. A new schedule therefore applies at the next sign-up or admin visit, and
  the admin page says so.

### Texts admin page

- **Placement.** It is a second admin page, path `/texts`, in Block Kit. A language select sits at
  the top. Below it, one text input per visitor-facing key (`form.*`, `email.*`, `confirm.*`,
  `unsubscribe.*`, `done.*`), multiline for `email.body`. The bundled text is shown as each
  field's placeholder.
- **Saving.**
  - An empty field means "bundled text".
  - Save validates the whole language: `email.body` must contain `{confirmUrl}` and
    `{unsubscribeUrl}`, and every value is at most 5000 characters.
  - A failed save writes nothing and names the field.
  - "Reset this language" clears the setting.
- **Admin-only keys (`admin.*`) are not editable.**
- **The page language.** The admin pages follow the site's default language. The navigation
  labels are static English, since `definePlugin` runs before any setting is read.

### Signing secret

- **Generation.** On the first request that needs it, the plugin draws 32 random bytes,
  base64url-encodes them and inserts them into a `meta` storage collection under id `secret` with
  `compareAndSet(id, null, data)`. Then it reads the stored value back. Two processes racing both
  end up with the winner's value.
- **Migration seed.** If `WAITLIST_SECRET` is set when no secret is stored yet, its value is
  inserted instead of a random one, provided it meets the current 32-character floor. Once stored,
  the variable is never read again, and the README says it can be removed after the first start.
  - This is the 0.1 to 0.2 migration path, owed to the published 0.1 contract.
  - **Fail closed on a lost seed.** If no secret is stored, no valid `WAITLIST_SECRET` is set, and
    the `subscribers` collection already holds documents, the plugin refuses to generate a secret.
    Routes answer "unavailable", and the admin page names the missing variable. A random secret
    there would orphan every subscriber, irreversibly. *(builder call)*
  - It goes away in 0.3 (entry in `CHANGELOG.md` and a `TODO(0.3)` at the call site).
- **Exposure.** The secret is never put in a setting. It therefore never shows in the admin API or
  in `getPluginSettings`.
- **What is lost if the database leaks.** Whoever reads the database can forge unsubscribe and
  export links. The database already holds the addresses themselves, so the secret adds no new
  exposure.

### The form block

- **Declaration.** `admin.portableTextBlocks`:
  - type `waitlistForm`, label "Waiting list form", icon `envelope`, category "Forms";
  - fields: a select `locale` (site default, English, French; static, since block fields are fixed
    at `definePlugin` time) and a text `returnTo` (optional, same-origin path). A language that is
    not offered falls back to the site default at render, as the form's `locale` prop does.
    *(builder call)*
- **Rendering.** `componentsEntry: "emdash-plugin-waitlist/blocks"` exports
  `blockComponents = { waitlistForm: WaitlistBlock }`. `WaitlistBlock.astro` reads `node.locale`
  and `node.returnTo` and renders `WaitlistForm` with them. Invalid values fall back to the
  defaults, as the form already does for its props.
- **Code use stays.** `WaitlistForm.astro` remains importable for sites that place the form in
  code. Each render reads the settings itself.
- **Anchor ids.** Two blocks on one page would share the `#waitlist` anchor. Each instance
  therefore gets an id built from the block `_key`, or from a counter in code, and `returnTo`
  points at that id.

### Migration from 0.1

- `docs/migrating.md` gains a "0.1 to 0.2" section:
  1. Keep `WAITLIST_SECRET` for the first start.
  2. Move `siteName`, `locales`, `replyTo`, `pendingTtlDays`, `purgeSchedule` and the Turnstile
     site key into the admin.
  3. Paste overridden texts into the Texts page.
  4. Set `EMDASH_ENCRYPTION_KEY`, then enter the Turnstile secret key in the admin and drop
     `TURNSTILE_SECRET_KEY`.
- **An optional one-shot import.** The private `import` route already exists for subscribers. A new
  private route `settings-import` (API token, admin scope) accepts the 0.1 options object as JSON.
  It writes the matching settings and texts, so a site moves its `astro.config` options with one
  `curl`, with no copy-paste.
  - It fills only unset keys and reports, per key, what it wrote and what it skipped, so a second
    run never clobbers edits made in the admin. *(builder call)*
  - 0.1 `admin.*` overrides are dropped and listed as dropped in the response: the admin copy is
    no longer editable. *(builder call)*

### Tests

- **Unit.**
  - `readSettings`: defaults, invalid values dropped one by one, locale list parsing, Turnstile
    on/off rules, secret never in the Astro output.
  - Texts validation.
  - Secret generation, including the race through two concurrent `compareAndSet` calls, the env
    seed, and the refusal on a non-empty list with no seed.
  - Settings reads with an undecryptable Turnstile secret: the form renders, sign-up fails closed,
    confirm and unsubscribe work.
  - `settings-import`: fills unset keys only, reports skipped and dropped keys.
  - The rejection of 0.1 options with the replacement named.
- **Integration (SQLite).** Secret insert-if-absent under concurrency, and settings round-trip
  through EmDash's options table.
- **e2e (fixture site).**
  - A setting changed through the admin settings API shows on the next form render, with no
    restart.
  - Texts saved on the Texts page show in the form and in the mail.
  - A page whose Portable Text holds a `waitlistForm` block renders a working form.
  - A fresh database with no `WAITLIST_SECRET` signs up and confirms.
  - A database migrated from 0.1, with `WAITLIST_SECRET` set, still unsubscribes through an old
    link.

## Left to the builder

- Block Kit element names for the Texts page form and the block fields, taken from
  `@emdash-cms/blocks`.
- Whether `readSettings` logs through `ctx.log` or returns its drops for the caller to log.
- The exact error wording for rejected 0.1 options.

## Deviations from this design

Settled during the build, recorded in the plan ledger and visible in the code.

- **0.3.0 redesigns the admin and drops the `locales` setting.** One tabbed Waitlist page in the admin's
  language replaces the subscribers and Texts pages, texts cover every language of the site's i18n config, and a
  Settings tab stands in for EmDash's English settings form: see the 0.3.0 entry of `CHANGELOG.md` and the
  README's "The Waitlist page".

- **The block's site default is the value `default`, not an empty string.** The 1.6 admin refuses to insert a
  plugin block whose field values are all empty, so the Language select starts on `default`, which
  `formBlockProps` maps back to the form's default language. Blocks saved with `""` or no locale still render.
  The value must stay stable, since saved content holds it (`src/core/form-block.ts`).
- **Anchors come from an `anchor` prop, not a counter.** The block passes `waitlist-<_key>`, and code passes
  `anchor` to `<WaitlistForm>`. A form without one keeps `#waitlist` and the 0.1 behaviour, including a custom
  `returnTo` kept as written. A form with its own anchor and a `returnTo` without a fragment gets `#<anchor>`
  appended, so the visitor lands on the instance submitted (`src/astro/form-model.ts`).
- **The form posts its anchor in a hidden `wl_form` field**, and the redirect carries it back as a `wl_form`
  query parameter, so feedback shows only on the instance that was submitted. A return path on another page
  therefore shows no feedback there (`src/core/feedback.ts`, `src/core/subscribe-form.ts`).
- **An unreadable Turnstile secret refuses sign-ups only while a site key is set.** Without a site key there is
  no widget and nothing to verify. The subscribers page shows the reason in an error banner, so the owner sees
  the cause and can recover by entering the secret again or clearing the site key (`src/plugin/subscribe-handler.ts`,
  `src/plugin/admin-page.ts`). The secret is a union of set, unset and unreadable, so every caller must handle the
  third case.
- **`settings-import` reports skipped keys with a reason**: `{ written, skipped: [{ key, reason }], dropped }`.
  The reasons are `already set`, `cannot be read, left untouched`, the validation message of an invalid value,
  and the error of a write EmDash refuses. A refused write is reported instead of failing the whole import,
  since the other keys are written concurrently. The route also accepts `turnstileSecretKey`
  (`src/plugin/settings-import.ts`, `src/core/settings-import.ts`).
- **The Astro side reads the site title from `site:title`, then `emdash:site_title`**, the pair and order EmDash
  uses for `ctx.site.name`. `getSiteSetting("title")` reads only the first, which the setup wizard never writes,
  so the pages named the host where the plugin named the setup title (`src/astro/settings.ts`).
- **`Settings` and `BuildOptions` replace `ResolvedOptions`** instead of keeping its shape: the handlers and page
  models take the runtime settings and the build options apart.
- **The migration in `docs/migrating.md` has six steps**: upgrade keeping `WAITLIST_SECRET`, remove the moved
  options, move them by hand or through `settings-import`, move the Turnstile secret, optionally swap a coded
  form for the block, then remove `WAITLIST_SECRET`.
- **The migration seed was removed in 0.3.0**: `WAITLIST_SECRET` is no longer read, and a 0.1 site passes through 0.2.x.
- **The `settings-import` route was removed in 0.3.0**: a 0.1 site moves its options while on 0.2.x.
