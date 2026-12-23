import type { Env, Exec, ExecOptions, ExecResult } from './exec.ts';

const SAFE_WORD = /^[\w.:/@%+=,-]+$/;

/** One argument of a command line read by the device's shell. */
export const quote = (word: string): string => (SAFE_WORD.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`);

/** adb bound to one device. */
export const createAdb = ({ exec, path, serial, env }: { exec: Exec; path: string; serial: string; env: Env }) => {
  const run = (args: string[], options: ExecOptions = {}): Promise<ExecResult> => exec(path, ['-s', serial, ...args], { env, ...options });
  return {
    path,
    serial,
    env,
    run,
    /** `command` is read by the device's shell: quote what does not come from this code. */
    shell: (command: string, options?: ExecOptions) => run(['shell', command], options),
    property: async (name: string) => (await run(['shell', 'getprop', name], { timeoutMs: 5000 })).stdout.toString('utf8').trim(),
    /** Presses Android key codes one after the other; those of one step are held together. */
    pressKeys: (...steps: number[][]) => run(['shell', steps.map((codes) => `input ${codes.length > 1 ? 'keycombination' : 'keyevent'} ${codes.join(' ')}`).join(' && ')]),
  };
};

export type Adb = ReturnType<typeof createAdb>;
