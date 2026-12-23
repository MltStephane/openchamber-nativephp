import type { AppInfo, ErrorCode, Recovery, SessionState, Step } from '../../shared/state.ts';
import { EmulatorError, type Device, type Emulator } from '../device/emulator.ts';
import type { Env, Exec } from '../device/exec.ts';
import type { Toolchain } from '../device/toolchain.ts';
import type { Builder, CommandResult } from './build.ts';
import { createHotReload, type HotReload } from './hot-reload.ts';
import { followApp, readCrashes, readLaravelLog, type AppEvent } from './logs.ts';
import { findPhp } from './prerequisites.ts';
import { buildInputs, snapshotFiles, watchFiles } from './project-files.ts';

const MAIN_ACTIVITY = 'com.nativephp.mobile.ui.MainActivity';
/** The first launch unpacks Laravel on the device: 80 to 240 s here. */
const LAUNCH_TIMEOUT_MS = 10 * 60_000;
const LOG_LINES = 40;

class SessionError extends Error {
  readonly code: ErrorCode;
  readonly lines: string[];
  readonly recovery: Recovery;
  constructor(code: ErrorCode, recovery: Recovery, message = '', lines: string[] = []) {
    super(message);
    this.code = code;
    this.recovery = recovery;
    this.lines = lines;
  }
}

/** What one build left on the device. */
type Running = { app: AppInfo; appId: string; device: Device; hotReload: HotReload; isStale: () => boolean; end: () => void };

type SessionDeps = {
  env: Env;
  exec: Exec;
  emulator: Emulator;
  builder: Builder;
  toolchain: () => Toolchain;
  /** Ends whatever a stopped command left running. */
  sweep: () => Promise<void>;
  idleMs: number;
};

