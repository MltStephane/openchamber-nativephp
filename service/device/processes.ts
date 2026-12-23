import { readFileSync, readdirSync } from 'node:fs';

import { sleep, type Env } from './exec.ts';

/** Every long-lived child carries this variable, so what it forks can be found again. */
const OWNER_VARIABLE = 'NATIVEPHP_PANEL_OWNER';
const POLL_MS = 50;

const BUILD_VARIABLE = 'NATIVEPHP_PANEL_BUILD';

export const ownedBy = (dataDir: string): Env => ({ [OWNER_VARIABLE]: dataDir });
/** Tells the processes of a build apart: they can end while the device goes on. */
export const ofBuild: Env = { [BUILD_VARIABLE]: '1' };

const readProc = (pid: number, file: 'cmdline' | 'environ' | 'stat'): string => {
  try { return readFileSync(`/proc/${pid}/${file}`, 'utf8'); } catch { return ''; }
};

export const commandLine = (pid: number): string[] => readProc(pid, 'cmdline').split('\0').filter(Boolean);
export const hasVariable = (pid: number, name: string, value: string): boolean => readProc(pid, 'environ').split('\0').includes(`${name}=${value}`);

/** A zombie waits for its parent and holds nothing: it counts as ended. */
export const isRunning = (pid: number): boolean => {
  const state = /\) (\w)/.exec(readProc(pid, 'stat'))?.[1];
  return state !== undefined && state !== 'Z';
};

const signal = (pid: number, name: NodeJS.Signals) => {
  try { process.kill(pid, name); } catch { /* already gone */ }
};

/** SIGTERM, then SIGKILL for what is still alive after the grace period. */
export const endProcesses = async (pids: number[], graceMs: number): Promise<void> => {
  for (const pid of pids) signal(pid, 'SIGTERM');
  for (let waited = 0; waited < graceMs && pids.some(isRunning); waited += POLL_MS) await sleep(POLL_MS);
  for (const pid of pids.filter(isRunning)) signal(pid, 'SIGKILL');
};

/** Processes started for this data folder, or its builds only. The adb server is shared with other tools and is left alone. */
export const ownedProcesses = (dataDir: string, only?: 'builds'): number[] => readdirSync('/proc')
  .map(Number)
  .filter((pid) => Number.isInteger(pid) && pid !== process.pid
    && hasVariable(pid, OWNER_VARIABLE, dataDir)
    && (only !== 'builds' || hasVariable(pid, BUILD_VARIABLE, '1'))
    && !commandLine(pid).includes('fork-server'));
