import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import type { AgentAddress } from '../shared/agent-file.ts';

/** Written aside then renamed, so the plugin never reads half a file. Only this user can read it. */
export const publishAddress = (file: string, address: AgentAddress): void => {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const draft = `${file}.${process.pid}`;
  writeFileSync(draft, JSON.stringify(address), { mode: 0o600 });
  renameSync(draft, file);
};

/** Removes the file, unless a newer service has already replaced it. */
export const withdrawAddress = (file: string, { token }: AgentAddress): void => {
  try {
    if ((JSON.parse(readFileSync(file, 'utf8')) as Partial<AgentAddress>).token === token) rmSync(file);
  } catch { /* already gone */ }
};
