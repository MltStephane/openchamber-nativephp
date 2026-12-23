import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** One value of the app's `.env`, or null when the file or the key is missing or empty. */
export const readDotenv = (appPath: string, key: string): string | null => {
  let text = '';
  try { text = readFileSync(join(appPath, '.env'), 'utf8'); } catch { return null; }
  const raw = new RegExp(`^\\s*(?:export\\s+)?${key}\\s*=(.*)$`, 'm').exec(text)?.[1]?.trim() ?? '';
  const quoted = /^(["'])(.*?)\1/.exec(raw);
  return (quoted ? quoted[2] : raw.replace(/\s+#.*$/, '')) || null;
};
