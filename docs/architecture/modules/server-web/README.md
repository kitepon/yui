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
- Entitlement gate (`src/lib/server/hosted/entitlement.ts`): `paid_until + 7d > now` -> writable; expired -> `read_only` (blocks writes, Alexa, and runner ticks without deleting data). `GET /api/home` returns `billing` so paired child devices read household subscription status without consulting local store receipts.
- Unused home purge (`purgeUnusedHomes`): deletes homes with no paid date ahead and untouched for 180 days.
