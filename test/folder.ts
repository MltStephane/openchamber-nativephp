import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** An empty folder, removed when the test file ends. */
export const folder = (): string => {
  const path = mkdtempSync(join(tmpdir(), 'nativephp-test-'));
  process.once('exit', () => rmSync(path, { recursive: true, force: true }));
  return path;
};
process.setMaxListeners(100);
