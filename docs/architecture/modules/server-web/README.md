# server-web module (Yui server, Web UI and deploy)

Owner: Little Mermaid (`bot-f39f4ec8`). Canonical contracts: [hosted-login-billing-contract.md](../../../hosted-login-billing-contract.md) and [hosted-apps.md](../../../hosted-apps.md).

## Public interfaces & ports

| Port | Direction | Contract |
|---|---|---|
| `GET/POST /api/home` | in | Signed device-key requests (`Login-Billing-Key`): home read, control, scene, sync, credentials, automation toggle |
| `POST /api/home/paid-until` | in | Store-stated paid date (`{"paidUntil": ms}` -> `{"paidUntil": ms\|null}`); 7-day grace (`src/lib/server/hosted/paid.ts`) |
| `POST /api/keys/*` | in | `@kitepon/login-billing` server part (`v0.31.8`, fetched by `scripts/fetch-login-billing.sh`) |
| `POST /api/claim` | in | Legacy home claim via Apple/Google ID token or email+password |
| `POST /api/alexa/link-code` | in | 600s Alexa link code |
| `GET/DELETE /api/account-data` | in | Export home JSON (no vendor secrets) / delete home (`DELETE` is parent-only; child key returns `403 {"error":"not_parent"}` to protect household data from child-device deletion) |
| Self-hosted Web UI & LAN/BLE bridges | in/out | `yuihome` (`:8080`), `yuihome-tuya-lan` (`/relay/tuya.sock`), `yuihome-switchbot-ble` (`unix:/ble/switchbot-ble.sock`, volume `ble-relay`; [contract](../../../switchbot-ble-contract.md)), `odelic-bridge` (`host.docker.internal:8099`) |

## State ownership, build contract & failure behavior

