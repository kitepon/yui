# SwitchBot Bot over the server's Bluetooth: contract

A Bot without a hub is pressed by the bridge `services/switchbot-ble` (container `yuihome-switchbot-ble`), which talks to the host's `bluetoothd` over the host's D-Bus. No vendor key is involved.

## Connections
| Connection | Direction | Contract |
|---|---|---|
| Yui `switchbot.ts` -> `/ble/switchbot-ble.sock` (volume `ble-relay`) | in | `POST /press {mac}` -> 200, or 502 with the reason; `GET /health` |
| Host socket `/run/dbus/system_bus_socket` (only this file is mounted) | out | `org.bluez`: scan, connect, write the press |

## Identity and access
| What | Value | Why |
|---|---|---|
| User of the bridge | `65534:999` (host user `nobody`; group `yui` of the Yui image) | `dbus-daemon` closes a connection whose uid has no account on the **host**. `nobody` has one on every Linux; a uid that exists only in the image has none. Not root: root on the system bus controls the host |
| AppArmor | `apparmor=unconfined` for this container | Docker's default profile denies every D-Bus message, so BlueZ cannot be reached under it, and compose cannot load a narrower one. `cap_drop: ALL`, `no-new-privileges`, `network_mode: none`, a read-only root and the single mounted socket stay |
| Group 999 | pinned in the Yui `Dockerfile` | the bridge has no such group of its own; a shifted number would lock the app out |
| Folder `/ble` | owner `nobody`, group `yui`, 0755; set by `tuya-relay-init` | the bridge creates its socket there |
| Socket | `nobody:yui`, 0660 | only the bridge and the Yui containers (group `yui`) may press (protection: another process operating the user's devices, SEC-242) |

Accepted opening: code running in the bridge can do on the host's system bus what any unprivileged local user can: read host information and control all of BlueZ (switch the adapter off, remove pairings, which would also stop the Odelic bridge). On a host that wants less, load an AppArmor profile that allows only `org.bluez`.

Limits: rootless Docker, user-namespace remapping, and hosts that enforce SELinux on containers may refuse the bus. `/health` shows it.

## Data flow
Yui -> `/press` -> one press at a time -> D-Bus -> `bluetoothd` -> Bot -> answer byte -> 200 or 502.

## Limits
| Step | Limit | Why |
|---|---|---|
| waiting for the press before it, scan and connection together | 40 s (waiting and scan 20 s each at most) | measured 2026-12-30: scan up to 15.5 s, connection up to 13.1 s; 10 s and 8 s cut half of the attempts |
| one connection attempt | 25 s | |
| subscribing, answer of the Bot | 5 s each | |
| Yui's request | 55 s | longer than the bridge, so that Yui never gives up on a press that is still going to happen |

All powered adapters try at the same time and the first one that is connected and subscribed presses; the others are cancelled before anything is written. A failed connection is tried again within the 40 s, because nothing was written yet. Why (measured 2026-12-30 on a host with a built-in adapter and a CSR dongle):
- The dongle did not report one of the two Bots for minutes at a time while it reported other devices, so one adapter alone misses presses.
- The built-in adapter hears a Bot only every 2 to 17 s next to the Odelic bridge's scan. BlueZ already knows the Bot there, so the bridge connects at once instead of listening first.
- Before: up to 37 s, or not found. After: 14 of 14 connections, at most 3.7 s and 13.7 s for the two Bots.

## States
| State | Event | Next |
|---|---|---|
| bus reachable | press | 200, or 502 with the Bot's reason |
| a press is running | another press | waits up to 20 s, then 502 "still pressing another one"; nothing was sent |
| bus reachable | press written, no answer (5 s, or a disconnect) | 502 with `code: "unknown"`: recorded as unknown, never repeated automatically |
| bus connection closed or refused | press | 502; the next press connects anew |
| `bluetoothd` restarted, bus connection still open | press | the same connection is used; its objects refresh from BlueZ's signals |
| host socket file replaced (`dbus.socket` restarted) | press, `/health` | 502 until the bridge container restarts, because the mounted file is the old socket; the reason says so |
| any | `GET /health` | a new `GetManagedObjects` call on its own connection (always closed, 3 s, no auto-start, does not wait for a press): 200 only when an adapter is powered, otherwise 502 with the reason. The deploy script asks for up to 30 s after the swap and then fails; the new version already runs at that point |
