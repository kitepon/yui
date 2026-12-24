# android-app module (Yui Android app, .NET MAUI)

Owner: Crow (`bot-6f2e478f`). Source: `android/`. Canonical function and data-flow diagram: [android/docs/android-function-dataflow.md](../../../../android/docs/android-function-dataflow.md). Contracts: [hosted-apps.md](../../../hosted-apps.md), [hosted-login-billing-contract.md](../../../hosted-login-billing-contract.md).

## Public interfaces & ports

| Port | Direction | Contract |
|---|---|---|
| `GET/POST /api/home` | out | Signed device-key requests. Ops used: control, scene, sync, credentials, automation-toggle/save/remove/run, scene-save/remove, group-save/remove, device-meta, room-add/rename/remove, reorder. `GET` also returns `billing` |
| `GET /api/analysis` | out | Device readings and automation events for a time range |
| `POST /api/home/paid-until`, `/api/keys/*`, `/api/claim`, `/api/alexa/link-code`, `/api/account-data` | out | As in the server-web module |
| login-billing Android part | in-process | `LocalForm`, `Keyholes` (library 0.31.8) |

## State ownership and failure

- State owner on the device: Android Keystore (device key, library), memory-only `HomeSnapshot`. No purchase token or credential is kept.
- Failure: every server failure is shown as a human-readable sentence in the person's locale (`Core/AppStrings`, the shared 43-locale catalog) beside the control that caused it; 401 returns to the start; never a silent fallback.