- State owner: SQLite `/data/yui.sqlite` (`homes`, `keyholes`, `home_events`, `home_samples`, `home_key`).
- Users' vendor keys and every vendor call: [vendor-key-contract.md](../../../vendor-key-contract.md). `vendor-port.ts` is the only way to SwitchBot, Nature Remo and the Tuya cloud; on hosted Yui it goes through op `vendor` of the authentication module. The key of the backup copy: [home-key-contract.md](../../../home-key-contract.md).
- Hosted Web build contract (F1, F2, F3, F4, F8, F13): `Dockerfile` (build `ARG` only; no runtime `ENV VITE_*`) & `scripts/deploy-prod.sh` pass build-time `VITE_YUI_HOSTED=1` and `PUBLIC_HOSTNAME=yuihome.kitepon.dev` so `yuihome.kitepon.dev/login` serves `HostedBrowserLogin` (zero legacy email/password form, zero Stripe/server-side Apple IAP, bundled `@kitepon/login-billing/web` with no unbundled `@vite-ignore` bare specifier, canonical amber paper lantern icon, `>= 44px` controls). Browser-child pairing uses `BrowserDevice.startRequest(RedirectOptions)` on Apple/Google button click and `BrowserDevice.finishRequest()` on return to `/login` to render the QR + copyable `lbw1` code, mapping `BrowserError` codes to a recovery sentence in the person's language (43 catalogs; never raw JS errors; the chosen language is kept across the trip, see [Web sign-in return](#state-transitions-web-sign-in-return)). `src/routes/settings.tsx` exposes zero `/api/stripe/*`, `/api/apple/*`, `/api/ios-auth`, `deleteUser()`, retired `/?install=1` PWA links, or hosted demo-reset buttons; provides in-Settings 8-digit Alexa link-code generation (`POST /api/alexa/link-code`), JSON home-data export (`GET /api/account-data`), `バージョン 1.0.6`, `>= 44px` legal/support links, and `>= 44px` Japanese browser-unlink confirmation (`このブラウザを外す`) in `src/lib/auth/gates.tsx`. `__root.tsx` omits `maximum-scale=1` and `/__grok/` head links, every route (including `/scenes`, `/analysis`, `/rooms`, `/help/*`, and 404) sets a distinct Japanese `<title>`, and `animate-pulse` skeletons are `aria-hidden="true"`. Hosted mode closes `/api/auth/*` with `404`, exposes `GET /api/claim` for window status, preserves `KeyholeError` `401 {"error":"time_off","now":...}`, returns machine error codes on all hosted API routes, and triggers `endClaimWindow(db)` once in `tickAllHomes()` after `YUI_CLAIM_UNTIL`.
- Legal pages (`/privacy`, `/terms`, `/support`, `/delete-account`): match Poli's canonical zero-PII App Store + Google Play wording with zero Stripe or Web-cancellation claims.
- 43-locale public & authenticated app surface (`src/lib/i18n/locales.ts`, `src/lib/i18n/messages/*.json`, `i18n/app-messages/*.json`, `src/lib/i18n/app-i18n.ts`, `src/lib/i18n/app-locale.tsx`, `src/routes/$locale*.tsx`, `src/routes/sitemap[.]xml.ts`, `docs/i18n-app-contract.md`): implements BellTeam's exact 43 LTR locales across both public entry/legal chrome (unprefixed `ja` + `/<locale>/...` with `<html lang dir="ltr">`, `canonical`, 43 `hreflang` + `x-default`, `og:locale`, `/sitemap.xml`) and authenticated Web app UI (`/`, `/scenes`, `/rooms`, `/analysis`, `/settings`, `/help/*`, version `1.1.0`) via shared `i18n/app-messages/<locale>.json` (also consumed by Apple and Android) with in-app 43-locale switcher, dynamic script-specific Google Noto fonts, and automated CI checks (`src/lib/i18n/i18n.test.ts`, `src/lib/i18n/app-i18n.test.ts`). Poli's legal body texts stay verbatim untouched; 0 text-bearing SVG diagrams exist on `yuihome.kitepon.dev`.
- Entitlement gate (`src/lib/server/hosted/entitlement.ts`): `paid_until + 7d > now` -> writable; expired -> `read_only` (blocks writes, Alexa, and runner ticks without deleting data). Both `GET /api/home` (with weak `ETag` + `304 Not Modified` before row decryption, `Cache-Control: private, no-cache`) and `POST /api/home` op responses return `billing` so paired devices read household subscription status without flickering.
- Performance & reliability contracts (Phase 3): `runCommand` coalesces rapid per-device slider controls to latest value (`<= 2` POSTs with revision guard); `home-sync.ts` pauses 2s polling on hidden tabs, skips unchanged/304 pulls, and suppresses spurious `op=push` after server-originated `applySnapshot`/`applyLocal`; `tickAllHomes` captures `clockInTokyo()`/`Date.now()` once per tick, skips unchanged `saveDeviceReadings` writes, wraps `recordAndPruneAnalysis` in one transaction, reads all vendors of a home in one `poll` batch, and passes `AbortSignal` to direct vendor fetches (a `switchbot-ble` press has its own limits: [contract](../../../switchbot-ble-contract.md)); `home_samples` uses `(home_id, metric, device_id, ts)` index (`0014_analysis_indexes.sql`) and SQL 10-min `GROUP BY` for `> 2d` analysis; `vendor-port.ts` caches Tuya tokens per `(host, accessId, secret)` (self-hosted) and `tuya.ts` batches sensor status; `remo.ts` caches IR signal IDs with 1 refetch fallback; `executeScene` parallelizes independent connectors while serializing shared hubs; hosted Web caches `keys/me` in module memory; static icons/images are sized and served with `Cache-Control`.
- Unused entry purge (`purgeUnusedHomes`): tracks per-entry last-accepted-request JST date (`keyholes.last_used_date`, migration `0015_keyhole_last_used.sql`) alongside `homes.last_used_at`; deletes both `homes` (cascading history/Alexa) and `keyholes` rows (including homeless `keyholes` entries) after 180 idle days with no active `paid_until + 7d`.
- Security boundaries (Phase 4 — `SEC-236`, `SEC-237`, `SEC-238`):
  - **Pre-auth streaming body limit (`src/lib/server/body-limit.ts`)**: every hosted API route (`resolveHostedAuth`, `toKeyholeRequest`) and every Alexa route (`/api/alexa/*`) reads request bodies through `readBoundedBytes` (`2 MiB` for `/api/home`, `64 KiB` for all other API/Alexa routes) **before** buffering the full body or verifying signatures, cancelling the stream and returning `413 {"error":"payload_too_large"}` immediately on overflow.
  - **Shared Alexa physical-lock unlock boundary (`src/lib/server/execute.ts`)**: `executeCurrentDevice` refuses any `source === "alexa"` command with `device.kind === "lock"` and `patch.on === false` unless `log.allowAlexaUnlock === true` (set exclusively by Smart Home `Alexa.LockController.Unlock` in `src/lib/server/alexa.ts`). Scene execution, Alexa custom-skill voice commands, and `PowerController.TurnOff` cannot unlock a lock; voice locking (`on: true`) is unaffected.
  - **Legacy email+password claim rate limit (`src/lib/server/hosted/claim-rate-limit.ts`)**: named protection against brute-force password guessing on unclaimed legacy credential accounts (8 accounts in prod) that would transfer home ownership, door locks, and vendor credentials. Sliding 15-minute window (`maxFailures = 5`), atomically reserved via `consume()` synchronously **before** `auth.api.signInEmail` (no concurrent TOCTOU bypass) with separate `accountBuckets` (populated only for real legacy credential accounts, never evicted) and bounded `entryBuckets` (so made-up addresses cannot exhaust real accounts: `SEC-246`). Addresses with no legacy account are counted the same way in fixed `unknownSlots` (65,536 slots x 5 timestamps, keyed by HMAC with a per-process random key), so the allowed/429/403 sequence does not reveal whether an address exists, and `auth.api.signInEmail` runs for both (no early 403 for unknown addresses).
  - **Post-1.0.6 hardening (`SEC-235`, `SEC-239`, `SEC-240`, `SEC-241`, `SEC-242`, `SEC-243`, `SEC-245`, `SEC-252`)**: Alexa link-code failures (`link-code.ts`) are tracked per client source IP (`30 / 10m`) so one source cannot block another; `/api/analysis`, `/api/account-data`, and `/api/alexa/link-code` return `Cache-Control: private, no-store`; browser home cache (`store.ts`/`home-sync.ts`) is bound to `ownerId`, never pushed across owners, and cleared on sign-out, account deletion, and `401` (also flushing `hostedBrowserMe` cache); `smartlife` LAN branch in `execute.ts` enforces `homeBelongsToLanOwner`, and so do the LAN read paths (sensor refresh in `runner.ts` -> `tuyaLanRefreshSensors(..., lanOwner)`, Alexa `ReportState` in `alexa.ts`): a non-owner home reads nothing through the relay and keeps no `device.lan` address; Tuya UDP announcements (`lan-udp.ts`/`tuya-lan.ts`) are bound to packet sender IP and cannot downgrade known protocol versions; `switchbot-ble/server.py` listens only on a Unix socket in the `ble-relay` volume that only the Yui group may open (no TCP port, no network, no token; [contract](../../../switchbot-ble-contract.md)) and `switchbot.ts` posts `/press` over that socket; `backup-worker/src/index.ts` compares `BACKUP_SECRET` in constant time; CI Actions, `testgate`, `Dockerfile` base image, and Android MAUI are pinned to exact SHAs/digests/versions.
  - **Browser home cache owner gate (`SEC-241`)**: `PersistHydrator` waits until `useCurrentUserState` is no longer pending, then `rehydrateHomeFor(ownerId)` sets the expected owner; the persisted store's `merge` drops any cache whose `ownerId` is another principal (never shown). `home-sync` treats an owner-tagged cache as matching only the confirmed same owner (`null` = unknown is a mismatch: clear, apply server, never push). Sign-out (user `null`, not pending) clears an owner-tagged cache.
  - **Backup transport (`home-backup.ts` -> `auth-module.ts#moduleHttp`)**: hosted (`YUI_AUTH_SOCK` set) sends `PUT`/`GET /yuihome/latest.enc` as one JSON line `{op:"http", name:"yui-backup"}` over `/auth/yuihome.sock`; the module adds the Worker bearer and returns only `{status, body}`, so `YUI_BACKUP_URL`/`YUI_BACKUP_SECRET` are not in the container. Self-hosted (no socket) keeps `fetch(YUI_BACKUP_URL)` with `Bearer YUI_BACKUP_SECRET`. Failure: refused/unreachable module -> `[yui] backup failed` (hourly retry; after a removal every 10 minutes), never a fallback to env. Object format, restore states and the hold: [home-key-contract.md](../../../home-key-contract.md).

