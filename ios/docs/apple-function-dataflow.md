# Yui Apple app (ios/): function and data-flow diagram

Module: `docs/architecture/modules/apple-app/module.json`. Overall contract: `docs/hosted-login-billing-contract.md` (section numbers below are its). Library: login-billing Swift part, tag v0.31.8 exact (SwiftPM, product `LoginBilling`).
Screen placement follows login-billing contract 1.75. The v0.31.1 tag implements the unbound-key API. The existing optional legacy claim precedes the first home read or paid-date report, which can allocate the home row.
Scope: one app (iPhone, iPad, Mac Catalyst), hosted origin `https://yuihome.kitepon.dev` only. Self-hosters use the Web UI. No secret in the build beyond what the library needs (Services ID, bundle id, Google iOS client id are public identifiers).

## 1. Connections

| Connection | Direction | Contract |
|---|---|---|
| Hosted API (home, devices, rooms, scenes, automations) | out | every call carries `Login-Billing-Key` (library `KeyholeClient.header`); 401 `time_off`: `useServerTime(now)`, sign again once; other 401: the device is signed out of this entry |
| `keys/*` (start, accept, admit, others, leave) | out | only through `KeyholeClient` (library) |
| `POST /api/home/paid-until` | out | `{"paidUntil": ms}` → 200 `{"paidUntil": ms or null}`; 400 `bad_date` / `date_too_far_ahead`; 404 no home |
| `GET /api/claim` | out | unauthenticated → 200 `{"open": true\|false, "until"}` or 404 not hosted; read once right after `keys/start`: only `open == true` sets the claim phase (closed, 404 or unreachable go straight to the home) |
| `POST /api/claim` | out | `{"method":"apple"\|"google","idToken","nonce"}` or `{"method":"password","email","password"}`; 200 ok; 401 `unauthorized`/`time_off` (device key only → signed out); 403 `claim_proof_invalid` (old login failed; the key and the claim screen stay); 404 `claim_window_closed`/`no_legacy_home`; 409 `entry_has_home`; 503 `claim_verifier_unavailable` |
| `POST /api/alexa/link-code` | out | → `{"code","expiresInSeconds":600}`; 429 |
| `DELETE /api/account-data` | out | 200 deleted; 404 no home (continue) |
| `GET /api/account-data` | out | home JSON (shape of `GET /api/home`, no vendor secrets) → shared as a file |
| Apple (ASAuthorization, StoreKit, App Store) | on device | sign-in token never leaves the library; store data is read on the device only |
| Google (ID token for the claim only) | on device | `TeamProof.google(clientId: yui-hosted iOS client, anchor:)`; the token goes to `/api/claim` and nowhere else |
| Another device on the same network | peer | the library's local form (lbq4/lbw1/lbr1), Network.framework; Mac enters the code by pasting; iPhone and iPad can also scan |
| Join link (opened in the app) | in | `applinks:login-billing.kitepon.dev` → `onOpenURL` → library `isLibraryQR` / `answer` / `take` |

## 2. Functions

