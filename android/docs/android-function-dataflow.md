# Yui Android app: function, data-flow and state-transition diagrams

Scope: the Android app of hosted 結 (Yui), package `dev.kitepon.yuihome`, .NET 10 MAUI (Android only), minSdk 26, targetSdk 36. Owner of this file: the Android app role. The overall diagram and the server side are `docs/hosted-login-billing-contract.md`; this file is the app's own part and must agree with it.
Library: Kitepon.LoginBilling.Android (private; pinned in `Yui.csproj` and `android/scripts/fetch-library.sh`). Login-billing screen placement follows contract 1.76.
Before 1.0.6 (v1): sign-in, home control, vendor credentials, paid date, admit another device, claim, Alexa link code, export, account deletion. 1.0.6 adds the v2 screens (section 6): device detail, scene and automation editors, device groups, room management, analysis. The Release app points only at `https://yuihome.kitepon.dev`; the Debug build (`Account.Origin`, `#if DEBUG`, with cleartext allowed in `MainApplication`) points at `http://127.0.0.1:18869` (the library accepts http for loopback only), which `adb reverse tcp:18869` and a loopback relay on the build host carry to the staging container; the build carries no secret beyond what the library needs.

## 1. Connections

| Connection | Direction | Contract |
|---|---|---|
| Yui hosted API (`https://yuihome.kitepon.dev`) | out | signed requests (device key): `GET/POST /api/home` (ops: control, scene, sync, credentials, automation-toggle, and the v2 ops of section 6), `POST /api/keys/me`, `POST /api/home/paid-until`, `POST /api/claim`, the unsigned `GET /api/claim` (window `{open, until}`), `POST /api/alexa/link-code`, account-data delete and export routes (names per the contract, section 2) |
| Shared login/billing library, Android part | in-process | namespace `Kitepon.LoginBilling`: `LocalForm` (Play = null: this phone checks its own store only; `SignInLocalAsync(activity,provider)` ("apple" or "google"), `KeptSignIn`, `SignOutLocal`, `OwnPurchasesAsync`, `ProductDetailsAsync`, `PurchaseAsync` (acknowledges), `MakeRequestAsync`/`LocalRequest`, `IsLibraryQR`, `AnswerAsync`, `TakeAsync`) and `Keyholes(baseUrl=https://yuihome.kitepon.dev/api/, appId=dev.kitepon.yuihome)` (`EnsureUnboundKey`, `StartAsync`, `SendAddAsync`, `SignOutOthersAsync`, `LeaveAsync`, `DeleteKey`, `Header(method,url,body)`, `UseServerTime`). Both use the storage name default so they share one device key. Failures: `LoginBillingException(Code, Status)`. The app has no Play Billing code of its own |
| Google Credential Manager | out | second Google ID token for the claim only: `serverClientId` = yui-hosted Web client, with a nonce; sent to `POST /api/claim` as `{method:"google", idToken, nonce}` and nowhere else |
| Google Play Billing | via the library | product `dev.kitepon.yuihome.hosted`, base plans `monthly` (JPY 100), `annual` (JPY 1,000); the library acknowledges; the app never references BillingClient |
| Android Keystore | in/out | device key; no backup (`allowBackup=false`) |
| WorkManager | in | daily `reportPaidUntil` |
| Join link / QR | in | `https://login-billing.kitepon.dev/join/dev.kitepon.yuihome#lbw1:...` (a browser) or `#lbq4:` / `#lbr1:` as an App Link intent filter; a QR scanner of the app (Google Code Scanner, brought by the library package) hands every text to `LocalForm.IsLibraryQR`, then `AnswerAsync`. The confirm screen is the app's |
| Alexa | none from the app | the app only shows the 8-character link code the server made |

## 2. Functions

