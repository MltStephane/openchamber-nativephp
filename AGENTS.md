# NativePHP extension

OpenChamber extension that shows, drives, rebuilds and reloads a NativePHP Android app in an emulator, with four tools for the agent.

- Panel UI: read `DESIGN.md` before any visual change.
- Texts: through `t()` in `shared/i18n.ts`, EN and FR. No em dash.
- `service/device/` knows nothing of NativePHP: it is an Android phone in a panel. `service/nativephp/` may use it, never the reverse (`test/architecture.test.ts`).
- `plugin/index.js` imports only `node:` modules: OpenCode loads it outside this folder.
- Check after a change (`bun` is not installed, `npx` brings it):
  - `npm run build` (the host restarts the service when `service/main.js` changes)
  - `npm run typecheck`
  - `npm run check`
  - `npm test`
- Mock host for captures: `dev/harness.html?theme=light|dark&locale=fr|en&open=0|1&state=...` (states listed in the file).
- To run the service alone: `OPENCHAMBER_SERVICE_PORT=47311 OPENCHAMBER_SERVICE_TOKEN=x OPENCHAMBER_SERVICE_DATA_DIR=/tmp/some-folder node service/main.js`. `NATIVEPHP_PANEL_IDLE_MS` shortens the automatic stop.

Traps found the hard way:

- `NATIVEPHP_APP_VERSION` is forced to `DEBUG` for builds: a numbered version is unpacked once, then later builds run old code.
- `native:run` may answer 0 after a failure. Only `App launched on device` in `nativephp/android-build.log` counts.
- Every child carries `NATIVEPHP_PANEL_OWNER`: that is how nothing is left behind. Start children with the `env` of `service/main.ts`.
- OpenChamber kills the service 5 s after `SIGTERM`.
- Accents, arrows and Ctrl shortcuts go through `adb input`: the emulator's own keyboard has no dead keys and counts as a gamepad.