### Functions: legal pages

```mermaid
flowchart LR
  Routes["routes: privacy.tsx, terms.tsx, support.tsx, delete-account.tsx"] -->|render| LegalPage["LegalPage: header, frame"]
  LegalPage -->|getMessages| Messages["i18n messages"]
  LegalPage --> LanguageSwitcher
```

### Data flow: legal pages

```mermaid
flowchart LR
  Poli["Poli's final text (Japanese)"] -->|copied by hand| Body["page body in the route file"]
  Body -->|same body in every locale| Html["HTML"]
  Messages["title, notice, back link of the locale"] --> Html
  Html --> Browser["Browser, no login"]
```

The pages read no database and hold no state.

### State transitions: Legacy claim window

| State | Event | Next state | Effect |
|---|---|---|---|
| `OPEN` (`now < YUI_CLAIM_UNTIL`) | `POST /api/claim` with a valid proof | `OPEN` | the home moves to the entry, the legacy user is deleted |
| `OPEN` | first runner tick at or after `YUI_CLAIM_UNTIL` | `CLOSED` | `endClaimWindow` deletes every legacy row and unclaimed home; a failure rolls back and the next tick runs it again |
| `CLOSED` (also when `YUI_CLAIM_UNTIL` is unset) | `POST /api/claim` | `CLOSED` | `404 claim_window_closed` |

