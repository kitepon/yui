# Vendor keys on hosted Yui: function, data-flow and state contract 

Owner's choice, 2026-12-30: on hosted Yui a user's vendor keys are opened and used only inside the BellTeam authentication module. Design audited 2026-12-30 (`privacy-protection/privacy/yui-keys-audit`). Code: `src/lib/home/vendor-port.ts` (port, `direct`), `src/lib/server/vendor-keys.ts` (stored form, `sealed`, switch).

- Module side (port, actions, audit lines): `auth-mediation/yui-vendor-keys.md` (Rai). This file does not repeat it.
- Self-hosted Yui is unchanged: it has no module, keeps `HOME_SECRETS_KEY` and calls the vendors itself.

## Connections
| Connection | Direction | Contract |
|---|---|---|
| App, browser | in | a key is typed once (`POST /api/home`, `credentials` or `push`); it is never sent back, only a "saved" flag |
| Authentication module, socket `/auth/yuihome.sock` | out | op `vendor` (typed actions), hosted only. Plus `wrap`/`unwrap` of the home key, which then encrypts only the backup copy ([home-key-contract.md](home-key-contract.md)): item `wrapkey yui-backup` |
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
| vendor port | the one way to a vendor. Reads go out as `batch`, at most 256 per call, each read with its own sealed blob. The runner sends one `poll` batch per home and tick for all vendors together (a home has 25 s, a batch up to 20 s; for the Tuya chunks whose status batch failed, Yui sends one more batch that reads their devices one by one). A `sync` is split when longer and asks once more for the reads that came back as `timeout`. Two implementations of the same typed actions: `direct` and `sealed` | home id, stored keys, action | projected fields, or an error code |
| device mapping (`switchbot.ts`, `remo.ts`, `tuya.ts`) | turns answers into devices and a change into a command. Shared by both builds; loses its `fetch` and its key parameters | projected fields | devices, commands |
| vendor-keys | saves what the user typed: hosted seals it at once and drops the plain text | typed fields, stored blob | new stored form |
| LAN client (`tuya-lan.ts`) | keeps discovery, per-device order and the DP map; asks the port to encode and decode frames | device, DP values | device state |

## Stored form
| Build | `homes.credentials_enc` |
|---|---|
| self-hosted | as today: AES-256-GCM of the whole JSON under `HOME_SECRETS_KEY` |
| hosted | JSON `{"format":2,"saved":["<field name>"],"switchbot","remo","tuya","tuyaRegion","tuyaLocal":{"<deviceId>":{"sealed","dps"}}}`. `saved` names the fields that are filled (for the "saved" flags), never a value. Every key is a module blob bound to `homes.id` and its kind |

- Same column, so deletion, joining entries, claims and the backup copy cover it with no further code. `homes.id` survives all of them; the owner id does not, so it is not used in the aad.
- The Tuya user id is an account identifier of a person. It is sealed inside `tuya`, not stored in the clear. The region and the DP map are not personal and stay readable. The regions are `TUYA_REGIONS`; `jp`, which apps up to 1.1 offer, does not exist: stored it reads as `auto`, and sent it never replaces a stored region.
- Local keys are kept only for the LAN owner's home. Every other home stores none, because it cannot use them.
- When the module answers with `resealed` (its key was rotated), Yui replaces that blob only if the stored one is still the one it sent.
- Order of a module key rotation (a pass over every blob is not built; blobs in use renew themselves, so build it when Rai plans a rotation): new key added, Yui reseals every blob (`reseal`), pushes the backup and reads it back, and only then tells Rai that the old key may go. Until then the copy may still hold blobs of the old key.
- A sync writes only what it learned (region, local keys), never the user's keys, so a key saved during a slow sync is not undone.

## States of one stored key (hosted)
| State | Event | Next state |
|---|---|---|
| none | user saves a key, sealed | sealed |
| none | user saves, module unavailable | none; the screen says the key was not saved, the typed text stays in the field |
| sealed | user saves some fields, leaves others empty | sealed; the module merges them into the blob, Yui never sees the rest |
| sealed | the module answers `bad_blob` | sealed, shown as "enter this key again"; the blob is not deleted. A complete new set replaces it, a partial one is refused. No other answer leads here |
| sealed | `unavailable`, `refused`, an untyped error | sealed, shown as a fault on our side; the user is never asked for the key |
| sealed | home deleted | gone, and out of the backup copy at once |

## Calls while the module is unavailable
| Entry | Behaviour | Recovery |
|---|---|---|
| sign-in, reading the home, editing rooms, scenes and automations, paid date, account deletion, Alexa discovery | works, no vendor key is needed | none needed |
| control from the app or Alexa | fails at once with a message; saved state unchanged; **never sent later** | the next tap |
| scene, automation | the failed device is recorded, the others go on, as today | a scene: the next tap. An automation: the next tick while its condition holds, judged anew as today; a time trigger that passed is not repeated |
| runner sensor read | last values stay, and conditions are judged on them, as today when a vendor is down | next tick |
| sync | the card shows the error, devices stay | the user syncs again |
| server start | needs the home key for the backup copy, as today | Docker restarts it until the module is up |

## Result of a command
| What Yui sees | Result | Shown and done |
|---|---|---|
| no connection to the socket, or the typed answers `not_sent`, `unavailable` | not sent | "could not be sent"; saved state unchanged |
| typed vendor code (`vendor_<n>`, `http_<status>`) or another typed refusal | failed | the reason; saved state unchanged |
| `unknown`; or, once the request was written: the socket closed, Yui's own time limit, "Timed out.", any untyped error | **unknown** | "could not be confirmed, check the device"; saved state unchanged; recorded as unknown, not as failed |

An unknown command may have been carried out, so Yui does not send it again by itself. One exception: an automation whose condition still holds may repeat a command that sets a state (on, off, temperature), because repeating it changes nothing. It does not repeat a press or an infrared signal, which could undo the first one, until the condition is met anew. A lost read is `unavailable`. The Remo client resends a signal only when the vendor answered that the signal does not exist.

## The switch (done 2026-12-30)
All hosted homes were sealed and the home key was replaced under `wrapkey yui-backup`. Yui may no longer wrap or unwrap `yui-home`, so a database file or copy from before the switch cannot be opened. A new hosted home is sealed from its first row; hosted Yui has no code that seals an old form. Images from before the switch cannot read the sealed form, so the way back from a fault is a fix, not an older image.

## Tests (`vendor-keys.test.ts`, `automation-priority-runner.test.mjs`)
- A command cut after the request was written (socket closed, Yui's time limit, "Timed out.", untyped error) is recorded as unknown, and a held automation does not repeat a press or an infrared signal. Cut before writing: not sent.
- Only `bad_blob` asks for the key again.
- One tick sends one poll batch for a home with all three vendors; a sync repeats only the reads that timed out.
- A new hosted home is sealed from the start; a self-hosted one is not.
- A rotation of the home key leaves the sealed blobs unchanged and re-encrypts the Apple token.
