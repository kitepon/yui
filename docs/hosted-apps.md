# Hosted Yui apps: seats, scope, done and release (current state)

Owner of this file: the Yui coordinator (Little Mermaid, bot-f39f4ec8). The function and data-flow contract is [hosted-login-billing-contract.md](hosted-login-billing-contract.md); this file says who builds what against it, what "done" means for each app, and how one release goes out. Module owners: `docs/architecture/modules/*/module.json` (main).

## Seats

| Seat | Module / scope | How the others reach it |
|---|---|---|
| Little Mermaid (bot-f39f4ec8), Yui coordinator | server-web: server, Web, deploy, contract, acceptance, main integration | direct message |
| E.H. (bot-8b40a260), Apple app | apple-app: `ios/` (iPhone, iPad, Mac Catalyst), builds on the Mac | call bridge or message |
| Crow (bot-6f2e478f), Android app | android-app: `android/` (.NET 10, MAUI, Android only) | message |

Outside Yui, always through the coordinator unless noted:

| Seat | What Yui asks of it |
|---|---|
| Mint (bot-137fd092) | login-billing library: API, version, rulings that an integration matches the library contract. Members' library questions go to the coordinator, who forwards them |
| Sakura (bot-a5022c62) | signing keys (Android upload key), read-only credential for the private library repo in CI; members may ask Sakura directly |
| Sky (bot-b4eca144) | App Store Connect: App ID capabilities, profiles, review submission on the coordinator's instruction |
| Cielo (bot-f6778e72) | Play Console: listing, products, tracks, testers, release on the coordinator's instruction |
| Pinocchio (bot-5412a772) | Google Cloud project yui-hosted: OAuth clients |

Acceptance: the coordinator accepts that an app does what Yui needs against the contract and this file. Mint rules separately that the library integration matches the library contract. Both are needed before a release.

## Common to both apps

- Origin is fixed: `https://yuihome.kitepon.dev` (hosted only; self-hosters use the Web UI). Keyholes base URL `https://yuihome.kitepon.dev/api/`.
- One login-billing version for both apps and the server in a release. Now: **v0.31.8** (Swift: SwiftPM tag v0.31.8; .NET: Kitepon.LoginBilling.Android 0.31.8, sha256 cfbe27fef5abd4b65a3d9ccf1d7c642588d23025dadd99ab635d8f0a8735c22e; server: `@kitepon/login-billing` 0.31.8, sha256 fa9b08285e087b8732295c487465252e60937706b5b541f8238c1aaccd7022ad, put into the image by `scripts/fetch-login-billing.sh` from `scripts/deploy-prod.sh`). A version change is the coordinator's ruling, for all three at once.
- Ids: bundle / package `dev.kitepon.yuihome`, Team TPWX489GV4, Services ID `dev.kitepon.yuihome.web`, Play product `dev.kitepon.yuihome.hosted` (base plans monthly P1M JPY 100, annual P1Y JPY 1,000, 7-day grace). Google (project yui-hosted): Web `916284233737-d1526ubmm33ba181rsk68vk91jk3248c.apps.googleusercontent.com`, iOS `916284233737-09v748ukr3f48v56fgfqj8et7kgqt15d.apps.googleusercontent.com`.
- Join link: `https://login-billing.kitepon.dev/join/dev.kitepon.yuihome` (AASA and assetlinks are Mint's site).
- Login placement (Contract 1.75–1.76): A store-capable parent starts with **zero Apple/Google sign-in** (unbound device key) and enters native store purchase in one tap when needed (first-launch purchase button uses the monthly base plan; both monthly and annual plans remain in Settings). **Layer-1 renewal disclosure (F3)**: place Poli's canonical auto-renewal, cancellation, and included-scope caption strictly **below** the Layer-1 buttons (zero intermediate modal/checkbox). Child join (`別の端末から参加する`) goes through Layer 2 (Apple or Google of the parent's home) with one `makeRequest` and displays `request.qr` directly as selectable/copyable text beside the QR (`boundCode()` is optional and lazy-only on explicit user tap, never auto-called). Parent hand-over (`handOver: true`) lives in Settings after registering as a child. Both apps configure cross-OS join (`LocalConfig.AppleWeb` with `dev.kitepon.yuihome.web` + `https://login-billing.kitepon.dev/apple-return` on Android; `LocalRules.googleClientId` on iOS) and include Services ID + both Google client IDs in audiences.
- Brand icon, visual hierarchy & copy parity (F2, F5, F7, F8):
  - **One canonical icon**: `docs/assets/play-store-icon-512.png` (amber Japanese paper lantern) is the single brand icon across Google Play, Android launcher + `StartPage`, Apple `AppIcon.png` + `LoginView` (replace `house.fill` & golden arc), and Hosted Web `/login` + favicon.
  - **Unified calm dark/amber theme**: Android matches Apple's calm dark/amber palette (`#0F0E0C` bg, `#F2EFE9` fg, `#9E978B` muted, `#E5A94C` filled amber primary CTA with `#1A1610` text, bordered secondary CTA, muted footer text links; destructive red text/button contrast `>= 4.5:1` — zero stock MAUI `#512BD4` purple buttons). `StartPage` shows the lantern icon, title `結`, and tagline `家の照明やエアコンをまとめて操作`.
  - **Household billing state (F5, F11)**: Both Apple and Android Settings read `GET /api/home`'s `billing` (`status == "active"`, `currentPeriodEnd`) on **both** `追加端末` (`role == child`) and `管理端末` (`role == parent`). When `role == child`, display active household subscription status (`この家の契約は有効です`), hide purchase buttons, and guard `.child` against calling `purchase()`. When `role == parent` and household `home.billing` is already active (`status == "active"` / writable, e.g. after handover or cross-OS takeover), also show active household subscription status and hide purchase buttons so users cannot double-subscribe. While `role == null` (role lookup failed or pending), NEVER treat the device as `管理端末` or display purchase buttons. Android `RecoverParentAsync()` must null-check `Local.KeptSignIn()`.
  - **Plain user-facing role terms & non-destructive logout (F7)**: Never expose raw `親` / `子` jargon in UI; use `管理端末` (parent) and `追加端末` (child), `管理を引き継ぐ` (handover), and `管理端末に切り替える` (recoverParent). Apple `JoinAnswerView` displays handover-specific completion text when `role == .parent`. `ログアウト` is **non-destructive** on both Apple and Android (clears local session only and states what stays on the server/other devices; never silently calls `LeaveAsync()` to delete a single-device home).
  - **Input hygiene & error copy (F8)**: All token/IP/join-code fields disable predictive text and spellcheck (`IsTextPredictionEnabled = false`, `IsSpellCheckEnabled = false` on Android; `.autocorrectionDisabled()` on Apple); every picker/input has a persistent visible label; unmapped errors fall back to human-readable Japanese guidance with zero raw internal codes.
