import { spawn } from 'node:child_process';

export type Env = Record<string, string | undefined>;
export type ExecResult = { code: number; stdout: Buffer; stderr: string };
export type ExecOptions = { env?: Env; cwd?: string; input?: Buffer; timeoutMs?: number };
export type Exec = (command: string, args: string[], options?: ExecOptions) => Promise<ExecResult>;

const DEFAULT_TIMEOUT_MS = 30_000;
const NOT_STARTED = 127;

/** Runs a command without a shell. Never throws: a command that cannot start answers code 127. */
export const exec: Exec = (command, args, { env, cwd, input, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) => new Promise((resolve) => {
  const child = spawn(command, args, { env, cwd, stdio: ['pipe', 'pipe', 'pipe'], timeout: timeoutMs, killSignal: 'SIGKILL' });
  const stdout: Buffer[] = [];
  let stderr = '';
  child.stdout.on('data', (chunk: Buffer) => { stdout.push(chunk); });
  child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8'); });
  child.on('error', (error) => resolve({ code: NOT_STARTED, stdout: Buffer.alloc(0), stderr: error.message }));
  child.on('close', (code) => resolve({ code: code ?? 1, stdout: Buffer.concat(stdout), stderr }));
  // The command may exit before reading its input.
  child.stdin.on('error', () => undefined);
  child.stdin.end(input);
});

/** Variables of the host that no child may see: the service token among them. */
const isHostVariable = (name: string) => name.startsWith('OPENCHAMBER_') || name === 'ELECTRON_RUN_AS_NODE' || name === 'NODE_OPTIONS';

export const childEnv = (base: Env, extra: Env = {}): Env =>
  ({ ...Object.fromEntries(Object.entries(base).filter(([name]) => !isHostVariable(name))), ...extra });

export const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