| Function | Job | Input / owner | Output / connection |
|---|---|---|---|
| `Hosted` and `SessionStore.phase` | Hold the library client and form, and show the start, legacy claim, or home screen as the entry changes | one Keychain key; an explicit local sign-out hides a retained key until the next start or join | resume reads `keys/me`; an unknown key returns to the start screen; existing entries load their home |
| Layer 1 (`LoginView`, contract 1.75) | Start/resume and join, both without provider sign-in | Start checks current StoreKit entitlement; otherwise opens the monthly product directly in StoreKit; the annual plan remains in Settings. Price and trial eligibility come from StoreKit. | A verified purchase or active entitlement → `ensureUnboundKey()` → `keys/start` for a new keyhole. While the legacy claim flow applies, open it before loading the new home. Top to bottom: title `家に、ただいま。`, one-line purpose `家の照明やエアコンをまとめて操作`, the filled start button, the bordered `別の端末から参加する` button directly under it. Below both buttons (zero modal, zero checkbox; Poli's canonical strings, `LoginNotice`): price line (`LoginNotice.price`: intro-eligible or monthly auto-renewal), `subscriptionDisclosure` (24-hour cancel rule, App Store settings), `dataLoss` (zero-PII, restore via App Store), then Terms and Privacy links. The brand mark is the canonical amber paper lantern (`Lantern.imageset`, same image as `AppIcon.png` and `docs/assets/play-store-icon-512.png`). |
| User-facing role words (F7) | The UI never says 親 / 子. Library role `parent` is shown as 管理端末, `child` as 追加端末; hand-over is 管理を引き継ぐ, recoverParent is 管理端末に切り替える | `KeyholeRole` from `refreshRole` | `JoinAnswerView` shows 管理端末を引き継ぎました。この端末は追加端末になります。 when the confirmed role is `.parent`; `ログアウト` (`signOut`) is non-destructive and says so: only this device's sign-in goes, the home data and other devices stay |
| Household billing state (F5, F11) | Every device of a paid home shows the household subscription; nobody buys it twice | `GET /api/home` `billing` → `HomeSnapshot.billing` → `SessionStore.householdActive` (`status == "active"`) | `SettingsView.billingCard`: `role == .child` → この家の契約は有効です, no purchase or restore button; 管理端末 with `householdActive` and no own entitlement (after hand-over or another OS's purchase) → この家の契約は有効です, no purchase buttons, restore stays; `SessionStore.purchase` returns at once for `.child` or `householdActive` |
| Error words (F8, F12) | One place turns an error into a sentence | `SessionStore.words`: `URLError`/`network` → offline words; library code → `LocalWords.ja`; `YuiError` → its sentence; anything else → `fallbackWords`. Server bodies: `ServerWords` (`YuiClient.swift`) maps the contract's machine codes (`unauthorized`, `time_off`, `claim_*`, `no_legacy_home`, `entry_has_home`, `bad_date`, `date_too_far_ahead`, `too_many_codes`, `bad_request`, `read_only`, `server_error`) to Japanese; any other body → `ServerWords.fallback` (= `fallbackWords`) | no raw code, no system `localizedDescription` reaches a screen (`homeRefreshError`, `analysisError`, automation editor use `words`) |
| Settings about (F4) | Legal and support links and the running app version | `helpLink` paths `/terms`, `/privacy`, `/legal`, `/support`; `CFBundleShortVersionString` from the app bundle | links to `https://yuihome.kitepon.dev<path>`; a `バージョン 1.0.6` line under them |
| Settings device actions | Bind an unbound parent before it answers; let a registered child request hand-over or lost-parent recovery | Add another device → `signInLocal("apple")` only if the parent has no kept sign-in. The first binding preserves the key. | The parent scans or pastes in `JoinAnswerView`. The child opens `JoinWantView(handOver: true)` from Settings, using the registered provider. |
| Sign-in presentation (state transition) | Every library sign-in (`makeRequest`, `signInLocal`, `claim`, `recoverParent`) shows Apple's or Google's panel | `Hosted.anchor()` = the window of the topmost presented controller (the sheet when one is open), never the scene's key window beneath it; a sheet's sign-in state `idle → signing in → (QR \| failed \| cancelled)` and `signing in` always has the visible "やめる" exit | the panel shows above our own sheet on iPhone, iPad and Mac Catalyst; "やめる" (or closing the sheet) cancels the task → `signin_cancelled` → back to the vendor choice; a credential that arrives after the cancel is dropped by the library (`finish` after cancel is a no-op) |
| Layer 2 (`JoinWantView`) | Child joining only, with Apple or Google; no hand-over control | vendor button calls `makeRequest(provider:)` without prior `signInLocal` | QR and copyable code, available immediately after the one sign-in |
| Parent hand-over (§11.13) | The working parent transfers its role to a registered child | child's Settings → `makeRequest(provider:, handOver: true)`; working parent's Settings → `answer` and approve the parent role | new parent sends `add` to the same entry; the old parent becomes a child; other children stay registered |
| Child → parent (§11.13) | Recover when the old parent is lost or broken | Settings → `recoverParent` using the registered provider | former parents leave; the action is shown only to a registered child |
| Replacement code answer (§11.13) | recovered parent without the store purchase | `JoinAnswerView`: when `answer` is `.noPurchase`, the pasted code goes to `form.answerReplacementCode` → sealed return link shown as "相手の端末を開く" | return link opened on the replacement → `take` |
| Join, wanting device | iPad/Mac/second device joins an entry | `makeRequest(provider:"apple"\|"google")` (the parent's vendor; Google uses `LocalRules.googleClientId` = the yui-hosted iOS client) → show `qr` with its join code as selectable text and a copy button (Contract 1.70 §11.12): `request.qr` immediately as selectable/copyable text, accepted by `answer(qr:)` when pasted. Offer the separate replacement code from `boundCode()` only on an explicit tap; it requires a fresh sign-in; `awaitOutcome()`; `sendAdd` | joined or refused outcome shown in words (`LocalWords.ja`) |
| Join, answering device | the parent admits a child (Android or Apple; `Hosted.audiences` = bundle id, Services ID `dev.kitepon.yuihome.web`, Google Web and iOS clients, so Android join QRs verify) | `QRScannerView` (iOS/iPadOS; the camera needs `NSCameraUsageDescription` in `Info.plist`, without it iOS kills the app when the scanner opens), pasted or opened text (iOS/iPadOS/Mac) → `isLibraryQR` → `answer(qr:confirm:)`; `lbr1` → `take` | `.sent / .noPurchase / .declined / .returnLink`; the confirm screen names the role |
| `YuiClient.send` (changed) | the only place a request is signed | `KeyholeClient.header(method:url:body:)` | replaces the Bearer token; retry once on `time_off` |
| `SessionStore.reportPaidUntil` + `PaidUntil.ownEnd` (new) | the only writer of the date from this device | the latest `expirationDate` of StoreKit's verified, unrevoked current entitlements of the two product ids (StoreKit's own verification; the library's `verifyAppleTransaction` is not used because it refuses a local or Xcode-signed transaction and needs Apple's root); a renewal is finished here, a purchase by `purchaseLocal`; exempt (`freeAccounts` of the form, `form.paidUntil().store == "free"`): now + 390 days; no entitlement: nothing is sent, only the check time is kept | `POST /api/home/paid-until`. Runs at launch, foreground, after purchase or restore, and on `Transaction.updates`. Mac: launch and foreground only (7 days of grace cover it). iPhone/iPad: `BGAppRefreshTask` `dev.kitepon.yuihome.paid-until`, asked for in about 12 hours when the app goes to the background; its run states the date without a screen (`PaidUntil.stateInBackground`) |
| `Subscribe` (changed) | buy the plan directly from its button | `purchaseLocal(productId)` (library finishes the transaction; the app never finishes) with the two existing product ids `dev.kitepon.yuihome.subscription.monthly` and `.annual` | then `PaidUntilReporter`; `Product.products(for:)` is read for price and intro-offer text only |
| Restore | restore purchases | `AppStore.sync()` then `ownPurchases()` | `PaidUntilReporter` |
| Claim screen, shown once in `claiming` (only while `GET /api/claim` is open) | move a legacy home | a proof from the person: Apple (`TeamProof.apple`), Google (`TeamProof.google` with the yui-hosted iOS client), or e-mail + password; the provider token carries a nonce the app made | `POST /api/claim`; 403 / 404 / 409 / 503 each shown as its `ServerWords` sentence and the screen stays; failure is whole and can be retried; "start new" goes on without a claim |
| Alexa link code screen (new) | show the 8-character code | `POST /api/alexa/link-code` | code + 10-minute expiry + 429 sentence |
| Delete account (changed, E1) | contract section 2 order, by role | parent: 1 `DELETE /api/account-data` (stop on failure, retry allowed; 404 continues); 2 `signOutOthers()`; 3 `leave()`; 4 `signOutLocal()`. Child: only 3 and 4; the home is never deleted and `signOutOthers` is never called. The role is read first (`refreshRole`); unknown role stops with a sentence | the dialog text follows the role |
| Settings device actions B5 (new) | parent: "ほかの端末をログアウト" → `signOutOthers()`; child: "この家から外れる" (confirm) → `leave()` + `signOutLocal()` (the key goes; the home and other devices stay) | `SessionStore.signOutOthers/leaveHome` | `phase = .signedOut` after a child leaves |
| Add device sign-in (changed, §11.12) | the parent's first sign-in offers Apple or Google; the person chooses | `JoinAnswerView.bindParent(provider)` → `signInLocal(provider)`; a parent that already holds a sign-in goes straight on | the kept provider is reused afterwards |
| Settings feedback B7(d) (new) | one action at a time; spinner and error beside the pressed button | `SessionStore.act(id)` sets `pending` and `actionErrors[id]`; ids: save, export, signout, link, purchase, restore, recover, others, leave, delete. Offline (ruling 12 Dec): `SessionStore.words` maps `URLError` and library code `network` to 結のサーバーに接続できません。通信を確かめてください; `signOut` calls `client.me()` first and does nothing locally if it throws; purchase/restore errors go to `actionErrors` of the pressed button; the launch/foreground `reportPaidUntil` error goes to `actionErrors["paid"]`, shown in the billing card for every role (F4); `loadProducts` errors to `purchase` | `SettingsView.feedback(id)` |
| Account card (changed) | shows the real sign-in | `signedInProvider` = `keptSignIn()?.provider` read in `refreshRole` | "Appleでログイン中" / "Googleでログイン中" / "ログインなし（この端末の鍵だけで利用中）" |
| Export (new) | data export | `GET /api/account-data` | share sheet with the JSON file |
| Plan line (new) | "plan last checked" | the stored date's source: the last `PaidUntilReporter` result (date and when) | one line in Settings: paid until, last checked, 7-day grace |

Removed with this change: `GoogleSignIn.swift` and `AppleSignIn.swift` (server-mediated), e-mail/password sign-in and sign-up screens, `Keychain` bearer token, `ApplePurchaseRecovery`, server-made purchase attempts, `appAccountToken` flow, `billingStatus`, `AppleBillingAccount`, `registerAppleTransaction`. `Yui.storekit` and the billing tests are rewritten for `purchaseLocal`.

## 3. Data flows

1. **Start or resume.** StoreKit entitlement or verified purchase → retained or unbound device key (Keychain, this device only) → `keys/me` or `keys/start`. The first sign-in in Settings binds the same key. Yui learns only the keyhole.
2. **Join or hand over.** A requesting device signs in and shows its QR/code → the parent approves the displayed role → requesting device calls `sendAdd` → `keys/accept`. A browser child's lbw1 uses `admit`.
3. **Home calls.** Every call signed with `Login-Billing-Key`; the owner key is resolved on the server.
4. **Paid date.** Device StoreKit → library proof check → max date → `/api/home/paid-until`. Nothing flows back to a store.
5. **Claim.** New entry first (flow 1), then `GET /api/claim`; only when open, the legacy proof → `POST /api/claim`.
6. **Delete.** Parent: `account-data` delete → `keys/others` → `keys/leave` → key deleted. Child: `keys/leave` → key deleted only.

## 4. Data ownership on the device

| Data | Owner | Notes |
|---|---|---|
| device key, local record | library (`DeviceKeys`, `KeychainPassStore`) | Keychain, this device only, not synchronizable |
| paid date and the time it was checked | `PaidUntilReporter` (UserDefaults, a date only) | for the plan line only; the server's date decides |
| home snapshot | `HomeStore` (the rest of `SessionStore`) | memory only |
| Google ID token, Apple identity token | the claim screen | lives for one call; never stored or logged |
| e-mail + password for the claim | the claim screen | lives for one call |

## 5. Failure handling

- Bad or unknown key (401): the app shows signed-out and offers start or join; it deletes nothing.
- `time_off`: one re-sign; a second failure is shown as a clock error (`ServerWords` `time_off`), the key stays.
- Date from a stale phone lapses; after 7 days the home is read-only on the server (the app shows the plan line and a subscribe button; reading is never blocked by the app).
- A refund or cancel is seen only when the date runs out (the stated limit of the contract).
- The local network is denied: `local_network_denied` is shown with `LocalWords.ja` and a Settings button.
- A library `LoginBillingError` is shown by its code; no token, subject, e-mail or name is logged.

Debug only: `Hosted.origin` takes the launch argument `-yui-origin <url>` (staging through a loopback forward, `http://127.0.0.1:18869`); Release always uses `https://yuihome.kitepon.dev`. `Hosted.client` and `YuiClient` read the same origin.
