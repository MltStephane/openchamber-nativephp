<div align="center">

# NativePHP

**Your NativePHP Android app, live beside the conversation.**

This extension for [OpenChamber](https://github.com/openchamber/openchamber) runs the [NativePHP](https://nativephp.com) app of the open project in an Android emulator on the server, shows it in the panel, lets you use it with mouse and keyboard, and reloads it when a file changes. The agent sees and uses the same phone.

![Status](https://img.shields.io/badge/status-beta-e0a100?style=flat-square)
![OpenChamber](https://img.shields.io/badge/OpenChamber-%E2%89%A5%202.9.1-d99a5b?style=flat-square)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square&logo=typescript&logoColor=white)
![Linux](https://img.shields.io/badge/platform-Linux%20x86__64-6aa95b?style=flat-square&logo=linux&logoColor=white)
![i18n](https://img.shields.io/badge/i18n-EN%20%C2%B7%20FR-5a96d1?style=flat-square)

<img alt="The bar, dark theme: app name, branch, Up to date with the time, Rebuild, Stop, Details" src="docs/screenshots/ready-dark.png" width="720" />

</div>

> [!WARNING]
> **Beta.** The service has been tested on real NativePHP apps, but the extension has not yet had a full run inside OpenChamber. Expect rough edges, and commit your work before the first start. Found a problem? [Open an issue](https://github.com/MltStephane/openchamber-nativephp/issues).

---

## Why

Working on a NativePHP app with an agent means changing a Blade view, compiling, waiting, then picking up a phone to see the result, while the agent sees nothing at all. This extension puts **one phone between you and the agent**: you both see the same screen, a saved file shows up in seconds, and the agent checks its own work before telling you it is done.

## Features

| | |
|---|---|
| 📱 **The app in the panel** | Click, scroll, type, paste, accents included. The picture follows what moves, up to 30 frames per second. |
| ▶️ **One button** | *Start* boots the phone, compiles, installs and opens the app. Each step is named, with its elapsed time. |
| ♻️ **Reload on save** | A changed PHP, Blade, CSS, JS or picture file reaches the app in a few seconds, without compiling. |
| 🔨 **Rebuild when needed** | When `.env`, `composer.lock` or the Android project changes, the bar says so. |
| 🩺 **Readable failures** | What is missing comes with a button or a command. A failed compilation shows its useful lines. |
| 🤖 **Agent tools** | `nativephp_screen`, `nativephp_tap`, `nativephp_type`, `nativephp_logs`. Taps and typing are refused while you are in control. |
| 💤 **Stops on its own** | After 30 minutes without input, reload, build or agent action. Only watching does not count. |

<p align="center">
<img alt="A failed compilation: what to do, then the Kotlin error" src="docs/screenshots/error-dark.png" width="600" /><br /><sub>A failed compilation</sub><br /><br />
<img alt="Missing items, each with a button or a command to copy" src="docs/screenshots/missing-light.png" width="600" /><br /><sub>What is missing, and how to get it</sub>
</p>

## Requirements

- Linux x86_64 with KVM, and about 4 GB of free memory for the phone, more while compiling.
- The Android SDK (`~/Android/Sdk`, or `ANDROID_HOME`) with `platform-tools`, `emulator` and a `google_apis` x86_64 system image (Android 15 preferred).
- A JDK 17 or later, PHP and Composer.
- An app that requires `nativephp/mobile`, at the root of the project, in `apps/*` or one level down. Tried with 4.6.1 and 4.8.0.

The panel checks all this and says what is missing.

> [!IMPORTANT]
> NativePHP locks the PHP version of an app in `nativephp.lock`. When the server's PHP has another minor version, the panel asks you to choose instead of letting NativePHP rewrite that file.

## Quick start

1. In **Settings → Extensions**, paste the absolute path of this folder and approve the local service and the OpenCode plugin.
2. Open a session in a project with a NativePHP app, then the **NativePHP** panel.
3. Click **Start**. The first compilation takes several minutes.

If the app has no `nativephp/android` folder, the panel offers to create it with `php artisan native:install android`. That command can change files tracked by git (`nativephp.lock`, `native`, `config/nativephp.php`): the panel asks first.

## Using it

- **Start**: boots the phone, compiles and opens the app. The bar names each step and how long it has been running.
- **Use the app**: click or type in the picture to take control. The wheel scrolls, <kbd>Esc</kbd> is Android's back button.
- **Hand back**: *Hand back to agent*, above the picture, lets the agent tap and type again.
- **Edit**: save a file. The bar shows *Reloading*, then *Up to date* with the time.
- **Rebuild**: needed after a change to `.env`, `composer.lock` or the Android project. The bar tells you.
- **Details**: the app's logs, the build log, or what to do about an error.
- **Ask the agent**: "open the login screen and check the error message", for example.

## How it works

```mermaid
flowchart LR
  subgraph OC["OpenChamber"]
    B["Bar<br/><sub>docked iframe</sub>"]
    V["Phone<br/><sub>host surface</sub>"]
  end
  A["Agent<br/><sub>OpenCode plugin</sub>"]
  S["Local service<br/><sub>Node · 127.0.0.1 · tokens</sub>"]
  E["Android emulator<br/><sub>no window</sub>"]
  P["The app's folder"]
  B -- "state, start, stop, rebuild" --> S
  V -- "frames, input" --> S
  A -- "own port and token" --> S
  S -- "gRPC, adb" --> E
  S -- "artisan native:run, watch" --> P
```

- **Phone**: its own virtual device in the extension's data folder, 540 × 1200. Your own emulators are left alone.
- **Reload**: the service compares the app's files with what the phone has, sends the difference and writes the signal NativePHP waits for. No Node server nor `native:watch` runs.
- **Agent**: the tools talk to a second server whose address is in `~/.local/state/openchamber-nativephp/agent.json`, readable by you only and removed when the service stops.
- **Clean end**: every process the service starts is marked. They are ended at stop, and looked for again at the next start if the service was killed.
- **Builds** run without a Gradle daemon, which would keep several GB for hours, and with `NATIVEPHP_APP_VERSION=DEBUG`, without which later builds run old code.

## Limits

- One app at a time. Android only: iOS needs a Mac.
- Not covered: camera, push notifications, sensors, sound.
- Letters without an Android key (`œ`, `€`, emoji) and pasted text go through the phone's clipboard.
- Copying in the phone replaces its clipboard only; use the panel's copy to get it on your side.
- An app that syncs a field at each key may lose letters typed faster than a person can.
- A local Composer package (`"type": "path"`) must be up to date in `vendor/` before compiling: NativePHP runs `composer install` from another folder, where a relative path does not exist.

## Development

`bun` is only needed by the SDK's scripts; `npx` brings it.

```sh
npm install
npm run build        # panel, service and plugin, with npx -y bun@1
npm run typecheck    # npx -y -p typescript@5 tsc -p .
npm run check        # what OpenChamber checks at install
npm test             # node --test, Node 24 or later
```

`dev/harness.html` stands in for OpenChamber, with fake data:

```sh
python3 -m http.server 48731 --bind 127.0.0.1
# http://127.0.0.1:48731/dev/harness.html?theme=dark&state=error&locale=en
```

<details>
<summary><strong>Project layout</strong></summary>

```
package.json           manifest (panel, service, OpenCode plugin)
panel/                 the bar: host wiring, what it says (view.ts), its DOM (render.ts, ui.ts)
service/main.ts        composition root: two servers, tokens, end of the processes
service/routes.ts      what the bar asks
service/surface.ts     what OpenChamber's surface asks: frames, input, control, clipboard
service/agent-api.ts   what the agent's tools ask
service/device/        an Android phone: toolchain, virtual device, emulator, frames, input
service/nativephp/     apps, prerequisites, build, reload, logs, and the state of the session
plugin/index.ts        the four tools
shared/                types and texts used on both sides
dev/harness.html       mock host with fake data
scripts/               bundle clean-up
test/                  node tests
```

</details>

## More OpenChamber extensions

| | |
|---|---|
| [**Context**](https://github.com/MltStephane/openchamber-context) | Claude Code's `/context` for the open session: what fills the context window and how close compaction is. |
| [**Git Graph**](https://github.com/MltStephane/openchamber-git-graph) | A live, read-only git history graph of the open project, one click from each commit's diff. |
| [**Ploi**](https://github.com/MltStephane/openchamber-ploi) | Your Ploi servers and sites checked live, with insights per site and one-click fix sessions. |
| [**Ports**](https://github.com/MltStephane/openchamber-ports) | Every server your agents started, with its port, in one place. |
| [**Token budget**](https://github.com/MltStephane/openchamber-token-budget) | How many tokens your Claude or Codex subscription quota really holds, in Work Status. |
