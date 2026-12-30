# apple-app module (Yui for iPhone, iPad and Mac, Swift)

Owner: E.H. (`bot-8b40a260`). Source: `ios/`. Canonical function and data-flow diagram, with state ownership and failure handling: [ios/docs/apple-function-dataflow.md](../../../../ios/docs/apple-function-dataflow.md). Contracts: [hosted-apps.md](../../../hosted-apps.md), [hosted-login-billing-contract.md](../../../hosted-login-billing-contract.md), [i18n-app-contract.md](../../../i18n-app-contract.md).

## Public interfaces & ports

| Port | Direction | Contract |
|---|---|---|
| `GET/POST /api/home` | out | Signed device-key requests: home read and every home operation |
| `GET /api/analysis` | out | Device readings and events for a time range; event `outcome` is `sent`, `failed`, `unknown`, `skipped` or `left` |
| `POST /api/home/paid-until`, `/api/keys/*`, `/api/claim`, `/api/alexa/link-code`, `/api/account-data` | out | As in the server-web module |
| login-billing Swift part | in-process | SwiftPM product `LoginBilling`, version pinned in `ios/project.yml` |
