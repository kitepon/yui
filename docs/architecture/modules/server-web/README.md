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
| `GET/DELETE /api/account-data` | in | Export home JSON (no vendor secrets) / delete home |
| Self-hosted Web UI & LAN/BLE bridges | in/out | `yuihome` (`:8080`), `yuihome-tuya-lan` (`/relay/tuya.sock`), `yuihome-switchbot-ble` (`:18862`), `odelic-bridge` (`host.docker.internal:8099`) |

## State ownership, build contract & failure behavior

- State owner: SQLite `/data/yui.sqlite` (`homes`, `keyholes`, `home_events`, `home_samples`, `home_key`).
- Hosted Web build contract (F1, F2, F3, F4, F8, F13): `Dockerfile` (build `ARG` only; no runtime `ENV VITE_*`) & `scripts/deploy-prod.sh` pass build-time `VITE_YUI_HOSTED=1` and `PUBLIC_HOSTNAME=yuihome.kitepon.dev` so `yuihome.kitepon.dev/login` serves `HostedBrowserLogin` (zero legacy email/password form, zero Stripe/server-side Apple IAP, bundled `@kitepon/login-billing/web` with no unbundled `@vite-ignore` bare specifier, canonical amber paper lantern icon, `>= 44px` controls). Browser-child pairing uses `BrowserDevice.startRequest(RedirectOptions)` on Apple/Google button click and `BrowserDevice.finishRequest()` on return to `/login` to render the QR + copyable `lbw1` code, mapping `BrowserError` codes to Japanese recovery text (never raw JS errors). `src/routes/settings.tsx` exposes zero `/api/stripe/*`, `/api/apple/*`, `/api/ios-auth`, `deleteUser()`, retired `/?install=1` PWA links, or hosted demo-reset buttons; provides in-Settings 8-digit Alexa link-code generation (`POST /api/alexa/link-code`), JSON home-data export (`GET /api/account-data`), `バージョン 1.0.6`, `>= 44px` legal/support links, and `>= 44px` Japanese browser-unlink confirmation (`このブラウザを外す`) in `src/lib/auth/gates.tsx`. `__root.tsx` omits `maximum-scale=1` and `/__grok/` head links, every route (including `/scenes`, `/analysis`, `/rooms`, `/help/*`, and 404) sets a distinct Japanese `<title>`, and `animate-pulse` skeletons are `aria-hidden="true"`. Hosted mode closes `/api/auth/*` with `404`, exposes `GET /api/claim` for window status, preserves `KeyholeError` `401 {"error":"time_off","now":...}`, returns machine error codes on all hosted API routes, and triggers `endClaimWindow(db)` once in `tickAllHomes()` after `YUI_CLAIM_UNTIL`.
- Legal pages (`/privacy`, `/terms`, `/support`): match Poli's canonical zero-PII App Store + Google Play wording with zero Stripe or Web-cancellation claims.
- Entitlement gate (`src/lib/server/hosted/entitlement.ts`): `paid_until + 7d > now` -> writable; expired -> `read_only` (blocks writes, Alexa, and runner ticks without deleting data). Both `GET /api/home` (with weak `ETag` + `304 Not Modified` before row decryption, `Cache-Control: private, no-cache`) and `POST /api/home` op responses return `billing` so paired devices read household subscription status without flickering.
- Performance & reliability contracts (Phase 3): `runCommand` coalesces rapid per-device slider controls to latest value (`<= 2` POSTs with revision guard); `home-sync.ts` pauses 2s polling on hidden tabs, skips unchanged/304 pulls, and suppresses spurious `op=push` after server-originated `applySnapshot`/`applyLocal`; `tickAllHomes` captures `clockInTokyo()`/`Date.now()` once per tick, skips unchanged `saveDeviceReadings` writes, wraps `recordAndPruneAnalysis` in one transaction, and passes `AbortSignal` to vendor fetches (`switchbot-ble` capped at 22s < Node 25s timeout); `home_samples` uses `(home_id, metric, device_id, ts)` index (`0014_analysis_indexes.sql`) and SQL 10-min `GROUP BY` for `> 2d` analysis; `tuya.ts` caches tokens per `(host, accessId, secret)` and batches sensor status; `remo.ts` caches IR signal IDs with 1 refetch fallback; `executeScene` parallelizes independent connectors while serializing shared hubs; hosted Web caches `keys/me` in module memory; static icons/images are sized and served with `Cache-Control`.
- Unused home purge (`purgeUnusedHomes`): deletes homes with no paid date ahead and untouched for 180 days.
- Security boundaries (Phase 4 — `SEC-236`, `SEC-237`, `SEC-238`):
  - **Pre-auth streaming body limit (`src/lib/server/body-limit.ts`)**: every hosted API route (`resolveHostedAuth`, `toKeyholeRequest`) and every Alexa route (`/api/alexa/*`) reads request bodies through `readBoundedBytes` (`2 MiB` for `/api/home`, `64 KiB` for all other API/Alexa routes) **before** buffering the full body or verifying signatures, cancelling the stream and returning `413 {"error":"payload_too_large"}` immediately on overflow.
  - **Shared Alexa physical-lock unlock boundary (`src/lib/server/execute.ts`)**: `executeCurrentDevice` refuses any `source === "alexa"` command with `device.kind === "lock"` and `patch.on === false` unless `log.allowAlexaUnlock === true` (set exclusively by Smart Home `Alexa.LockController.Unlock` in `src/lib/server/alexa.ts`). Scene execution, Alexa custom-skill voice commands, and `PowerController.TurnOff` cannot unlock a lock; voice locking (`on: true`) is unaffected.
  - **Legacy email+password claim rate limit (`src/lib/server/hosted/claim-rate-limit.ts`)**: named protection against brute-force password guessing on unclaimed legacy credential accounts (8 accounts in prod) that would transfer home ownership, door locks, and vendor credentials. Sliding 15-minute window (`maxFailures = 5`), tracked per normalized target email (`acct:<email>`) AND per caller entry (`entry:<id>`) before `auth.api.signInEmail`.

### State transitions: Legacy password claim rate limit (`SEC-237`)

| State | Event | Next state | Response / Side effect |
|---|---|---|---|
| `OPEN` (`count < 5` in 15m for both `acct` and `entry`) | Wrong password (`POST /api/claim` `method=password`) | `OPEN` if `count + 1 < 5`, else `RATE_LIMITED` | Record timestamp in both buckets; return `403 {"error":"claim_proof_invalid"}` |
| `OPEN` | Correct password | `OPEN` | Clear both buckets; transfer legacy home (`200 {"ok":true}`) |
| `RATE_LIMITED` (`count >= 5` for `acct` or `entry`) | Any password claim attempt while `now < oldest + 15m` | `RATE_LIMITED` | Refuse **before** `auth.api.signInEmail` with `429 {"error":"too_many_attempts","retryAfterSeconds":...}` + `Retry-After` |
| `RATE_LIMITED` | Time passes (`now >= oldest + 15m`, **automatic self-exit**) | `OPEN` | Expired timestamps pruned on next check; valid password succeeds (`200`) without support intervention |
| Any | Process restart | `OPEN` | In-memory buckets start empty |