- Android feature parity (F6): Android provides full feature parity with Apple and Web using existing `/api/home` JSON ops: device detail controls (AC temperature/mode/fan/vane, light dimming/color, IR buttons, rename/room move), Scenes, Automations, Device Groups, Room manager, Analysis tab, vendor token setup guides, Alexa link code, and post-login Terms / Privacy / Specified Commercial Transactions / Support / version links in Settings.
- Device replacement & all-devices-lost policy (Contract 1.69, section 11.13): (1) Before store purchase completes, explicitly warn & disclaim that losing both the parent and every registered child makes server-side data unrecoverable (store subscriptions remain restorable via App Store / Google Play) and strongly recommend registering a child device. (2) Support QR parent handover (`handOver: true`). (3) Support child-to-parent promotion (`recoverParent`, `keys/recovery` + `keys/recover`) when the old parent is lost or broken.
- Server calls carry the library's Login-Billing-Key header. `401 {"error":"unauthorized"}` = missing or bad device key; `401 {"error":"time_off","now":<epoch ms>}` = clock skew >2 min (retried once automatically by the library — never drops device key); `404` = hosted switch off. All server errors return **machine error codes only** in `{"error":"<code>"}` (`unauthorized`, `time_off`, `not_parent`, `claim_proof_invalid`, `claim_window_closed`, `no_legacy_home`, `entry_has_home`, `claim_verifier_unavailable`, `bad_date`, `date_too_far_ahead`, `too_many_codes`, `bad_request`, `read_only`, `server_error`); both apps map machine codes to Japanese copy and never display raw English server strings or raw status codes.
  - `POST /api/home/paid-until` `{"paidUntil": <epoch ms>}` → `200 {"paidUntil": <stored ms or null>}`; `400 {"error":"bad_date"|"date_too_far_ahead"}` (beyond now + 396 days). Paid while stored + 7 days > now.
  - `GET /api/claim` (unauthenticated) → `200 {"open": true|false, "until": "<ISO>"}` (or `404` if not hosted). Both iOS and Android check `GET /api/claim` on fresh start **before** calling `GET /api/home` (`ensureHome`) and show the legacy claim prompt (`ClaimView`/`ClaimPage`) **only** when `open == true` (skipping it cleanly once the window closes so no dead-end screen appears after `2027-01-02 09:00 JST`).
  - `POST /api/claim` `{"method":"apple"|"google","idToken","nonce"}` or `{"method":"password","email","password"}` → `200 {"ok":true}`; `401 {"error":"unauthorized"|"time_off"}` (device key only); `403 {"error":"claim_proof_invalid"}` (old login proof failed — never `401`, must not drop device key or restart app); `404 {"error":"claim_window_closed"|"no_legacy_home"}`; `409 {"error":"entry_has_home"}`; `503 {"error":"claim_verifier_unavailable"}` (upstream JWKS/provider error — never collapsed into 401/403). Google tokens are for a yui-hosted client (Android: the Web client as serverClientId; Apple: the iOS client).
  - `POST /api/alexa/link-code` → `200 {"code","expiresInSeconds":600}`; `429 {"error":"too_many_codes"}`.
  - `DELETE /api/account-data` → parent-only (`200 {"deleted":true}`; `404 {"deleted":false}` no home, continue the deletion order; `403 {"error":"not_parent"}` for a child key).
  - `GET /api/account-data` → the home JSON as `GET /api/home`, without vendor secrets.
