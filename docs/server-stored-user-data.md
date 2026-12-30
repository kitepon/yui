# Server-stored sign-in and Alexa data (current state)

Scope: current data-minimization rules for hosted and self-hosted 結 (Yui). Hosted auth/billing structure and zero-PII posture are defined in [hosted-login-billing-contract.md](hosted-login-billing-contract.md). Stripe has been removed.

## 1. Hosted mode (`YUI_HOSTED=1`, zero-PII)

- **No customer PII or billing identity on the server**: Yui stores no names, e-mail addresses, Apple/Google account IDs, store receipts, transaction IDs, or Stripe records. Authentication uses device public keys (`keyholes_*`) managed by `@kitepon/login-billing`.
- **Alexa OAuth tokens & auth codes (`alexa_tokens`, `alexa_auth_codes`)**: Stored only as one-way `sha256:<hex>` hashes keyed by entry ID. Plain tokens exist only in the HTTP response to Alexa.
- **Home data (`homes`, `link_codes`, `keyholes`)**: Keyed by random entry ID; vendor keys are stored only as blobs sealed by the BellTeam authentication module, which alone opens and uses them (a home not yet switched: encrypted under the home key; [vendor-key-contract.md](vendor-key-contract.md)). Deleted immediately on account deletion (`DELETE /api/account-data`) or when the last device leaves; entries with no accepted signed request for 180 days (JST date) and no active `paid_until + 7d` have both their home content and their `keyholes` rows deleted together (`purgeUnusedHomes`).
- **Backup copy (R2, one generation)**: the same homes and `keyholes` rows (public keys, role, last-used date), encrypted under the home key, with that key only in wrapped form; sealed vendor keys inside it stay sealed. Replaced hourly and right after a home or a device key is removed.
- **30-day legacy claim window (ends 2027-01-02)**: Legacy Better Auth `user`/`account`/`session` rows exist strictly for `POST /api/claim` during the transition window and are wiped + `VACUUM`ed by `endClaimWindow` on 2027-01-02.

## 2. Self-hosted mode (`YUI_HOSTED` off)

- **Better Auth `session`**: `databaseHooks.session.create.before` sets `ipAddress` and `userAgent` to `NULL` (migration `0010` clears legacy values). Only token, user ID, and timestamps are stored.
- **Alexa OAuth tokens & auth codes**: Same one-way `sha256:<hex>` hashing as hosted mode (`alexa-token-hash.ts`, `alexa-oauth.ts`).
- **Billing**: Disabled (`billingConfigured()` is false); no billing tables or webhooks are used.

## 3. Why one-way hash for Alexa tokens

Alexa access/refresh tokens are looked up by value on each incoming request. Reversible encryption with a random IV cannot be indexed by token value, and the server never needs the plaintext token after issuing it, so one-way SHA-256 is stronger and requires no key rotation.
