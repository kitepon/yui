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
| AppArmor | `apparmor=unconfined` for this container | Docker's default profile denies every D-Bus message, so BlueZ cannot be reached under it. `cap_drop: ALL`, `no-new-privileges`, no TCP port and the single mounted socket stay |
| Folder `/ble` | owner `nobody`, group `yui`, 0755; set by `tuya-relay-init` | the bridge creates its socket there |
| Socket | `nobody:yui`, 0660 | only the bridge and the Yui containers (group `yui`) may press (protection: another process operating the user's devices, SEC-242) |

## Data flow
Yui -> `/press` -> one press at a time -> D-Bus -> `bluetoothd` -> Bot -> answer byte -> 200 or 502.

## States
| State | Event | Next |
|---|---|---|
| bus reachable | press | 200, or 502 with the Bot's reason |
| bus refused or `bluetoothd` down | press | 502; the next press connects anew, nothing to reset |
| any | `GET /health` | 200 only when BlueZ answers on the bus and has an adapter; otherwise 502 with the reason. The deploy script fails on it, so an unreachable bus ends the deployment instead of failing at the first press |
