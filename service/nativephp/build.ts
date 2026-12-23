import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { delimiter, join } from 'node:path';

import type { Env, Exec } from '../device/exec.ts';
import { ofBuild } from '../device/processes.ts';
import type { Toolchain } from '../device/toolchain.ts';
import { readDotenv } from './dotenv.ts';

export type RunOptions = { cwd: string; env: Env; signal: AbortSignal; onOutput: (text: string) => void };
/** Runs a long command in its own process group; aborting ends the group. Answers its exit code. */
export type RunLong = (command: string, args: string[], options: RunOptions) => Promise<number>;
export type CommandResult = { ok: true } | { ok: false; message: string; lines: string[] };

const BUILD_LOG = join('nativephp', 'android-build.log');
const LAUNCHED = 'App launched on device';
const OUTPUT_LIMIT = 200_000;
const USEFUL_LINES = 30;
/** A tool that names its error last has explained it just before. */
const MIN_CONTEXT = 12;
const APP_ID = /^[A-Za-z]\w*(\.[A-Za-z]\w*)+$/;

/** Where a failure explains itself: Kotlin and Java errors, Gradle's report, NativePHP's own errors, PHP's. */
const FAILURE_LINE = /^(e: |In \S+\.php line \d+:|w: .*error|\* What went wrong|.*: error: |\[[\d: -]+\] ERROR|\s*(PHP )?(Fatal|Parse) error|\s*ERROR\b)|Exception\b.*:|Could not |No space left/;
const NOISE = /^\s*(at |\.\.\. \d+ more|\* Try:|> Run with|> Get more help|$)/;

