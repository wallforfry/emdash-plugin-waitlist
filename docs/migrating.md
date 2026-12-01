# Migrating

- [0.1 to 0.2](#01-to-02): upgrade a site that already runs the package.
- [From another system](#from-another-system): move an existing waiting list into the package.

## 0.1 to 0.2

In 0.2 the waiting list is configured from the EmDash admin. `waitlist()` keeps only `basePath` and
`stylesheet`, every other option moves to **Plugins > Waiting list**, and the signing secret is stored by the
plugin instead of read from `WAITLIST_SECRET`. Confirmed subscribers, the unsubscribe links already sent and
your texts all survive the upgrade if you follow these steps in order. Pending sign-ups survive too, provided
step 3 is done in time: see the warning below the table.

| 0.1 | 0.2 |
| --- | --- |
| `siteName` | Settings, Site name (`siteName`) |
| `locales` and `defaultLocale` | Settings, Languages (`locales`), the default language first |
| `messages` | the Texts page, per language (`messages.en`, `messages.fr`); `admin.*` keys are gone |
| `pendingTtlDays` | Settings, Days before an unconfirmed sign-up is purged (`pendingTtlDays`) |
| `turnstile: { siteKey }` | Settings, Turnstile site key (`turnstileSiteKey`) |
| `TURNSTILE_SECRET_KEY` | Settings, Turnstile secret key (`turnstileSecretKey`), encrypted with `EMDASH_ENCRYPTION_KEY` |
| `replyTo` | Settings, Reply-to address (`replyTo`) |
| `purgeSchedule` | Settings, Purge schedule (`purgeSchedule`) |
| `WAITLIST_SECRET` | the plugin's storage, seeded once from the variable |

Between the first start and step 4 the site runs on the default settings: the EmDash site title, English only,
the bundled texts and no Turnstile. Do steps 3 and 4 right after the first start, or rehearse the whole upgrade
on a copy of the database.

> **Warning: pending sign-ups and the purge.** Until `pendingTtlDays` is set in the admin, the purge uses the
> default of 7 days. On a 0.1 site with a longer delay, the next purge, at 03:17 every night by default, deletes
> the pending sign-ups older than 7 days, and their confirmation links stop working. Confirmed subscribers are
> never touched. A custom `purgeSchedule` likewise falls back to the default `17 3 * * *` until it is set, so
> the purge may run at 03:17 even if the 0.1 site ran it at another time. Such a site must do step 3, either the import or
> setting `pendingTtlDays` and `purgeSchedule` by hand, right after the first start and before the next purge.

### Step 1: upgrade, and keep `WAITLIST_SECRET` until the secret is stored

```sh
pnpm add emdash-plugin-waitlist@^0.2.0
```

Leave `WAITLIST_SECRET` set where the server runs. On the first request that needs it, for example the first
admin visit, the plugin stores its value as the signing secret, so every subscriber id and every unsubscribe link already sent keeps working. Without it, a list that
already holds subscribers refuses to start: sign-ups answer "unavailable", confirm and unsubscribe answer HTTP
503, and the subscribers page says that `WAITLIST_SECRET`, the 0.1 value of at least 32 characters, is required. No subscriber or stored setting is
changed in that state: set the variable and reload.

An environment that shares the production database, such as a staging server, must run with the same
`WAITLIST_SECRET`: whichever server answers the first such request stores its value, for good.

### Step 2: remove the moved options

Copy the options object you passed to `waitlist()` aside, for step 3, then reduce the call to `basePath` and
`stylesheet`, or to nothing:

```js
// 0.1
const list = waitlist({ siteName: "My site", locales: ["en", "fr"], basePath: "/list" });

// 0.2
const list = waitlist({ basePath: "/list" });
```

A moved option left in place fails the build, with one line per option naming the admin page that replaces it:

```text
Invalid waitlist options:
siteName moved to the EmDash admin (Plugins > Waiting list > Settings)
locales moved to the EmDash admin (Plugins > Waiting list > Settings)
```

Build, deploy and start the site. Then open **Plugins > Waiting list** once: the subscribers page showing your
subscribers means the signing secret is stored.

### Step 3: move the settings and texts into the admin

Either enter them by hand, in the Settings form and on the Texts page, or send the old options object to the
private `settings-import` route, which does it in one request.

For the route, write the options object as JSON. It takes the 0.1 shape as it was:

```json
{
  "siteName": "My site",
  "locales": ["en", "fr"],
  "defaultLocale": "fr",
  "replyTo": "hello@example.com",
  "pendingTtlDays": 14,
  "turnstile": { "siteKey": "<Turnstile site key>" },
  "messages": {
    "en": { "form.submit": "Count me in", "admin.title": "Sign-ups" }
  }
}
```

Send it with an EmDash API token that has the admin scope. An administrator creates the token in the EmDash admin, under **Settings > API Tokens**: **Create Token**,
with the **Admin** scope.

```sh
curl -X POST \
  -H "Authorization: Bearer <EmDash API token with admin scope>" \
  -H "Content-Type: application/json" \
  --data @waitlist-options.json \
  https://example.com/_emdash/api/plugins/waitlist/settings-import
```

The answer lists what was written, what was skipped and why, and what was dropped:

```json
{
  "success": true,
  "data": {
    "written": ["siteName", "locales", "pendingTtlDays", "turnstileSiteKey", "messages.en"],
    "skipped": [{ "key": "replyTo", "reason": "already set" }],
    "dropped": ["messages.en.admin.title"]
  }
}
```

- The route fills only keys that are still unset. A key already set in the admin is skipped with the reason
  `already set`, so a second run never overwrites an edit made there.
- An invalid value is skipped with the validation message as its reason, and the other keys are still written.
  The same goes for a write EmDash refuses, and for a key that cannot be read, which is left untouched.
- `locales` and `defaultLocale` become one Languages setting, with the default language first: `fr,en` above.
- `admin.*` text overrides are dropped and listed in `dropped`: the admin pages are no longer editable. So is a
  text key the package does not know, and a `messages` entry for a language the package does not ship.
- Any other top-level key is listed in `dropped`, `basePath` and `stylesheet` included: they stay options of
  `waitlist()`, so leave them in the call from step 2.
- A body that is not a JSON object gives a 400.
- The route also accepts `turnstileSecretKey`. Step 4 enters it in the admin instead, so the secret stays out of
  shell history and JSON files.

Check the result in **Plugins > Waiting list**, then delete the JSON file.

### Step 4: move the Turnstile secret key

Skip this step if the site does not use Turnstile.

1. Generate an encryption key with `pnpm emdash secrets generate` and set it as `EMDASH_ENCRYPTION_KEY` where the
   server runs. EmDash encrypts secret settings with it, and refuses to save one without it. Keep the key: a
   lost key makes the stored secret unreadable.
2. Restart, then enter the value of `TURNSTILE_SECRET_KEY` in the Turnstile secret key field of the Settings
   form. Turnstile is on again as soon as both keys are set.
3. Remove `TURNSTILE_SECRET_KEY`. 0.2 never reads it.

### Step 5: replace a form in code with the block, if you want

This step is optional. `<WaitlistForm>` still works in code, with the same props as in 0.1 and a new
`anchor`. To let an editor place and move the form instead, remove the component from the page and insert the
**Waiting list form** block from the editor's slash menu. See [The form block](../README.md#the-form-block).

### Step 6: remove `WAITLIST_SECRET`

Remove `WAITLIST_SECRET` only after **Plugins > Waiting list** has opened once and shown your subscribers. That
visit stores the secret, and from then on the variable is never read again. The seed itself goes away in 0.3, so do not count on it later.

## From another system

This moves an existing waiting list to `emdash-plugin-waitlist` without losing confirmed subscribers and
without asking anyone to confirm twice. Only import addresses that already completed a double opt-in: the
import marks them confirmed and sends nothing.

### Step 1: run both flows side by side

1. Install and configure the plugin as described in the [README](../README.md), and put its form on the site
   beside the old one, or in place of it.
2. Keep the old confirmation flow alive for at least the purge delay of the plugin's settings (7 days by
   default). Anyone who signed up through the old form just before the switch then still has time to confirm
   there.
3. From the moment the new form is live, new sign-ups land in the new list.

### Step 2: import the confirmed subscribers

Export the confirmed subscribers of the old system and shape them as a JSON array. Each row needs an
address, a language the site offers, and the instants of sign-up and confirmation:

```json
[
  {
    "email": "reader@example.com",
    "locale": "en",
    "createdAt": "2025-03-02T09:15:00Z",
    "confirmedAt": "2025-03-02T09:21:00Z"
  },
  {
    "email": "lecteur@example.org",
    "locale": "fr",
    "createdAt": "2025-04-11T18:02:00+02:00",
    "confirmedAt": "2025-04-11T18:30:00+02:00"
  }
]
```

Send it with an EmDash API token that has the admin scope. An administrator creates the token in the EmDash admin, under **Settings > API Tokens**: **Create Token**,
with the **Admin** scope.

```sh
curl -X POST \
  -H "Authorization: Bearer <EmDash API token with admin scope>" \
  -H "Content-Type: application/json" \
  --data @subscribers.json \
  https://example.com/_emdash/api/plugins/waitlist/import
```

The answer reports what happened:

```json
{ "success": true, "data": { "imported": 1180, "skipped": 20 } }
```

Rules:

- One request takes at most 1000 rows. Split a larger list and send the parts one after the other.
- The body is validated whole before anything is written. One invalid row (bad address, language not offered,
  bad date, `confirmedAt` before `createdAt`) imports nothing and gives a 400 whose `error.details.issues` lists
  the problems, so fix the file and send it again.
- An address already on the list, pending or confirmed, is skipped and never overwritten. Sending the same
  file twice is therefore safe: the second answer shows everything as skipped.
- Imported subscribers can unsubscribe through the link of the CSV export, like any other.

### Check, then clean up

1. Open **Plugins > Waiting list** in the EmDash admin and compare its confirmed count with the old system:
   `data.imported` plus the addresses that confirmed through the new form should add up, and `data.skipped`
   accounts for the rest.
2. Download the CSV and keep it as the new reference.
3. Remove the old form, its routes and its storage once the counts match.