```mermaid
flowchart LR
  BootPage --> Account_StateAsync[Account.StateAsync]
  BootPage --> StartPage & TabsPage
  StartPage --> StartHereAsync --> StartFlow_ClaimFirstAsync[StartFlow.ClaimFirstAsync] --> ClaimPage & TabsPage
  StartPage --> JoinPage[JoinRequest]
  TabsPage --> HomePage & ScenesPage & AnalysisPage & SettingsPage
  HomePage & ScenesPage --> HomeStore --> YuiApi
  AnalysisPage & SettingsPage --> YuiApi
  SettingsPage --> AdmitDevice & JoinPage & RecoverParent & SignOut & DeleteAccount & Subscribe
  SettingsPage --> LeaveHome & SaveCredentials & MakeLinkCode & Export & RoomsPage
  HomePage --> DevicePage & RoomsPage
  ScenesPage --> SceneEditorPage & AutomationEditorPage & DeviceGroupsSection
  DevicePage & RoomsPage & SceneEditorPage & AutomationEditorPage & DeviceGroupsSection & SaveCredentials & MakeLinkCode & Export & DeleteAccount --> YuiApi
  AdmitDevice --> AnswerReplacement
  Subscribe --> Restore
  SignOut & LeaveHome & DeleteAccount & AnswerReplacement & Restore --> Library
  StartHereAsync & JoinPage & AdmitDevice & RecoverParent & Subscribe --> Library[Kitepon.LoginBilling]
  ReportPaidUntil --> Library & YuiApi
```

