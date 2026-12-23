import { spawn, type ChildProcess } from 'node:child_process';
import { chmodSync, closeSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { delimiter, join } from 'node:path';

import { createAdb, type Adb } from './adb.ts';
import { AVD_NAME, SCREEN, writeAvd } from './avd.ts';
import { createEmulatorClient, type EmulatorClient } from './emulator-client.ts';
import { sleep, type Env, type Exec } from './exec.ts';
import type { FrameHub } from './frames.ts';
import { createInput, type DeviceInput } from './input.ts';
import { commandLine, endProcesses, hasVariable, isRunning } from './processes.ts';
import type { Toolchain } from './toolchain.ts';

/** A cold boot takes 60 to 190 s here, more when the server is loaded. */
const BOOT_TIMEOUT_MS = 10 * 60_000;
const BOOT_POLL_MS = 1000;
const STREAM_RETRY_MS = 1000;
/** OpenChamber kills the service 5 s after SIGTERM: everything must be over before. */
const QUIT_TIMEOUT_MS = 1500;
const EXIT_GRACE_MS = 1500;
const LOG_LINES = 15;

/** Even console ports adb accepts. 5580 to 5585 are left to the emulators started by hand. */
const CONSOLE_PORTS = Array.from({ length: 64 }, (_, index) => 5554 + index * 2).filter((port) => port < 5580 || port > 5585);

export type Device = { adb: Adb; client: EmulatorClient; input: DeviceInput };
export class EmulatorError extends Error {
  readonly code: 'emulatorFailed' | 'bootTimeout';
  readonly lines: string[];
  constructor(code: 'emulatorFailed' | 'bootTimeout', lines: string[]) { super(code); this.code = code; this.lines = lines; }
}

const listenOnce = (port: number) => new Promise<number | null>((resolve) => {
  const server = createServer();
  server.once('error', () => resolve(null));
  server.listen(port, '127.0.0.1', () => {
    const address = server.address();
    server.close(() => resolve(address && typeof address === 'object' ? address.port : null));
  });
});

const freeConsolePort = async (): Promise<number> => {
  for (const port of CONSOLE_PORTS) if (await listenOnce(port) && await listenOnce(port + 1)) return port;
  throw new EmulatorError('emulatorFailed', ['No free emulator port between 5554 and 5681']);
};

const freePort = async (): Promise<number> => {
  const port = await listenOnce(0);
  if (!port) throw new EmulatorError('emulatorFailed', ['No free local port']);
  return port;
};

type EmulatorDeps = { dataDir: string; env: Env; exec: Exec; frames: FrameHub; onLost: (lines: string[]) => void };

/** The one virtual device of the extension: its process, its picture and its input. */
export const createEmulator = ({ dataDir, env, exec, frames, onLost }: EmulatorDeps) => {
  const avdHome = join(dataDir, 'avd');
  const runtimeDir = join(dataDir, 'run');
  const pidFile = join(dataDir, 'emulator.pid');
  const logFile = join(dataDir, 'emulator.log');
  let child: ChildProcess | null = null;
  let device: Device | null = null;
  let stopStream: (() => void) | null = null;

  /** The emulator log names its gRPC token on some versions: it never leaves this file. */
  const lastLines = (): string[] => {
    try {
      return readFileSync(logFile, 'utf8').split('\n').filter((line) => line.trim() && !/token/i.test(line)).slice(-LOG_LINES);
    } catch { return []; }
  };

  const connection = (pid: number): { port: number; token: string } | null => {
    try {
      const ini = readFileSync(join(runtimeDir, 'avd', 'running', `pid_${pid}.ini`), 'utf8');
      const value = (key: string) => new RegExp(`^${key}\\s*=\\s*(.+)$`, 'm').exec(ini)?.[1]?.trim();
      const port = Number(value('grpc\\.port'));
      const token = value('grpc\\.token');
      return port && token ? { port, token } : null;
    } catch { return null; }
  };

  const isOurs = (pid: number) => commandLine(pid).some((word, index, words) => word === '-avd' && words[index + 1] === AVD_NAME)
    && hasVariable(pid, 'ANDROID_AVD_HOME', avdHome);

  const release = () => {
    stopStream?.();
    stopStream = null;
    device?.client.close();
    device = null;
    child = null;
    rmSync(pidFile, { force: true });
    frames.clear();
  };

  const stream = (client: EmulatorClient) => {
    stopStream = client.streamFrames({ pixels: 'rgb', width: SCREEN.width, height: SCREEN.height },
      (frame) => { if (frame.data.length) frames.show(frame); },
      () => { setTimeout(() => { if (device?.client === client) stream(client); }, STREAM_RETRY_MS); });
  };

  const prepareScreen = async (adb: Adb) => {
    await adb.shell([
      'settings put secure show_ime_with_hard_keyboard 1',
      // The emulator's screen passes for a stylus one: the keyboard would shrink to a handwriting toolbar.
      'settings put secure stylus_handwriting_enabled 0',
      'settings put global hide_error_dialogs 1',
      'settings put system screen_off_timeout 2147483647',
      'svc power stayon true',
      'locksettings set-disabled true',
      'input keyevent WAKEUP',
      'wm dismiss-keyguard',
    ].join('; '));
  };

  const launch = async (toolchain: Toolchain): Promise<{ process: ChildProcess; serial: string }> => {
    if (!toolchain.emulator || !toolchain.adb || !toolchain.image) throw new EmulatorError('emulatorFailed', []);
    writeAvd(avdHome, toolchain.image);
    rmSync(join(runtimeDir, 'avd'), { recursive: true, force: true });
    mkdirSync(runtimeDir, { recursive: true });
    chmodSync(runtimeDir, 0o700);
    const port = await freeConsolePort();
    const log = openSync(logFile, 'w', 0o600);
    await exec(toolchain.adb, ['start-server'], { env });
    const process = spawn(toolchain.emulator, [
      '-avd', AVD_NAME, '-port', String(port), '-grpc', String(await freePort()), '-grpc-use-token',
      '-accel', 'on', '-gpu', 'swiftshader_indirect', '-no-window', '-no-audio', '-no-boot-anim', '-no-snapshot', '-no-metrics',
    ], {
      env: {
        ...env,
        ANDROID_HOME: toolchain.sdk,
        ANDROID_SDK_ROOT: toolchain.sdk,
        ANDROID_AVD_HOME: avdHome,
        XDG_RUNTIME_DIR: runtimeDir,
        LD_LIBRARY_PATH: [toolchain.libraries, env.LD_LIBRARY_PATH].filter(Boolean).join(delimiter),
      },
      stdio: ['ignore', log, log],
    });
    closeSync(log);
    if (process.pid) writeFileSync(pidFile, String(process.pid), { mode: 0o600 });
    return { process, serial: `emulator-${port}` };
  };

  const boot = async (toolchain: Toolchain, signal: AbortSignal): Promise<Device> => {
    const { process: started, serial } = await launch(toolchain);
    child = started;
    let exited = false;
    let booted = false;
    const onExit = () => {
      exited = true;
      // A stop asked by us has already let go of the child.
      if (child !== started) return;
      const lines = lastLines();
      release();
      if (booted) onLost(lines);
    };
    started.once('exit', onExit);
    started.once('error', onExit);
    const adb = createAdb({ exec, path: toolchain.adb!, serial, env });
    const deadline = Date.now() + BOOT_TIMEOUT_MS;
    let client: EmulatorClient | null = null;
    for (;;) {
      signal.throwIfAborted();
      if (exited) throw new EmulatorError('emulatorFailed', lastLines());
      if (Date.now() > deadline) throw new EmulatorError('bootTimeout', lastLines());
      if (!client && started.pid) {
        const found = connection(started.pid);
        if (found) {
          client = createEmulatorClient(found);
          device = { adb, client, input: createInput({ client, adb, screen: SCREEN, sleep }) };
          stream(client);
        }
      }
      if (client && device && await adb.property('sys.boot_completed') === '1') break;
      await sleep(BOOT_POLL_MS);
    }
    await prepareScreen(adb);
    signal.throwIfAborted();
    if (!device) throw new EmulatorError('emulatorFailed', lastLines());
    booted = true;
    return device;
  };

  const stop = async (): Promise<void> => {
    const pid = child?.pid;
    const adb = device?.adb;
    release();
    if (!pid) return;
    if (adb) await adb.run(['emu', 'kill'], { timeoutMs: QUIT_TIMEOUT_MS });
    for (let waited = 0; waited < EXIT_GRACE_MS && isRunning(pid); waited += 50) await sleep(50);
    if (isRunning(pid)) await endProcesses([pid], 0);
  };

  return {
    device: () => device,
    /** Boots the device, or answers the running one. A boot that fails or that `signal` gives up leaves no emulator behind. */
    start: async (toolchain: Toolchain, signal: AbortSignal): Promise<Device> => {
      if (device) return device;
      try { return await boot(toolchain, signal); } catch (error) { await stop(); throw error; }
    },
    stop,
    /** Ends the emulator a killed service left behind, once sure the PID is still that emulator. */
    stopOrphan: async (): Promise<void> => {
      let pid = 0;
      try { pid = Number(readFileSync(pidFile, 'utf8')); } catch { return; }
      if (pid > 0 && isOurs(pid)) await endProcesses([pid], EXIT_GRACE_MS);
      rmSync(pidFile, { force: true });
    },
  };
};

export type Emulator = ReturnType<typeof createEmulator>;
