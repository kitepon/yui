# Home key: function and data-flow contract

Scope: the key that encrypts the backup copy, the device credentials of a home whose vendor keys are not yet sealed (`homes.credentials_enc`; on hosted Yui none after the switch) and the stored Apple login refresh tokens (`apple_login_tokens.refresh_token_enc`). Owner rule 2026-11-28: no key leaves the BellTeam authentication module; the module uses keys itself. Self-hosted Yui is unchanged: with `YUI_AUTH_SOCK` unset the key is `HOME_SECRETS_KEY` from the environment.

Hosted vendor keys are sealed by the module under its own key: [vendor-key-contract.md](vendor-key-contract.md).

## Connections
| Connection | Direction | Contract |
|---|---|---|
| Authentication module, caller socket `callers/yuihome` (mounted read-only at `/auth`) | out | one JSON line each way: `wrap` of item `wrapkey yui-backup`; `unwrap` of the item that the row or the copy names (`yui-backup`, or `yui-home` until the switch is over), `aad` text. The module's master key never leaves it |
| SQLite `home_key` (one row) | in/out | `wrapped` blob, `aad`, `item` (the module item it is wrapped under, migration 0017), `rotated_at`. Written only with the re-encryption it belongs to |
| Backup object (R2 `yuihome/latest.enc`, through the module's op `http`) | in/out | `{"format":2,"item","wrapped","aad","data"}`, written and replaced as one object. `item`/`wrapped`/`aad` are the `home_key` row; `data` is the dump under the home key. The unwrapped key is never written. Sakura allowed the wrapped key there (2026-12-30); the 1Password item it names must stay as long as a copy depends on it. Without a `home_key` row (self-hosted) the object is the bare ciphertext |
| Environment | in | `YUI_AUTH_SOCK` (socket path), `YUI_RESTORE_BACKUP=1` (one start, by hand, after a lost database), `YUI_ROTATE_HOME_KEY=1` (one start, by hand, at the release), `YUI_SEAL_VENDOR_KEYS` (which homes the switch seals), `HOME_SECRETS_KEY` (the old key: used only to rotate, and as the fallback until it is removed) |

## Functions
| Function | Job | Input | Output |
|---|---|---|---|
| `initHomeSecrets` (home-secrets.ts) | decide the key at server start, before the first request and the first tick (Nitro does not await its plugin, so `control-runner.ts` makes every request wait for it); retries module `unwrap` while the socket comes up after a host reboot | environment, `home_key` row | `"env"` (no socket, or before rotation when the module failed and `HOME_SECRETS_KEY` is present: warning logged), `"module"` (key unwrapped into memory), `"rotated"`, `"restored"` |
| `unwrapHomeKey` / `wrapHomeKey` (auth-module.ts) | the two socket calls | socket, blob or key text, aad | key text / blob |
| `rotateHomeKey` (home-key.ts) | replace the key | old key, a `wrap` function | new random 32-byte key in memory; wraps the new key first (failure changes nothing); then one transaction re-encrypts every Apple token and every home that is not sealed, and stores the new blob; any failure rolls back whole |
| `restoreLatest` (home-backup.ts) | the one restore, for the start flag and for `/api/ops/backup` | backup object | unwraps the key that the object carries, then one transaction writes the tables and the `home_key` row and clears the hold, then the key in memory is replaced |
| `pushBackup` (home-backup.ts) | the one writer of the object: hourly, after a home or device key is removed, after a rotation, by hand | database, key in memory | reads the object back and opens it with the key it carries; any difference is a failure |
| `secretsKeyFromEnv` | the one reader of the key for every encrypt/decrypt | in-memory key, else `HOME_SECRETS_KEY` | 32-byte Buffer |

## Data flow
1. Start: `home_key` row → module `unwrap` → key in process memory only. No row and no rotation flag: the environment key (transition), or the start fails if there is none.
2. Rotation (once, at the release): old key from `HOME_SECRETS_KEY` → new random key → module `wrap` (aad `yuihome:home-secrets-v2`) → one transaction: re-encrypt, store blob → new key in memory → the backup object is pushed at once (it is encrypted under the home key). Only the new key is ever wrapped. The old value, which was printed once into a session log, is worthless afterwards.
3. After the rotation `HOME_SECRETS_KEY` is removed from the environment.
4. Second rotation (the switch to sealed vendor keys): with `YUI_ROTATE_HOME_KEY=1`, a row that names `yui-home` and no home in the old form, the stored key is replaced by a new one under `yui-backup`, the freed pages are cleared, and the backup is pushed. While a home is in the old form, or if the replacement fails, the start logs it and goes on with the stored key. With a row that names `yui-backup` the flag is ignored.

## Restore states
| Database | Object | Result |
|---|---|---|
| hosted, no `home_key` row and no home, no flag | any | start refused, object untouched; the log names the flag |
| same, `YUI_RESTORE_BACKUP=1` | format 2 | restored; the devices' existing keys open their homes |
| same, flag | missing, unreadable, or without a key | start refused, object untouched. To start empty instead: a new `HOME_SECRETS_KEY` with `YUI_ROTATE_HOME_KEY=1`, then `{"op":"backup"}` |
| hosted, in use, flag | any | flag ignored |
| new database (held: `backup_hold` row, written with the first migration) | exists | pushes refused with the way out in the log, tried again at each interval; an explicit restore or backup ends the hold. Protects against data loss |
| new database | 404 | pushes, hold cleared |
| any, explicit restore | readable | the state at the dump, minus every owner deleted here after it |

## Failure handling
- Before rotation (no `home_key` row): if the module is unreachable or refusing, the old key keeps working while `HOME_SECRETS_KEY` is present (warning in the log); with none, the start fails.
- After rotation (`home_key` row exists): `initHomeSecrets` waits and retries `unwrap` (up to 2 minutes with backoff; an in-flight socket call has its own 20-second timeout) so host reboots where `yuihome` starts ahead of the authentication module recover automatically. If the module is still unreachable after the wait, `initHomeSecrets` rejects instead of falling back to `HOME_SECRETS_KEY` (the old key cannot decrypt the rotated database), and the Nitro startup plugin (`server/plugins/control-runner.ts`) logs the error and calls `process.exit(1)` (Nitro's `trapUnhandledErrors` would otherwise swallow the rejection and keep the process alive), so Docker (`restart: unless-stopped`) restarts the container until the module is up.
- A value from the module that is not a 32-byte key is refused before it is kept.
- Running servers hold the key in memory: rotation is done only inside a start, before requests, so no process encrypts with the old key afterwards.
