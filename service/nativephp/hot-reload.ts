import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import type { Adb } from '../device/adb.ts';
import type { Exec } from '../device/exec.ts';
import { compareFiles, snapshotFiles, type FileChanges, type FileSnapshot } from './project-files.ts';

const SIGNAL = 'storage/framework/reload_signal.json';
const REMOVED_LIST = 'storage/framework/reload_removed';
const RELOAD_TIMEOUT_MS = 30_000;
const SKIPPED_RETRY_MS = 1000;
const PUSH_ATTEMPTS = 3;
const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024;

const signalText = () => JSON.stringify({ timestamp: Math.floor(Date.now() / 1000), reload_type: 'hot_reload', platform: 'android' });

type PushDeps = { exec: Exec; adb: Pick<Adb, 'shell' | 'env'>; appPath: string; appId: string };

/**
 * Sends the changes and the signal in one command. File names travel inside the archive, never in the command:
 * the removed ones as a list the device reads. Every path is relative, so all stays in `app_storage/laravel`.
 */
export const pushChanges = async ({ exec, adb, appPath, appId }: PushDeps, { changed, removed }: FileChanges): Promise<void> => {
  const staging = mkdtempSync(join(tmpdir(), 'nativephp-reload-'));
  try {
    mkdirSync(join(staging, dirname(SIGNAL)), { recursive: true });
    writeFileSync(join(staging, SIGNAL), signalText());
    writeFileSync(join(staging, REMOVED_LIST), removed.map((path) => `./${path}\0`).join(''));
    const archive = await exec('tar', [
      '-cf', '-', '--owner=0', '--group=0',
      '-C', staging, SIGNAL, REMOVED_LIST,
      '-C', appPath, '--null', '--verbatim-files-from', '-T', '-',
    ], { env: adb.env, input: Buffer.from(changed.map((path) => `./${path}\0`).join('')) });
    if (archive.code !== 0) throw new Error(archive.stderr.trim() || 'tar failed');
    if (archive.stdout.length > MAX_ARCHIVE_BYTES) throw new Error('Too much to send at once: rebuild the app');
    // `m` dates the files of now: Blade recompiles a view only when it is newer than its compiled version.
    const { code, stdout, stderr } = await adb.shell(
      `run-as ${appId} sh -c 'cd app_storage/laravel && tar -xmof - && xargs -0 -r rm -f -- < ${REMOVED_LIST} && rm -f ${REMOVED_LIST} && touch ${SIGNAL}'`,
      { input: archive.stdout, timeoutMs: 60_000 },
    );
    if (code !== 0) throw new Error((stderr + stdout.toString('utf8')).trim() || 'adb failed');
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
};

type HotReloadDeps = PushDeps & {
  /** The app's files when the running build was made. */
  built: FileSnapshot;
  onReloading: () => void;
  onDone: () => void;
  onFailed: (message: string) => void;
  timeoutMs?: number;
};

type Outcome = 'done' | 'skipped' | 'timeout';

/** Keeps the app's files on the device equal to the project's, one reload at a time. */
export const createHotReload = ({ built, onReloading, onDone, onFailed, timeoutMs = RELOAD_TIMEOUT_MS, ...push }: HotReloadDeps) => {
  let sent = built;
  let running = false;
  let again = false;
  let stopped = false;
  let settle: ((outcome: Outcome) => void) | null = null;

  const outcome = (waitMs: number) => new Promise<Outcome>((resolve) => {
    const timer = setTimeout(() => settle?.('timeout'), waitMs);
    settle = (result) => { clearTimeout(timer); settle = null; resolve(result); };
  });

  /** The app drops a signal that reaches it while it reloads: it is sent again until it is heard. */
  const reload = async (changes: FileChanges) => {
    const deadline = Date.now() + timeoutMs;
    let answer = outcome(timeoutMs);
    await pushChanges(push, changes);
    for (;;) {
      const result = await answer;
      if (result === 'done' || stopped) return;
      if (result === 'timeout') throw new Error('');
      await new Promise((resolve) => { setTimeout(resolve, SKIPPED_RETRY_MS); });
      answer = outcome(Math.max(1, deadline - Date.now()));
      await pushChanges(push, { changed: [], removed: [] });
    }
  };

  const sendLatest = async (force: boolean): Promise<boolean> => {
    for (let attempt = 1; ; attempt++) {
      const latest = snapshotFiles(push.appPath);
      const changes = compareFiles(sent, latest);
      if (!force && !changes.changed.length && !changes.removed.length) return false;
      onReloading();
      try {
        await reload(changes);
        sent = latest;
        return true;
      } catch (error) {
        settle?.('timeout');
        // A file removed between the listing and the archive: list again.
        if (attempt < PUSH_ATTEMPTS && error instanceof Error && error.message.includes('No such file')) continue;
        throw error;
      }
    }
  };

  const run = async (force: boolean) => {
    if (running) { again = true; return; }
    running = true;
    let reloaded = false;
    try {
      do {
        again = false;
        reloaded = await sendLatest(force) || reloaded;
        force = false;
      } while (again && !stopped);
      if (reloaded && !stopped) onDone();
    } catch (error) {
      if (!stopped) onFailed(error instanceof Error ? error.message : String(error));
    } finally {
      running = false;
    }
  };

  return {
    /** Something may have changed in the project. */
    check: () => run(false),
    /** Asks the app to reload even without a change. */
    force: () => run(true),
    /** The app unpacked its build again: what was sent since is lost. */
    reset: () => { sent = built; },
    heard: (result: 'done' | 'skipped') => { settle?.(result); },
    stop: () => { stopped = true; settle?.('timeout'); },
  };
};

export type HotReload = ReturnType<typeof createHotReload>;
