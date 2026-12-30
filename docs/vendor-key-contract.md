# Vendor keys on hosted Yui: function, data-flow and state contract (design, not built)

Owner's choice, 2026-12-30: on hosted Yui a user's vendor keys are opened and used only inside the BellTeam authentication module. Nothing here is built before the audit passes (`privacy-protection/privacy/yui-keys-audit`).

- Module side (port, actions, audit lines): `auth-mediation/yui-vendor-keys.md` (Rai). This file does not repeat it.
- Self-hosted Yui is unchanged: it has no module, keeps `HOME_SECRETS_KEY` and calls the vendors itself.

## Connections
| Connection | Direction | Contract |
|---|---|---|
| App, browser | in | a key is typed once (`POST /api/home`, `credentials` or `push`); it is never sent back, only a "saved" flag |
| Authentication module, socket `/auth/yuihome.sock` | out | op `vendor` (typed actions), hosted only. Plus `wrap`/`unwrap` of the home key, which then encrypts only the backup copy ([home-key-contract.md](home-key-contract.md)): item `yui-home` until step 3 of the switch, `wrapkey yui-backup` afterwards |
| SwitchBot, Nature Remo, Tuya cloud | out, self-hosted only | in-process calls with the user's key |
| LAN relay `yuihome-tuya-lan` | out | finished frames only, as today; LAN owner's home only |
| SQLite `homes.credentials_enc` | in/out | see "Stored form" |

## Functions
```mermaid
flowchart LR
  S["settings: save a key"] --> K["vendor-keys: seal / keep"]
  K --> DB[("homes.credentials_enc")]
  R["runner, 60 s"] --> P
  C["control, scene, Alexa"] --> P
  Y["sync"] --> P
  L["LAN read / control"] --> P
  DB --> P["vendor port"]
  P -->|"self-hosted: direct"| V["SwitchBot / Remo / Tuya"]
  P -->|"hosted: sealed blob + typed action"| M["authentication module"]
  L -->|"finished frames"| RL["LAN relay"]
```

| Function | Job | Input | Output |
|---|---|---|---|
| vendor port | the one way to a vendor. Reads go out as `batch` with purpose `poll` (runner) or `sync`, at most 256 per call; more are split. Two implementations of the same typed actions: `direct` and `sealed` | home id, stored keys, action | projected fields, or an error code |
| device mapping (`switchbot.ts`, `remo.ts`, `tuya.ts`) | turns answers into devices and a change into a command. Shared by both builds; loses its `fetch` and its key parameters | projected fields | devices, commands |
| vendor-keys | saves what the user typed: hosted seals it at once and drops the plain text | typed fields, stored blob | new stored form |
| LAN client (`tuya-lan.ts`) | keeps discovery, per-device order and the DP map; asks the port to encode and decode frames | device, DP values | device state |

## Stored form
| Build | `homes.credentials_enc` |
|---|---|
| self-hosted | as today: AES-256-GCM of the whole JSON under `HOME_SECRETS_KEY` |
| hosted | JSON `{"format":2,"switchbot","remo","tuya","tuyaRegion","tuyaLocal":{"<deviceId>":{"sealed","dps"}}}`. Every key is a module blob bound to `homes.id` and its kind |

- Same column, so deletion, joining entries, claims and the backup copy cover it with no further code. `homes.id` survives all of them; the owner id does not, so it is not used in the aad.
- The Tuya user id is an account identifier of a person. It is sealed inside `tuya`, not stored in the clear. The region and the DP map are not personal and stay readable.
- Local keys are kept only for the LAN owner's home. Today every home that syncs Smart Life stores them, though no other home can use them.
- When the module answers with `resealed` (its key was rotated), Yui replaces that blob only if the stored one is still the one it sent.
- A sync writes only what it learned (region, local keys), never the user's keys, so a key saved during a slow sync is not undone.

## States of one stored key (hosted)
| State | Event | Next state |
|---|---|---|
| none | user saves a key, sealed | sealed |
| none | user saves, module unavailable | none; the screen says the key was not saved, the typed text stays in the field |
| sealed | user saves some fields, leaves others empty | sealed; the module merges them into the blob, Yui never sees the rest |
| sealed | the module answers `bad_blob` | sealed, shown as "enter this key again"; the blob is not deleted |
| sealed | home deleted | gone, and out of the backup copy at once |
| old form (before the switch) | migration | sealed |
| old form | migration fails | old form, tried again at the next start; control goes on with the old form until then |

## Calls while the module is unavailable
| Entry | Behaviour | Recovery |
|---|---|---|
| sign-in, reading the home, editing rooms, scenes and automations, paid date, account deletion, Alexa discovery | works, no vendor key is needed | none needed |
| control from the app or Alexa | fails at once with a message; saved state unchanged; **never sent later** | the next tap |
| scene, automation | the failed device is recorded, the others go on, as today | next tick or tap; a time trigger that passed is not repeated |
| runner sensor read | last values stay, and conditions are judged on them, as today when a vendor is down | next tick |
| sync | the card shows the error, devices stay | the user syncs again |
| server start | needs the home key for the backup copy, as today | Docker restarts it until the module is up |

A command whose answer did not arrive in time may have been carried out. The message says that it could not be confirmed, and Yui does not send it again. The Remo client resends a signal after any failure today; it will do so only when the vendor answered that the signal does not exist.

## Switch and migration (hosted, one release)
The home key's item name becomes part of the stored row and of the copy's `item` field; a copy or row that names another item than the current one is refused, except in step 3 itself.

1. The new version reads both forms. It seals nothing until told: `YUI_SEAL_VENDOR_KEYS` names one home id for the trial (the Owner's), then `all`. At start, before requests are answered, it seals the named homes, each in one transaction. A home whose keys are sealed never goes back.
2. Check on the live service: a poll, one control, one scene, one automation, Alexa, the Owner's LAN devices.
3. When no old form is left: make a new home key, wrapped under the **new** module item `wrapkey yui-backup` (Sakura makes it and its grants), store it, clear the freed pages (`VACUUM`, WAL checkpoint), push the backup and read it back. A test restore from it must open a home and must hold vendor keys only as sealed blobs.
4. Yui's `wrap` and `unwrap` grants on `yui-home` are revoked. A new home key alone would not be enough: every older copy and database file carries its own wrapped key, so whoever may unwrap `yui-home` could still open them (Miranda, 2026-12-30). Sakura retires the item once no copy depends on it.
5. Remove the code that reads the old form in the next release.

Going back to the previous version is possible until step 1 has sealed a home. After that the way back is a fix in the new version, so `all` is set only after the trial home has passed step 2.
