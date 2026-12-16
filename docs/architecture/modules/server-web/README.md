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

## State ownership & failure behavior

- State owner: SQLite `/data/yui.sqlite` (`homes`, `keyholes`, `home_events`, `home_samples`, `home_key`).
- Entitlement gate (`src/lib/server/hosted/entitlement.ts`): `paid_until + 7d > now` -> writable; expired -> `read_only` (blocks writes, Alexa, and runner ticks without deleting data).
- Unused home purge (`purgeUnusedHomes`): deletes homes with no paid date ahead and untouched for 180 days.
