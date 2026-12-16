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
  - **Child billing state (F5)**: Both Apple and Android Settings read `GET /api/home`'s `billing` (`status == "active"`, `currentPeriodEnd`) for paired child devices (`role == child`), display active household subscription status (`この家の契約は有効です`), hide purchase buttons, and guard `.child` against calling `purchase()`. Android `RecoverParentAsync()` must null-check `Local.KeptSignIn()`.
  - **Plain user-facing role terms & non-destructive logout (F7)**: Never expose raw `親` / `子` jargon in UI; use `管理端末` (parent) and `追加端末` (child), `管理を引き継ぐ` (handover), and `管理端末に切り替える` (recoverParent). Apple `JoinAnswerView` displays handover-specific completion text when `role == .parent`. `ログアウト` is **non-destructive** on both Apple and Android (clears local session only and states what stays on the server/other devices; never silently calls `LeaveAsync()` to delete a single-device home).
  - **Input hygiene & error copy (F8)**: All token/IP/join-code fields disable predictive text and spellcheck (`IsTextPredictionEnabled = false`, `IsSpellCheckEnabled = false` on Android; `.autocorrectionDisabled()` on Apple); every picker/input has a persistent visible label; unmapped errors fall back to human-readable Japanese guidance with zero raw internal codes.
- Android feature parity (F6): Android provides full feature parity with Apple and Web using existing `/api/home` JSON ops: device detail controls (AC temperature/mode/fan/vane, light dimming/color, IR buttons, rename/room move), Scenes, Automations, Device Groups, Room manager, Analysis tab, vendor token setup guides, Alexa link code, and post-login Terms / Privacy / Specified Commercial Transactions / Support / version links in Settings.
- Device replacement & all-devices-lost policy (Contract 1.69, section 11.13): (1) Before store purchase completes, explicitly warn & disclaim that losing both the parent and every registered child makes server-side data unrecoverable (store subscriptions remain restorable via App Store / Google Play) and strongly recommend registering a child device. (2) Support QR parent handover (`handOver: true`). (3) Support child-to-parent promotion (`recoverParent`, `keys/recovery` + `keys/recover`) when the old parent is lost or broken.
- Server calls carry the library's Login-Billing-Key header. 401 `{"error":"unauthorized"}` no or bad key (time_off is retried by the library); 404 hosted switch off.
  - `POST /api/home/paid-until` `{"paidUntil": <epoch ms>}` → 200 `{"paidUntil": <stored ms or null>}`; 400 `bad date` / `date too far ahead` (beyond now + 396 days). Paid while stored + 7 days > now.
  - `POST /api/claim` `{"method":"apple"|"google","idToken","nonce"}` or `{"method":"password","email","password"}` → 200 `{"ok":true}`; 401 proof failed; 404 window closed or no legacy home; 409 entry already has a home. Google tokens are for a yui-hosted client (Android: the Web client as serverClientId; Apple: the iOS client).
  - `POST /api/alexa/link-code` → 200 `{"code","expiresInSeconds":600}`; 429 too many.
  - `DELETE /api/account-data` → 200 `{"deleted":true}`; 404 `{"deleted":false}` no home (continue the deletion order).
  - `GET /api/account-data` → the home JSON as `GET /api/home`, without vendor secrets.
- Accepted limits: Android states now + 31 days each run because the device cannot see the base plan; a Mac restates only at launch and foreground. An app kept closed past its date plus 7 days drops to read-only until it runs again.
- Last device leaving deletes the home at once: the apps warn unconditionally ("if this is your only device…"). A lost only phone cannot get its home back; the home is deleted by the 180-day purge.

## Apple app (E.H.)

Scope: the library's Swift part (Sign in with Apple, device key, start, QR as parent and child, awaitOutcome, signed requests), StoreKit read and the paid-date request (expirationDate of Transaction.currentEntitlements or StoreProof.until; no grace added), freeAccounts, the claim screens (TeamProof.apple / TeamProof.google with the iOS client), the Alexa link-code screen, the "plan last checked" line, background refresh on iOS (launch and foreground only on Mac), account deletion and export, Associated Domains `applinks:login-billing.kitepon.dev`. An iPad or Mac starts its own entry; a Mac joins others only by showing a QR. The server-made purchase attempt and appAccountToken are removed.

Done (what t32 proves without store signing): a PR from the ios branch into `hosted-library-adoption` that builds Release for iPhone and Mac Catalyst against login-billing v0.28.0, passes the app's unit tests, and runs on the simulator against the coordinator's staging server (t37): sign in with Apple, start, state the paid date, link code, export, the deletion order. Outside t32: a real device, a Sandbox purchase, TestFlight upload (release steps below).

## Android app (Crow)

Own diagram: `android/docs/android-function-dataflow.md`. No Android job in the public CI: the library package is private, so Crow builds and tests on his seat (`android/scripts/fetch-library.sh`).

Scope v1: Google sign-in through the library, device key and signed requests, Play purchase and restore with reportPaidUntil (launch, foreground, after purchase, daily WorkManager), home control (rooms, devices, control, scene play, sync, automation on/off), vendor credential entry, admitting another device (QR scan and join link), claim of a legacy home (Google ID token from Credential Manager for the Web client, or e-mail + password), Alexa link code, export, account deletion, sign out, manage-subscription link. Later: scene and automation editors, groups, room management, analysis. Play = null in LocalConfig (no licence key). No own BillingClient; the library acknowledges purchases. Device key not backed up (allowBackup=false); the app says a new phone needs sign-in again or admission.

Done (what t33 proves without store signing): a PR from `android-app` into `hosted-library-adoption` that builds a debug and an unsigned release AAB against Kitepon.LoginBilling.Android 0.28.0, passes the app's tests, and runs on an emulator with Play services against the staging server (t37): Google sign-in, start, home control, state the paid date, link code, export, the deletion order. Outside t33: a real device, a test purchase with a licence tester, signing and the Play upload (release steps below).

## One release

Server, Apple app and Android app ship together on one login-billing version (and with the Stripe removal). Steps and their seats:

1. Server: the coordinator deploys with the Owner's approval of the window.
2. Apple: E.H. archives and signs with the manual "Yui App Store" profile and uploads to App Store Connect (TestFlight). Sky submits for review on the coordinator's instruction.
3. Android: Crow builds the unsigned release AAB. Sakura signs it with the upload key. Cielo uploads it to the internal track, and to production on the coordinator's instruction.
4. Owner: approves the release (Approval Box) after the coordinator's acceptance and Mint's ruling.
