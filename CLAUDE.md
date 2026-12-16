# desktop_app/ — ClockQuery desktop tray app (Electron)

Repo: `workagentic/ClockQuery-DesktopApp`. Part of the workspace in `../CLAUDE.md`;
commit and push from inside this folder only.

## Stack
Electron 43 + React 18 + TypeScript, built with `electron-vite`, packaged with
`electron-builder` (NSIS, Windows only), `electron-updater` for auto-update,
`better-sqlite3` for the local cache.

## Layout (`src/`)
- `main/` — main process: `pairing` (device-code flow), `token-store` + `jwt` (refresh),
  `local-db` (SQLite, offline time entries), `sync-worker` (debounced), `timer-service`,
  `presence-service` (device pings), `local-ip`, `updater`, `tray-icon`,
  `window-position-store`, `ipc-handlers`, `api-client`, `env`.
- `renderer/` — three small windows (`PairingScreen`, `TimerWidget`, `TaskPicker`),
  no router; each is a hash-routed page in its own `BrowserWindow`.
- `preload/`, `shared/` — IPC bridge and shared types.

## Commands
- `npm run dev` — electron-vite dev
- `npm run typecheck` — node + web tsconfigs
- `npm run dist:win` — full NSIS installer; `dist:win:fast` — unpacked dir
- Output: `release/` and `release-staging/` (gitignored, large and regenerable).

## Conventions and gotchas
- `better-sqlite3` ships prebuilt N-API binaries; no `@electron/rebuild` needed. If packaging
  breaks or slows, check the removed `npmRebuild` key first.
- Logs are under `%APPDATA%\desktop_app` (keyed off package `name`, not `productName`):
  `crash.log`, `pairing.log`, `sync.log`.
- Dev-only `.env` files are not shipped; production falls back to hardcoded defaults
  (`src/main/env.ts`, `DEFAULT_API_BASE_URL`). Don't assume an env value exists in a build.
- Installer is unsigned, so SmartScreen warns on first run (unresolved product decision).
- Release process: see `../DESKTOP_APP_RELEASE_PROCESS.md`. Staging installers may exist
  only locally; don't delete `release-staging/` without checking.
- Comments only for non-obvious *why* (ordering/timing constraints); match `main.ts` style.