Production is `CLOSED` since 2027-01-02 09:00 JST, and the legal pages no longer describe the claim.

### State transitions: Legacy password claim rate limit (`SEC-237`)

| State | Event | Next state | Response / Side effect |
|---|---|---|---|
| `OPEN` (`count < 5` in 15m for `acct` or the address's `unknown` slot, and for `entry`) | Password attempt (`POST /api/claim` `method=password`) | `OPEN` if `count + 1 < 5`, else `RATE_LIMITED` | Atomically reserve timestamp in both buckets **before** `auth.api.signInEmail`; wrong password returns `403 {"error":"claim_proof_invalid"}`; valid password clears both buckets and transfers legacy home (`200 {"ok":true}`) |
| `RATE_LIMITED` (`count >= 5` for `acct`, the `unknown` slot, or `entry`) | Any password claim attempt while `now < oldest + 15m` | `RATE_LIMITED` | Refuse **before** `auth.api.signInEmail` with `429 {"error":"too_many_attempts","retryAfterSeconds":...}` + `Retry-After` (active buckets are never evicted) |
| `RATE_LIMITED` | Time passes (`now >= oldest + 15m`, **automatic self-exit**) | `OPEN` | Expired timestamps/buckets pruned on next check; valid password succeeds (`200`) without support intervention |
| Any | Process restart | `OPEN` | In-memory buckets start empty |

### State transitions: Web sign-in return

The providers return to the one registered address `/login`. `sessionStorage["yui-login-locale"]` (a locale id, no personal data) is written at every start and read only on a return. A return is an address with `state`, `id_token` or `error`, the same test as the library's `takeRedirect`.

| State | Event | Next state | Effect |
|---|---|---|---|
| `CHOICE(L)` | Apple / Google button | `AT_PROVIDER` | Keep L, then `startRequest()`; if it throws: `CHOICE(L)` with the sentence in L |
| `AT_PROVIDER` | Provider returns to `/login` | `RETURNED(L)` | Buttons off. A kept L sets the words, title, `html lang`, fonts and the stored app locale; without one the page stays Japanese and the stored locale is untouched |
| `AT_PROVIDER` | Back, or `/login` opened by hand | `CHOICE(route locale)` | Not a return: the kept L is not read; a page restored from the back cache turns its buttons on |
| `RETURNED(L)` | `finishRequest()` gives a QR | `QR(L)` | The provider's part leaves the address; `next` stays |
| `RETURNED(L)` | `finishRequest()` throws | `CHOICE(L)` + error | As above, with the sentence for the code |
| `RETURNED(L)` | Nothing to finish and the address still carries the return (the tab's storage was cleared) | `CHOICE(L)` + error | "Expired or interrupted, start again"; the address is cleaned |
| `RETURNED(L)` | Nothing to finish and the library took the return (another account) | `AT_PROVIDER` | Buttons stay off until the page leaves; L is still kept |
| `QR(L)` | Start over | `CHOICE(L)` | |
| `QR(L)`, `CHOICE(L)` + error | Reload | `CHOICE(ja)` at `/login` | |
| `CHOICE(L)` | Session storage refused by the browser | `CHOICE(L)` + error | The library needs it too; general sentence |