/** One app on one device: start, build, reload, stop. */
export const createSession = ({ env, exec, emulator, builder, toolchain, sweep, idleMs }: SessionDeps) => {
  let state: SessionState = { phase: 'stopped', reason: null };
  let active: AppInfo | null = null;
  let running: Running | null = null;
  let run = new AbortController();
  let work: Promise<void> = Promise.resolve();
  let lastActivity = Date.now();
  let onAppEvent: ((event: AppEvent) => void) | null = null;

  const touch = () => { lastActivity = Date.now(); };
  const enter = (phase: Step) => { touch(); state = { phase, since: Date.now() }; };
  const ready = () => { touch(); state = { phase: 'ready', updatedAt: Date.now() }; };
  const fail = (error: unknown) => {
    touch();
    if (error instanceof SessionError) state = { phase: 'error', code: error.code, message: error.message, lines: error.lines, recovery: error.recovery };
    else if (error instanceof EmulatorError) state = { phase: 'error', code: error.code, message: '', lines: error.lines, recovery: 'start' };
    else state = { phase: 'error', code: 'unexpected', message: error instanceof Error ? error.message : String(error), lines: [], recovery: 'start' };
  };

  const leaveApp = () => { running?.end(); running = null; onAppEvent = null; };

  /** Replaces the running work, once it has ended. */
  const begin = (task: (signal: AbortSignal) => Promise<void>) => {
    run.abort();
    const current = new AbortController();
    run = current;
    work = work.then(async () => {
      if (current.signal.aborted) return;
      try { await task(current.signal); } catch (error) {
        if (current.signal.aborted) return;
        fail(error);
      }
    });
  };

  const firstScreen = (signal: AbortSignal) => new Promise<void>((resolve, reject) => {
    const finish = (settle: () => void) => { clearTimeout(timer); signal.removeEventListener('abort', abort); onAppEvent = null; settle(); };
    const abort = () => finish(() => reject(signal.reason));
    const timer = setTimeout(() => finish(() => reject(new SessionError('launchTimeout', 'relaunch'))), LAUNCH_TIMEOUT_MS);
    signal.addEventListener('abort', abort, { once: true });
    onAppEvent = (event) => {
      if (event.type === 'firstContent') finish(resolve);
      if (event.type === 'crashed') finish(() => reject(new SessionError('appCrashed', 'relaunch', '', event.lines)));
    };
  });

  const demand = (result: CommandResult, code: ErrorCode, recovery: Recovery) => {
    if (!result.ok) throw new SessionError(code, recovery, result.message, result.lines);
  };

  /** Follows the app once built. Events also come when the user closes and reopens it on the device. */
  const attach = (app: AppInfo, appId: string, device: Device, inputs: ReturnType<typeof buildInputs>, built: ReturnType<typeof snapshotFiles>): Running => {
    const hotReload = createHotReload({
      exec, adb: device.adb, appPath: app.path, appId, built,
      onReloading: () => { if (state.phase !== 'reloading') enter('reloading'); },
      onDone: ready,
      onFailed: (message) => fail(new SessionError('reloadFailed', 'reload', message)),
    });
    const native = buildInputs(app.path).native;
    let stale = false;
    const stopWatching = watchFiles(app.path, () => {
      const now = buildInputs(app.path);
      stale = now.app !== inputs.app || now.native !== native;
      if (state.phase === 'ready' || state.phase === 'reloading' || (state.phase === 'error' && state.code === 'reloadFailed')) void hotReload.check();
    });
    return { app, appId, device, hotReload, isStale: () => stale, end: () => { stopWatching(); hotReload.stop(); } };
  };

  const handleEvent = (event: AppEvent) => {
    if (event.type === 'extracting') running?.hotReload.reset();
    if (onAppEvent) { onAppEvent(event); return; }
    if (!running) return;
    if (event.type === 'reloadDone') running.hotReload.heard('done');
    if (event.type === 'reloadSkipped') running.hotReload.heard('skipped');
    if (event.type === 'crashed') { running.hotReload.heard('done'); fail(new SessionError('appCrashed', 'relaunch', '', event.lines)); }
    if (event.type === 'processStarted') begin(waitForApp);
  };

  const waitForApp = async (signal: AbortSignal) => {
    enter('launching');
    await firstScreen(signal);
    ready();
    void running?.hotReload.check();
  };

  let stopLogs: (() => void) | null = null;
  const unfollow = () => { stopLogs?.(); stopLogs = null; };

  const buildAndRun = async (app: AppInfo, signal: AbortSignal) => {
    const tools = toolchain();
    const php = findPhp(app.path, env);
    if (!php) throw new SessionError('prerequisites', 'start');
    if (!emulator.device()) enter('booting');
    const device = await emulator.start(tools, signal);
    if (!app.hasAndroidProject) {
      enter('installingProject');
      demand(await builder.installProject(app.path, php, tools, signal), 'installFailed', 'start');
      active = { ...app, hasAndroidProject: true };
    }
    enter('building');
    const appId = await builder.readAppId(app.path, php, tools);
    signal.throwIfAborted();
    // Taken before the build: what changes while it runs is sent afterwards.
    const inputs = buildInputs(app.path);
    const built = snapshotFiles(app.path);
    unfollow();
    stopLogs = followApp(device.adb, appId, handleEvent);
    // The first screen can come before Artisan ends.
    const screen = firstScreen(signal);
    screen.catch(() => undefined);
    demand(await builder.build(app.path, php, tools, device.adb.serial, signal), 'buildFailed', 'rebuild');
    enter('launching');
    running = attach(app, appId, device, inputs, built);
    await screen;
    ready();
    void running.hotReload.check();
  };

  const start = (app: AppInfo) => {
    leaveApp();
    active = app;
    enter(emulator.device() ? 'building' : 'booting');
    begin((signal) => buildAndRun(app, signal));
  };

  const stop = async (reason: 'idle' | null = null) => {
    run.abort();
    leaveApp();
    unfollow();
    active = null;
    state = { phase: 'stopped', reason };
    const cleaned = emulator.stop().then(sweep);
    // The sweep ends every process of ours: a start asked meanwhile waits for it.
    work = Promise.all([work, cleaned]).then(() => undefined);
    await cleaned;
  };

  const relaunch = () => {
    const target = running;
    if (!target) return;
    begin(async (signal) => {
      enter('launching');
      const screen = firstScreen(signal);
      screen.catch(() => undefined);
      await target.device.adb.shell(`am force-stop ${target.appId}; am start -n ${target.appId}/${MAIN_ACTIVITY}`);
      await screen;
      ready();
      void target.hotReload.check();
    });
  };

  const idleTimer = setInterval(() => {
    const isWorking = 'since' in state;
    if (state.phase !== 'stopped' && !isWorking && emulator.device() && Date.now() - lastActivity > idleMs) void stop('idle');
  }, Math.max(250, Math.min(30_000, idleMs / 4)));

  return {
    state: () => state,
    active: () => active,
    needsRebuild: () => running?.isStale() ?? false,
    touch,
    start,
    stop,
    rebuild: () => { if (active) start(active); },
    recover: (recovery: Recovery) => {
      if (!active) return;
      if (recovery === 'relaunch' && running) relaunch();
      else if (recovery === 'reload' && running) void running.hotReload.force();
      else start(active);
    },
    emulatorLost: (lines: string[]) => {
      run.abort();
      leaveApp();
      unfollow();
      fail(new SessionError('emulatorLost', 'start', '', lines));
    },
    device: () => emulator.device(),
    /** True when the app itself is on the screen, not the system or a build in progress. */
    isAppShown: () => running !== null && state.phase !== 'launching',
    logs: async (): Promise<{ laravel: string[]; crashes: string[]; build: string[] }> => {
      const isBuilding = state.phase === 'building' || state.phase === 'installingProject';
      const build = isBuilding && active ? builder.buildLog(active.path, LOG_LINES) : [];
      if (!running) return { laravel: [], crashes: [], build };
      const [laravel, crashes] = await Promise.all([readLaravelLog(running.device.adb, running.appId, LOG_LINES), readCrashes(running.device.adb, running.appId)]);
      return { laravel, crashes, build };
    },
    dispose: async () => { clearInterval(idleTimer); await stop(); },
  };
};

export type Session = ReturnType<typeof createSession>;