const plain = (text: string) => text.replace(/\x1b\[[\d;?]*[A-Za-z]/g, '').replaceAll('\r', '\n');

/** The lines that say why a build failed: from the first error on, without stack traces. */
export const usefulLines = (text: string): string[] => {
  const lines = plain(text).split('\n').filter((line) => !NOISE.test(line)).map((line) => line.trimEnd());
  const first = lines.findIndex((line) => FAILURE_LINE.test(line));
  return first === -1 ? lines.slice(-USEFUL_LINES) : lines.slice(Math.min(first, Math.max(0, lines.length - MIN_CONTEXT))).slice(0, USEFUL_LINES);
};

export const runLong: RunLong = (command, args, { cwd, env, signal, onOutput }) => new Promise((resolve) => {
  const child = spawn(command, args, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const end = () => {
    if (child.pid) try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already gone */ }
    // What it forked may keep its output open.
    child.once('exit', () => resolve(1));
  };
  signal.addEventListener('abort', end, { once: true });
  child.stdout.on('data', (chunk: Buffer) => onOutput(chunk.toString('utf8')));
  child.stderr.on('data', (chunk: Buffer) => onOutput(chunk.toString('utf8')));
  child.on('error', (error) => { onOutput(error.message); resolve(127); });
  child.on('close', (code) => { signal.removeEventListener('abort', end); resolve(code ?? 1); });
});

type RunReport = { ok?: boolean; stage?: string; error?: string; hint?: string };

/** The last line of `native:run --json`. */
const readReport = (output: string): RunReport | null => {
  const line = plain(output).trim().split('\n').findLast((candidate) => candidate.startsWith('{'));
  if (!line) return null;
  try { return JSON.parse(line) as RunReport; } catch { return null; }
};

const read = (path: string) => { try { return readFileSync(path, 'utf8'); } catch { return ''; } };

type BuilderDeps = {
  dataDir: string;
  env: Env;
  exec: Exec;
  run: RunLong;
  /** Ends what an interrupted build left running, such as a Gradle worker. */
  sweep: () => Promise<void>;
};

/** Artisan commands of one app: the Android project, the build, the app identifier. */
export const createBuilder = ({ dataDir, env, exec, run, sweep }: BuilderDeps) => {
  const artisanEnv = (php: string, toolchain: Toolchain): Env => {
    // Artisan calls `php` and `composer` again: they must get the same PHP.
    const programs = join(dataDir, 'bin');
    mkdirSync(programs, { recursive: true });
    rmSync(join(programs, 'php'), { force: true });
    symlinkSync(php, join(programs, 'php'));
    return {
      ...env,
      ...ofBuild,
      PATH: [programs, join(toolchain.jdk ?? '', 'bin'), join(toolchain.sdk, 'platform-tools'), env.PATH].join(delimiter),
      JAVA_HOME: toolchain.jdk ?? undefined,
      ANDROID_HOME: toolchain.sdk,
      ANDROID_SDK_ROOT: toolchain.sdk,
      // A numbered version is only unpacked once on the device: the next build would keep running the old code.
      NATIVEPHP_APP_VERSION: 'DEBUG',
      // A daemon would keep several GB for three hours after the build.
      GRADLE_OPTS: [env.GRADLE_OPTS, '-Dorg.gradle.daemon=false', '-Dkotlin.compiler.execution.strategy=in-process'].filter(Boolean).join(' '),
    };
  };

  const artisan = async (appPath: string, php: string, toolchain: Toolchain, args: string[], signal: AbortSignal) => {
    let output = '';
    const code = await run(php, ['artisan', ...args, '--no-interaction', '--no-ansi'], {
      cwd: appPath,
      env: artisanEnv(php, toolchain),
      signal,
      onOutput: (text) => { output = (output + text).slice(-OUTPUT_LIMIT); },
    });
    if (signal.aborted) await sweep();
    signal.throwIfAborted();
    return { code, output };
  };

  return {
    installProject: async (appPath: string, php: string, toolchain: Toolchain, signal: AbortSignal): Promise<CommandResult> => {
      const { code, output } = await artisan(appPath, php, toolchain, ['native:install', 'android'], signal);
      return code === 0 ? { ok: true } : { ok: false, message: '', lines: usefulLines(output) };
    },

    /** Compiles, installs and opens the app on one device. */
    build: async (appPath: string, php: string, toolchain: Toolchain, serial: string, signal: AbortSignal): Promise<CommandResult> => {
      const supportsJson = read(join(appPath, 'vendor/nativephp/mobile/src/Commands/RunCommand.php')).includes('{--json');
      const { code, output } = await artisan(appPath, php, toolchain,
        ['native:run', 'android', serial, '--no-tty', '--build=debug', ...(supportsJson ? ['--json'] : [])], signal);
      const log = read(join(appPath, BUILD_LOG));
      const report = supportsJson ? readReport(output) : null;
      // The exit code alone is not enough: some versions answer 0 after a failure. An app that was opened
      // but is not running yet is left to the wait for its first screen.
      const launched = log.includes(LAUNCHED) && (code === 0 || report?.stage === 'verify');
      if (launched && (report?.ok ?? true)) return { ok: true };
      if (launched && report?.stage === 'verify') return { ok: true };
      const fromGradle = report ? report.stage === 'build' || report.stage === 'install' : log.includes('ERROR');
      return { ok: false, message: [report?.error, report?.hint].filter(Boolean).join(' '), lines: usefulLines(fromGradle ? log : output) };
    },

    /** End of the running build's log. */
    buildLog: (appPath: string, count: number): string[] => plain(read(join(appPath, BUILD_LOG))).split('\n').filter((line) => line.trim()).slice(-count),

    /** The identifier Android knows the app by. It ends up in device commands, so its form is checked. */
    readAppId: async (appPath: string, php: string, toolchain: Toolchain): Promise<string> => {
      const fromEnv = readDotenv(appPath, 'NATIVEPHP_APP_ID');
      if (fromEnv && APP_ID.test(fromEnv)) return fromEnv;
      const { stdout } = await exec(php, ['artisan', 'config:show', 'nativephp.app_id', '--no-ansi'], { cwd: appPath, env: artisanEnv(php, toolchain) });
      const computed = stdout.toString('utf8').trim().split(/\s+/).at(-1) ?? '';
      if (!APP_ID.test(computed)) throw new Error('NATIVEPHP_APP_ID is missing or invalid');
      return computed;
    },
  };
};

export type Builder = ReturnType<typeof createBuilder>;