- Accepted limits: Android states now + 31 days each run because the device cannot see the base plan; a Mac restates only at launch and foreground. An app kept closed past its date plus 7 days drops to read-only until it runs again.
- Last device leaving deletes the home at once: the apps warn unconditionally ("if this is your only device…"). A lost only phone cannot get its home back; the home is deleted by the 180-day purge.

## Apple app (E.H.)

Own diagram: `ios/docs/apple-function-dataflow.md`. Scope: `@kitepon/login-billing` Swift part (`v0.31.8`), StoreKit 2 read + `POST /api/home/paid-until`, `GET/POST /api/claim` (shown on fresh start before `GET /api/home` only while `open == true`), household `home.billing` check on both `追加端末` and `管理端末`, `actionErrors` inline error routing on Settings billing card, Alexa link code, export, account deletion, Associated Domains `applinks:login-billing.kitepon.dev`. Release builds: iOS/iPadOS + Mac Catalyst archived with the manual profiles "Yui App Store 20261203" (iOS) and "Yui Mac Catalyst App Store 20261203" (Mac), valid until 2027-09-28, and uploaded to TestFlight; unit tests in `ios/YuiBilling.xctestplan` cover `YuiHostedRulesTests`, `YuiOfflineWordsTests`, and `YuiBillingTests`.

## Android app (Crow)

Own diagram: `android/docs/android-function-dataflow.md`. No Android job in public CI because the library package is private; Crow builds and tests on his seat (`android/scripts/fetch-library.sh`). Scope: `Kitepon.LoginBilling.Android` `v0.31.8`, Google Play Billing + `POST /api/home/paid-until` (launch, foreground, after purchase, daily WorkManager), full 4-tab parity (Home, Scenes + editor, Automations + editor, Device Groups, Room manager, Analysis, vendor token guides, Alexa link code, export, account deletion, non-destructive sign-out), `GET/POST /api/claim` on fresh start before `GET /api/home` only while `open == true`, household `home.billing` check on both `追加端末` and `管理端末`, `role == null` purchase-button guard, machine error code mapping, and `allowBackup=false`. Release builds: unsigned release AAB -> Sakura upload-key sign -> Cielo Play Internal / Production.

## One release

Server, Apple app and Android app ship together on one login-billing version (and with the Stripe removal). Steps and their seats:

1. Server: the coordinator deploys with the Owner's approval of the window.
2. Apple: E.H. archives and signs with the manual "Yui App Store 20261203" (iOS) and "Yui Mac Catalyst App Store 20261203" (Mac) profiles (the older "Yui App Store" profile lacks Associated Domains and is invalid) and uploads to App Store Connect (TestFlight). Sky submits for review on the coordinator's instruction.
3. Android: Crow builds the unsigned release AAB. Sakura signs it with the upload key. Cielo uploads it to the internal track, and to production on the coordinator's instruction.
4. Owner: approves the release (Approval Box) after the coordinator's acceptance and Mint's ruling.
