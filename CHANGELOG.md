# Changelog

## 0.1.0 (unreleased)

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