| Function | Job | Input | Output / connection |
|---|---|---|---|
| Android launch branding | Draw the Yui lantern on the launcher and the startup screen | Play Store artwork and a dark warm background | Android launcher (including adaptive masks) and `Maui.SplashTheme` |
| `AppStrings` (`Core/AppStrings.cs`) | Every app-owned UI word comes from the shared catalog (`docs/i18n-app-contract.md`), 43 LTR locales, packaged as assets `i18n/app-messages/<locale>.json` | `Resolve(preferred tags, yui_locale intent extra)` → one of the 43, else `en`; the library's Japanese cause words are used only under `ja` | `Use(locale, asset opener)` is called by `MainApplication.OnCreate` (process start, also the WorkManager worker) and by `MainActivity.OnCreate` before the first page (also after an Android per-app language change recreates the activity). `T(key, params)` falls back to `en` for a missing key; before `Use` it returns the key (no throw). Words are read at use, never cached in static fields. Pages take their words when built: when `Services/Localizer` loads a different locale while a page exists (activity recreated by a per-app language change, or a warm `yui_locale` intent in `OnNewIntent`), the window page is replaced by `BootPage`. Buttons wrap long words. Android's per-app list is `res/xml/locales_config.xml`; `supportsRtl=false` keeps the layout LTR. Server-supplied data (device, room, series names, connector errors) is shown as sent; the server's billing message is shown only under `ja` |
| `Account.StateAsync` | Restore a device session without asking the identity provider | Kept public key and signed `keys/me` | A registered key enters the home regardless of whether its sign-in is bound. A missing or unregistered key opens Layer 1. A failed check shows its error and a retry |
| `StartPage` / `StartHereAsync` | Layer 1: start or resume on this device, or open child join | Parent tap → query Play entitlement → existing entitlement or one native Play sheet using an eligible monthly offer → verify the purchased product → `EnsureUnboundKey` → `StartAsync` if unregistered (a fresh start); a key already registered (after a local sign-out) is a resume: `EnterHomeAsync` → `TabsPage`, never the claim screen | Same tap opens Play or starts the home, with zero Apple/Google sign-in. The one price line is read from Play (`SubscriptionOffersAsync`, monthly offer; no fixed string) and put policy text and links below both choices. Cancellation or an incomplete purchase leaves the person on Layer 1 |
| `YuiApi` | the only place that sends a request to Yui: builds the URL and body, adds the `Login-Billing-Key` value from `Keyholes.Header`; on 401 `{"error":"time_off","now":ms}` it calls `UseServerTime(now)` and signs once more, never a second retry. Signing (`Keyholes.Header`, serialised by one lock because the library was only used from the UI thread before), the wait and the JSON parse all run off the UI thread (`Task.Run`, `ConfigureAwait(false)`); every read takes a `CancellationToken`. The server sends machine codes only (`unauthorized`, `time_off`, `claim_proof_invalid`, `claim_window_closed`, `no_legacy_home`, `entry_has_home`, `claim_verifier_unavailable`, `bad_date`, `date_too_far_ahead`, `too_many_codes`, `bad_request`, `read_only`, `server_error`); `YuiApi.Words(code, status)` turns each into a catalog sentence and an unknown code into the status sentence, so no raw server text reaches a screen. `MeAsync` never turns 401 into a null role; `ClaimOpenAsync` is the one unsigned call and answers false on 404, a bad body or an unreachable server | op + fields | `HomeSnapshot` or `YuiApiException(status, japanese, code)` |
| `HomeStore` (`Services/HomeStore.cs`, `Account.Home`) | holds the last `HomeSnapshot` with the ETag and bytes of its `GET /api/home`; `RefreshAsync` sends `If-None-Match`, and a 304 or identical bytes return the same instance (a screen compares by reference and skips its rebuild); `Set` takes an op's answer (ETag unknown, next refresh unconditional); `Clear` (via `Account.Forget`) on sign-out, leave, account deletion, a join and 401 restart, and a refresh that finishes after a `Clear` keeps nothing | `YuiApi.HomeIfChangedAsync` | screens (rooms, devices, scenes, automations list with toggle); `HomePage` shows `Latest` at once on appear and refreshes behind it |
| `ControlDevice`, `PlayScene`, `SyncBrand`, `ToggleAutomation` | the ops of the iPhone client that v1 has | user tap | `YuiApi` |
| `SaveCredentials` | vendor keys per brand (Remo, SwitchBot, Tuya, Odelic, Daikin) | form | `op: credentials`; keys are never kept on the device after the call |
| `LoadGuard` (`Core/LoadGuard.cs`) | One per screen (`HomePage`, `AnalysisPage`): a new load cancels the one in flight (`CancellationTokenSource`) and a revision number drops any answer or failure that is no longer the latest, so overlapping taps never show stale data or a cancellation as an error | load fetch + apply | the screen's apply, only for the latest load |
| `ReportPaidUntil` | State the paid date | Paid Play purchase for this product → now + 31 days (`googleDays`) | Signed `POST /api/home/paid-until`. The start and subscription actions use the returned purchase. Launch, foreground, restore, and daily WorkManager read the store. failures stay visible or retry at the next trigger |
| `SettingsAction` | Every Settings button that calls the server (save, sync, link code, export, sign out, delete) | Tap | `Ui.RunInlineAsync`: the button is disabled with a spinner beside it and any failure text sits under that button, not in an alert; a 401 from sync, save, link code or export returns to the start; sign out, delete, leave and the other buttons follow section 7.1; the key is kept. `time_off` is not a 401 restart (the clock is corrected and the request signed once more). Confirmations (sign out, delete) stay dialogs; sign out first asks the server (`MeAsync`), so offline it fails with the text below and the device stays signed in. A down network reaches it as `HttpRequestException` (`YuiApi.Send` converts Android's `WebException`) or the library code `unreachable`; both read the catalog `error.network` |
| `Subscribe` / `Restore` | Buy monthly or annual in Settings and restore an existing subscription | Tap a Play offer, or restore | Native Play sheet directly, then report the verified purchase. Settings also links to subscription management. The device-loss and store-restoration notice sits below the start choices |
| `JoinRequest` | Layer 2: a new device joins an existing home | One Apple or Google tap → one `MakeRequestAsync(activity, provider, handOver: false)` → QR and selectable, copyable QR text → parent approval | On the same LAN the parent can scan the QR or paste its text. An explicit request for a code for a reply link uses `BoundCodeAsync` and its fresh identity proof. A taken add goes to `SendAddAsync`. Both provider configurations are available on Layer 2. The page text recommends a camera smartphone (the one used for purchase) beside the QR. Audiences of the library config: Web client, iOS/Mac Google client, Apple Services ID and the iOS bundle id `dev.kitepon.yuihome` (native Apple), so an iPhone/Mac child is accepted |
| `RecoverParent` | contract 1.69 c (§11.13): a registered child becomes the parent when the parent is lost; shown in settings only when `keys/me` says role child | user confirm, then a fresh same-account sign-in inside the library | `LocalForm.RecoverParentAsync(activity, kept provider, keyholes)` (`keys/recovery`, `keys/recover`; the token never reaches Yui); prior parent devices are signed out, other children stay; then restart |
| `AnswerReplacement` | A recovered parent answers a bound code when the replacement phone cannot be reached by LAN | A bound code pasted in Settings under Add another device | `AnswerReplacementCodeAsync` → sealed return link → replacement uses `TakeAsync` then `SendAddAsync` |
| `AdmitDevice` | A parent admits a device or approves handing over its parent role | Scan or paste in Settings → first sign-in if the Android parent key is unbound: the person chooses Apple or Google (action sheet), then `SignInAsync(activity, provider)` → `AnswerAsync` and confirmation. Apple's web return (library 0.31.8, contract 1.76) goes through Chrome's Auth Tab on `login-billing.kitepon.dev/apple-return` (library-owned `AuthTabActivity`, no product manifest/API change), so a frozen app is brought back by the result; loopback remains only for browsers without the Auth Tab | First sign-in binds the same key in place. A browser lbw1 goes through `keys/admit`. A registered child opens hand-over in Settings and requests with its kept account and `handOver: true`; the old parent approves, becomes a child and stays in the same home |
| `StartFlow.ClaimFirstAsync` | decide, once per fresh start, whether the claim screen comes before the home exists | after `StartHereAsync` returned `Fresh` (key just registered); `Resumed` skips this step | `GET /api/claim`: `open == true` → `ClaimPage`; otherwise (closed, 404, unreachable) → `Account.EnterHomeAsync` (the paid date, which makes the home) and `TabsPage`. Settings has no claim entry: once the home exists the server answers `entry_has_home` |
| `ClaimLegacyHome` (`ClaimPage`) | move a legacy home to the entry | Google: a second ID token from Credential Manager (`GetGoogleIdOption`, serverClientId = yui-hosted Web client, own nonce); e-mail: address + password; あとで = start a new home | `POST /api/claim` `{method:"google", idToken, nonce}` or `{method:"password", email, password}`. 200 → `EnterHomeAsync` → `TabsPage`. Each refusal is one inline catalog sentence and nothing is dropped or restarted: 403 `claim_proof_invalid` (retry), 404 `claim_window_closed` / `no_legacy_home`, 409 `entry_has_home`, 503 `claim_verifier_unavailable`, 429 `too_many_attempts` (shown as the rate-limit sentence); 401 (device key only) shows its sentence too |
| `MakeLinkCode` | Alexa linking code | user tap | `POST /api/alexa/link-code` → `{code, expiresInSeconds: 600}`; 429 → message |
| `Export` | data export | user tap | `GET /api/account-data` → JSON written to `CacheDirectory/yui-export.json` and handed to the system share sheet; the file is deleted when Yui is resumed after the share sheet (`Window.Resumed`; `RequestAsync` returns when the chooser opens, before the target has read it) or at once if the share fails, at `Account` construction (start), and in `Account.Forget` (sign-out, leave, account deletion, 401); no vendor secrets |
| `DeleteAccount` | delete an entry, in this order | user confirm | `AccountDeletion.RunAsync` first asks `keys/me` for the live role. Unknown role, 401 or unreachable: nothing is deleted, the person sees one inline sentence and retries. Parent: 1 `DELETE /api/account-data`; 2 `SignOutOthersAsync`; 3 `LeaveAsync`; 4 `DeleteKey` + `SignOutLocal` + `Forget`. Child: only 3 and 4 (the home and other devices stay; the server also answers 403 `not_parent` to a child's step 1). Step 1 fails: stop, the person retries. A later step fails: the data is already gone, retry the rest. The Settings caption and the dialog follow the role; an unknown role shows neither a parent caption nor a dialog |

## 3. Data flows

```mermaid
flowchart LR
  Person --> App
  Play[Google Play] -->|purchases, offers| Library[login/billing library] --> App
  IdP[Apple / Google sign-in] -->|proof| Library
  Keystore[(Android Keystore)] <--> Library
  App -->|signed requests, paid-until| Yui[Yui hosted API]
  Yui -->|HomeSnapshot, analysis, link code, export| App
  App -->|claim: second ID token or e-mail| Yui
  Child[joining device] <-->|QR, LAN or return link| Parent[parent device]
```

0. **Launch.** `BootPage` asks `keys/me` once (`Account.StateAsync`, which remembers Ready); the paid-date report that follows, and every foreground return, use that remembered state (`CachedStateAsync`) and ask again only when nothing is remembered (signed out locally) or after a 401 (`Account.Forget`). The claim-before-home order of Start is untouched.
1. **Start.** Primary tap → library Play entitlement or paid purchase → unbound Android Keystore key → signed start and paid date → home. Yui receives no identity-provider token on this path.
2. **Home control.** Screen → `HomeStore` → `YuiApi` → signed request → Yui → `HomeSnapshot` → screen. Paid gate: a lapsed home returns read-only; the app shows it and keeps showing the data.
3. **Paid date.** Play (device) → `OwnPurchasesAsync()` → `ReportPaidUntil` → `POST /api/home/paid-until` → `homes.paid_until`. Nothing flows back to Play.
4. **Claim.** Fresh start only: key registered → `GET /api/claim` → if open, Credential Manager (second ID token) or e-mail form → `POST /api/claim` → home re-keyed to the entry → paid date (`EnterHomeAsync`) → tabs. If not open, the paid date and tabs follow at once. While `ClaimPage` is open, a return to the foreground (`Window.Resumed` → `ReportPaidUntil`) or a process restart states the paid date, which makes the home; the claim is then lost (`entry_has_home`, section 7.2).
5. **Join and hand-over.** Child request or registered child’s Settings hand-over → locally checked provider proof and QR/text → parent’s Add another device in Settings → optional first-time binding of the existing key → approval → child sends add to the server. Hand-over moves the role within the existing entry. Browser admission uses the library’s `keys/admit`. Network, purchase and identity waits show progress and results beside the initiating controls.
6. **Alexa.** `MakeLinkCode` → code on screen → person types it on the linking page.
7. **Deletion.** The confirmation dialog states what is lost (for a 管理端末: the home, Alexa links and every other device key; the subscription is cancelled in Google Play) → `DeleteAccount` (order above; the dialog for a 追加端末 says only this device leaves).
8. **Launch branding.** The canonical [Play Store PNG](../../docs/assets/play-store-icon-512.png) → MAUI adaptive foreground and splash image. The foreground occupies the central 72 dp of the 108 dp layer so the normal launcher viewport preserves the store composition. The dark warm backing fills the surrounding area. Android applies its launcher shape at display time.

## 4. Data ownership on the device

| Data | Where | Notes |
|---|---|---|
| device key | Android Keystore (library) | never exported, no backup |
| `HomeSnapshot` | memory only (`HomeStore`) | no disk copy; cleared with the session |
| analysis ranges | memory only (`AnalysisPage`) | each range kept 60 s (`ExpiringCache`); the reload button and pull-to-refresh always ask the server |
| vendor credentials | typed into a form, sent, cleared | never stored on the device |
| paid-date job state | WorkManager | no purchase token or store id stored by the app |
| purchase tokens, store accounts | Google Play and the library | never sent to Yui |

## 5. Failure handling

- No network: the screen says so and the action is not performed; no queue in v1.
- 401: the device key and the kept sign-in stay. Home, rooms, scenes, device, editor and analysis loads and actions and the Settings sync, save, link-code and export buttons restart to the start screen; the paid-date report only drops the cached session; the Settings role and home load, the device-card and subscription buttons and the claim screen only show the sentence. Sign out, leave and delete read `keys/me` through `TryMeAsync`, which takes a 401 as no role (section 7.1). 403 on a paid date: the key is not in the home's entry, message only.
- Paid date lapsed (more than 7 days): the home is read-only; the app shows the state and the Subscribe button.
- Claim: each refusal shows its own catalog sentence (section 2); retry or あとで is allowed.
- Unknown state is never a reason to stop; the app shows what it knows and the error text.

## 6. Screens and four-tab parity (1.0.6)

| Function | Job | Contract |
|---|---|---|
| `Theme` (`Services/Theme.cs`, `Resources/Styles`) | One calm dark/amber look on every screen | bg `#0F0E0C`, fg `#F2EFE9`, muted `#9E978B`, filled amber primary `#E5A94C` with `#1A1610` text, bordered secondary, text-link footers, destructive text `#FF8F80` (>= 4.5:1 on bg and surface). No stock `#512BD4` |
| `StartPage` | Layer 1 with lantern icon, title 結, tagline, two buttons, then strictly below them: price line, auto-renewal disclosure, zero-PII notice, 利用規約 / プライバシーポリシー links | Poli's strings verbatim (price line from Play: free-phase variant or standard); no modal, no checkbox |
| `TabsPage` | Four tabs, as Apple: 家 (rooms and devices, 場所を管理) / 場面 (scenes, automations, device groups) / 分析 (readings and automation events) / 接続 (Settings) | Same ops as the Apple and Web clients |
| `DevicePage` | Device detail: on/off, light brightness, curtain position, AC mode/temperature/humidity/fan/swing, sensor readings, IR button, rename and room move | `op: control` (patch), `op: device-meta` |
| `RoomsPage` | Add, rename, remove and reorder rooms | `room-add`, `room-rename`, `room-remove`, `reorder` |
| `ScenesPage`, `SceneEditorPage` | Run, create, edit, remove, reorder scenes | `scene`, `scene-save`, `scene-remove`, `reorder` |
| `AutomationEditorPage` | Create, edit, run, remove, toggle, reorder automations (time / device / scene / sensor triggers, actions) | `automation-*`, `reorder` |
| `DeviceGroupsSection` / editor | Create, edit, remove device groups (lock minutes) | `group-save`, `group-remove` |
| `AnalysisPage` | Chart device readings and list automation events for 24 hours / 7 / 14 days (the server keeps 14 days); the range and selections persist in Preferences. A range change keeps the previous charts on screen with the spinner beside the reload button; a range read less than 60 s ago comes from memory; timestamps are parsed off the UI thread; overlapping loads go through `LoadGuard` | `GET /api/analysis` |
| `SettingsPage` | Account, 管理端末 / 追加端末 section, Alexa (link code), subscription, connections with token guides, data export, ログアウト, アカウントを削除, links (利用規約, プライバシーポリシー, 特定商取引法に基づく表記, サポート, the version line) | Role terms: 管理端末 (parent) and 追加端末 (child); 管理を引き継ぐ (hand-over); 管理端末に切り替える (recover). No raw 親/子 |
| Subscription view | `SubscriptionView.Decide(role, billing, paidOnPlay)`: an 追加端末 reads `GET /api/home` `billing` (active: 「この家の契約は有効です」); a 管理端末 sees purchase buttons only while the home billing is not active and it has no Play purchase; an unknown role (or unread billing) shows a retry, never a purchase; purchase is never called by an 追加端末 | `Billing.Active` |
| `SignOut` | Non-destructive: only the local sign-in is dropped; the key stays in the home on the server and the other devices keep working. The screen says what stays. It never calls `LeaveAsync`. Offline it does nothing (the server is asked first). The flag `signed_out_locally` (Preferences) makes the next launch show the start screen; `StartHereAsync`, a join or leaving clears it. Leaving the home (「この家から外れる」, 追加端末 only) and account deletion remain separate, explicit actions | replaces the old "sign out leaves the entry" |
| `RecoverParent` | Null-safe: no kept sign-in shows a message instead of throwing | `Local.KeptSignIn()` checked |
| `Ui.Describe` | A cancelled sign-in (`signin_cancelled` / `cancelled`) reads `join.loginCancelled` and opens no failure alert; every other unmapped error becomes plain guidance in the person's locale; no internal code in the text. Beside a return link only `join.replyLinkCopied` is shown (the cause code goes to the log) | F8 |
| Inputs | Token, secret, IP and join-code fields: no text prediction, no spell check, a persistent visible label above each; the data-center picker is labelled | F8 |

## 7. State transitions (state x event -> next state)

Current behaviour of the app. A failure or a cancelled step leaves the state unchanged unless a row says otherwise. "Restart" is `Ui.Restart` (forget the cached session and home, open `BootPage`).

### 7.1 Session

What is stored on the device: the Keystore key (library), the kept sign-in (library), the `signed_out_locally` flag (Preferences). Registration, role and billing are the server's and are read live; `Account.ready` is a memory-only cache.

| State | Meaning | First screen at launch |
|---|---|---|
| NO_KEY | no device key | StartPage |
| UNREGISTERED | key kept, `keys/me` answers 401: never registered, removed by another device, or after Leave elsewhere | StartPage |
| REGISTERED | key is in an entry, role parent or child, flag clear; the home is writable or LAPSED | TabsPage |
| LAPSED | REGISTERED with `billing.active == false` | TabsPage with the read-only banner |
| SIGNED_OUT | flag set; the key stays in its entry | StartPage, without asking `keys/me` for the screen |

| State | Event | Next state |
|---|---|---|
| any with a key | launch, flag clear, `keys/me` fails (network, server) | BootPage with the sentence and Retry -> same check |
| NO_KEY, UNREGISTERED | start: purchase found or bought, `StartAsync` ok | REGISTERED (fresh, section 7.2) |
| NO_KEY, UNREGISTERED | start: purchase cancelled or incomplete, or any failure | unchanged, StartPage (a key made by `EnsureUnboundKey` is kept: UNREGISTERED) |
| SIGNED_OUT | start: purchase ok, key still registered | REGISTERED (resumed; flag cleared; no claim) |
| SIGNED_OUT | start: purchase ok, key no longer registered | REGISTERED (fresh; flag cleared) |
| NO_KEY, UNREGISTERED, SIGNED_OUT | join approved and `SendAddAsync` ok | REGISTERED in the parent's entry (flag cleared) -> Restart |
| REGISTERED | sign out confirmed, server reachable | SIGNED_OUT -> StartPage |
| REGISTERED | sign out offline | unchanged, sentence beside the button |
| REGISTERED child | Leave home confirmed, `keys/me` and leave ok | UNREGISTERED, kept sign-in dropped -> Restart |
| REGISTERED child | hand-over approved by the old parent (`SendAddAsync` ok) | REGISTERED parent |
| REGISTERED child | switch to admin (`RecoverParentAsync`) ok | REGISTERED parent -> Restart; prior parents are removed |
| REGISTERED parent | approves a hand-over | stays on AdmitPage (READY); REGISTERED child only once the requesting device has run `SendAddAsync` (not while a return link is unredeemed) |
| REGISTERED parent | sign out other devices | unchanged here; the others become UNREGISTERED |
| REGISTERED parent | delete account: data, sign out others, leave all ok | NO_KEY -> Restart |
| REGISTERED child | delete account: leave ok | NO_KEY -> Restart (the home stays) |
| REGISTERED | delete account: role unknown, or data deletion fails | unchanged |
| REGISTERED parent | delete account: a step after data deletion fails | REGISTERED, data gone; the person retries |
| REGISTERED | 401 (not `time_off`) from a home, rooms, scenes, device, editor or analysis load or action, or the Settings sync, save, link code or export button | Restart -> UNREGISTERED -> StartPage |
| REGISTERED, key already removed | sign out confirmed (`keys/me` 401) | SIGNED_OUT -> StartPage; the next start registers afresh |
| REGISTERED, key already removed | delete account: `keys/me` 401 | unchanged, role-unknown sentence inline; only a 401 on the data deletion itself restarts |
| REGISTERED child, key already removed | Leave home confirmed | `LeaveAsync` is still called; its library refusal is shown inline, unchanged |
| REGISTERED parent | delete account: the library refuses signing out others or leaving | unchanged screen, sentence inline |
| REGISTERED | 401 from the paid-date report | cache forgotten; the screen stays until the next check |
| REGISTERED | 401 from the Settings role or home load, or from the device-card or subscription buttons | unchanged screen, sentence inline |
| any | 401 `time_off` | clock corrected and the request signed once more; a second refusal is a failure sentence |
| REGISTERED | home read says `billing.active == false` | LAPSED |
| LAPSED | write op | LAPSED, `read_only` sentence |
| LAPSED (parent) | purchase, restore, launch or foreground with a Play purchase -> paid date accepted | REGISTERED at the next home read |
| LAPSED (child) | a parent device states the paid date | REGISTERED at the next home read |
| any | process killed or per-app language change | stored state only; `BootPage` decides again as in the first table |

### 7.2 Start and legacy claim

| State | Event | Next state |
|---|---|---|
| StartPage | tap start | PURCHASING (buttons disabled) |
| PURCHASING | cancelled or failed | StartPage with the sentence |
| PURCHASING | key already registered | paid date -> TabsPage |
| PURCHASING | registered now (fresh), `GET /api/claim` open | ClaimPage (no home yet) |
| PURCHASING | fresh, claim closed, 404 or unreachable | paid date makes the home -> TabsPage |
| PURCHASING | the paid-date call fails after registration | StartPage with the sentence; the next start is resumed (no claim); a return to the foreground states the paid date without leaving StartPage, and a restart opens TabsPage |
| ClaimPage | Google or e-mail proof accepted | done dialog -> paid date -> TabsPage |
| ClaimPage | the paid-date call fails after the proof or after skip | ClaimPage with the sentence; skip, a foreground return or a restart states it again |
| ClaimPage | proof cancelled or refused | ClaimPage |
| ClaimPage | skip | paid date -> TabsPage |
| ClaimPage | process killed, or language change | TabsPage (the key is registered); the launch paid-date report makes the home, and the claim is not offered again |
| ClaimPage | app returns to the foreground | stays; `PaidDate.ReportAsync` states the paid date, which makes the home, so a later claim is answered `entry_has_home` |

### 7.3 Join and hand-over (the requesting device)

The request object lives only in the page's memory.

| State | Event | Next state |
|---|---|---|
| CHOOSE | Apple or Google (hand-over: the kept provider) and the request is made | WAITING (QR and code shown) |
| CHOOSE | hand-over with no kept sign-in, or the sign-in is cancelled or fails | CHOOSE with the sentence |
| WAITING | make a remote code | WAITING (bound code shown) |
| CHOOSE, WAITING | a `#lbr1:` link arrives -> `TakeAsync` | SENDING |
| WAITING | approval arrives over the LAN | SENDING |
| WAITING | outcome without an add | CHOOSE, "approval failed" |
| WAITING | the wait fails | request dropped, CHOOSE with the sentence |
| SENDING | `SendAddAsync` ok | REGISTERED -> Restart (hand-over closes the modal first) |
| SENDING | it fails | LAN path: CHOOSE with the sentence. Return-link path: the sentence, and the page stays as it was (WAITING with the QR, or CHOOSE) |
| CHOOSE, WAITING | back | request disposed; join: Restart; hand-over: Settings |
| any | process killed | the request is gone; launch decides by section 7.1. A link that arrives before a page takes links waits in memory and is consumed by the first page that does. After a launch that is TabsPage, which drops a `#lbr1:` link, so the hand-over return link of a registered child is lost |

### 7.4 Admit (the parent device)

| State | Event | Next state |
|---|---|---|
| READY | QR scanned | CHECK |
| READY | join link tapped, or code pasted | READY with the text in the field |
| READY | submit the code | CHECK |
| READY | replace after recovery (bound code), then allow | return link copied, READY |
| READY | replace after recovery, then stop | READY, no sentence |
| READY | scan cancelled | READY |
| CHECK | unreadable text, or this device is not a parent | READY with the sentence |
| CHECK | no kept sign-in | pick Apple or Google -> sign in -> CONFIRM; cancel -> READY |
| CHECK | kept sign-in | CONFIRM |
| CONFIRM | allow | answer sent: READY "admitted", "no subscription", or return link copied |
| CONFIRM | stop | READY "cancelled" |
| any | failure or process killed | READY / section 7.1; nothing is kept by the app |
