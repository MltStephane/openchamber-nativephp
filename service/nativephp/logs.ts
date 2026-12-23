import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

import type { Adb } from '../device/adb.ts';

export type AppEvent =
  | { type: 'processStarted' | 'extracting' | 'firstContent' | 'reloadDone' | 'reloadSkipped' }
  | { type: 'crashed'; lines: string[] };

/** Log lines of the NativePHP shell, the same in 4.6 to 4.8. */
const EVENTS: [RegExp, Exclude<AppEvent['type'], 'crashed'>][] = [
  [/ MainActivity: .*Registering bridge functions/, 'processStarted'],
  [/ LaravelEnvironment: .*Extracting Laravel bundle/, 'extracting'],
  [/ MainActivity: .*First content \(/, 'firstContent'],
  [/ HotReload: HMR#\d+ executing PHP for /, 'reloadDone'],
  // An app shown in a WebView has no native screen to run again.
  [/ HotReload: Persistent runtime rebooted in /, 'reloadDone'],
  [/ HotReload: .*SKIPPED/, 'reloadSkipped'],
];
const FILTERS = ['MainActivity:D', 'LaravelEnvironment:D', 'HotReload:D', 'AndroidRuntime:E', 'DEBUG:F', '*:S'];

const LARAVEL_LOG = 'app_storage/persisted_data/storage/logs/laravel.log';
const STACK_FRAME = /^(#\d+ |\[stacktrace\]|"\}\s*$)/;
/** One exception writes around 60 frames: enough is read to reach the messages above them. */
const RAW_LINES = 1000;
const CRASH_LINES = 25;
const RESTART_MS = 1000;
const MAX_LINE = 2000;

export const readEvent = (line: string): Exclude<AppEvent['type'], 'crashed'> | null => EVENTS.find(([pattern]) => pattern.test(line))?.[1] ?? null;

/** Reads a crash report line by line and answers its lines once it names this app. */
export const createCrashReader = (appId: string) => {
  let report: string[] = [];
  return (line: string): string[] | null => {
    const message = / [EF] (AndroidRuntime|DEBUG\s*): (.*)$/.exec(line)?.[2];
    if (message === undefined) return null;
    if (/^FATAL EXCEPTION|^\*\*\* \*\*\*/.test(message)) report = [];
    report.push(message);
    const isOurs = message.startsWith(`Process: ${appId},`) || message.includes(`>>> ${appId} <<<`);
    // The cause follows the line that names the process.
    return isOurs ? report : null;
  };
};

/** Follows what the app writes to the device's log until the returned function is called. */
export const followApp = (adb: Adb, appId: string, onEvent: (event: AppEvent) => void): (() => void) => {
  let stopped = false;
  let child: ReturnType<typeof spawn> | null = null;
  const start = () => {
    const readCrash = createCrashReader(appId);
    const logcat = spawn(adb.path, ['-s', adb.serial, 'logcat', '-T', '1', ...FILTERS], { env: adb.env, stdio: ['ignore', 'pipe', 'ignore'] });
    child = logcat;
    createInterface({ input: logcat.stdout }).on('line', (line) => {
      if (stopped) return;
      const type = readEvent(line);
      if (type) onEvent({ type });
      const report = readCrash(line);
      // The rest of the report comes in the same burst.
      if (report) setTimeout(() => { if (!stopped) onEvent({ type: 'crashed', lines: report.slice(0, CRASH_LINES) }); }, 300);
    });
    logcat.on('error', () => undefined);
    logcat.on('close', () => { if (!stopped) setTimeout(() => { if (!stopped) start(); }, RESTART_MS); });
  };
  start();
  return () => { stopped = true; child?.kill('SIGKILL'); };
};

/** The last lines that say something: frames would push the messages out. */
export const readableTail = (text: string, count: number): string[] => text.split('\n').filter((line) => line.trim() && !STACK_FRAME.test(line)).slice(-count).map((line) => line.slice(0, MAX_LINE));

/** Last lines of the app's `laravel.log`; empty when it has written nothing. */
export const readLaravelLog = async (adb: Adb, appId: string, count: number): Promise<string[]> => {
  const { code, stdout } = await adb.shell(`run-as ${appId} tail -n ${RAW_LINES} ${LARAVEL_LOG}`, { timeoutMs: 10_000 });
  return code === 0 ? readableTail(stdout.toString('utf8'), count) : [];
};

/** The device's crash reports that name this app, oldest first. */
export const readCrashes = async (adb: Adb, appId: string): Promise<string[]> => {
  const { stdout } = await adb.run(['logcat', '-b', 'crash', '-d', '-t', '300'], { timeoutMs: 10_000 });
  const readCrash = createCrashReader(appId);
  const reports = new Set<string[]>();
  for (const line of stdout.toString('utf8').split('\n')) {
    const report = readCrash(line);
    if (report) reports.add(report);
  }
  return [...reports].slice(-2).flatMap((report) => report.slice(0, CRASH_LINES));
};
