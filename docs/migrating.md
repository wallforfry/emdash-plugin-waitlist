# Migrating

- [0.3 to 0.4](#03-to-04): upgrade a site that runs 0.3.
- [0.2 to 0.3](#02-to-03): upgrade a site that runs 0.2.
- [0.1 to 0.2](#01-to-02): upgrade a site that runs 0.1.
- [From another system](#from-another-system): move an existing waiting list into the package.

## 0.3 to 0.4

0.4 needs EmDash 1.8. Upgrade both together, after a backup of the database: EmDash migrates it on the first
start.

The list needs no change: the addresses already stored belong to the source `default`, the one of every form
that names none. The CSV gains a last column, `sources`.

## 0.2 to 0.3

0.3 drops the `locales` setting: the visitor languages are the site's own. With an Astro `i18n` config they are
its `locales`, and its `defaultLocale` is the default one. Without one, the site has a single language, the
EmDash site locale, which EmDash reads from the `emdash:locale` option and which is `en` when unset.

Check this before upgrading. A 0.2 site set to French only, or to French first, whose `emdash:locale` is unset
or `en`, switches to English on 0.3, and its stored `messages.fr` texts are no longer read. Texts are read under
the exact language tag: a site locale of `fr-FR` reads `messages.fr-FR`, not `messages.fr`.

Pick the path that fits the site.

### A site in one language

Set the EmDash site locale to the exact tag its texts are stored under, `fr` for `messages.fr`. EmDash has
no admin field for it: the option is carried by backups and by `emdash site export` and `emdash site import`,
and otherwise lives in the `options` table. With the server stopped, on SQLite or PostgreSQL:

```sql
INSERT INTO options (name, value, revision)
VALUES ('emdash:locale', '"fr"', '00000000-0000-4000-8000-000000000000')
ON CONFLICT (name) DO UPDATE SET value = excluded.value, revision = excluded.revision;
```

The value is JSON, hence the inner quotes. EmDash gives the row a new random `revision` on every write, which
its conditional writes compare against: replace the zero UUID with a fresh one, such as the output of
`uuidgen`, so the update counts as a new revision, as EmDash's own writes do. EmDash also uses this option to pick the language of its own system
emails, such as invitations and magic links.

### A site in several languages

Add an `i18n` config to `astro.config.mjs`, with the language 0.2 had first as `defaultLocale`:

```js
export default defineConfig({
  i18n: { locales: ["fr", "en"], defaultLocale: "fr" },
  // ...
});
```

This turns on Astro's i18n routing, which is more than a list of languages:

- The pages of the default language keep their URLs; the others are expected under a folder named after their
  language, such as `src/pages/en/`. Astro derives `Astro.currentLocale` from that path, and the form block's
  "Page language" choice follows it.
- A form placed in code with an explicit `locale` keeps it, whatever the page's path.
- EmDash reads the same config for the languages of its own content. Read its i18n documentation before adding
  a language to a site that already holds content.

Each language's texts stay where 0.2 stored them, under `messages.en` and `messages.fr`.

### The old setting

The `locales` row 0.2 stored is left in the options table. Nothing reads it any more, and it is harmless to keep
or delete.

## 0.1 to 0.2

A 0.1 site must upgrade to 0.2.x first, and only then to 0.3. 0.2 stores the 0.1 signing secret, read once from
`WAITLIST_SECRET`, and 0.3 no longer reads that variable: a 0.1 database upgraded straight to 0.3 holds
subscribers and no stored secret, so the waiting list refuses to start. Follow the
[0.1 to 0.2 steps of the 0.2.0 guide](https://github.com/wallforfry/emdash-plugin-waitlist/blob/v0.2.0/docs/migrating.md#01-to-02),
check that **Plugins > Waiting list** shows your subscribers, then upgrade to 0.3.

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

1. Open **Waitlist** in the EmDash admin sidebar and compare its confirmed count with the old system:
   `data.imported` plus the addresses that confirmed through the new form should add up, and `data.skipped`
   accounts for the rest.
2. Download the CSV and keep it as the new reference.
3. Remove the old form, its routes and its storage once the counts match.
