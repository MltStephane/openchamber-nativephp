import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

import type { AppInfo } from '../../shared/state.ts';
import { readDotenv } from './dotenv.ts';

const PACKAGE = 'nativephp/mobile';
const SKIPPED_FOLDERS = new Set(['vendor', 'node_modules', 'apps']);
/** The name a new Laravel project comes with says nothing. */
const DEFAULT_NAME = 'Laravel';

const readText = (path: string): string | null => { try { return readFileSync(path, 'utf8'); } catch { return null; } };

const folders = (parent: string): string[] => {
  try {
    return readdirSync(parent, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && !SKIPPED_FOLDERS.has(entry.name))
      .map((entry) => join(parent, entry.name))
      .sort();
  } catch { return []; }
};

const usesNativePhp = (folder: string): boolean => {
  const text = readText(join(folder, 'composer.json'));
  if (!text) return false;
  try { return Boolean((JSON.parse(text) as { require?: Record<string, string> }).require?.[PACKAGE]); } catch { return false; }
};

type Repository = { root: string; gitDir: string | null; name: string };

/** Reads git's files instead of running git: this happens at every refresh of the panel. */
const findRepository = (directory: string): Repository => {
  for (let folder = resolve(directory); ; folder = dirname(folder)) {
    const marker = join(folder, '.git');
    if (existsSync(marker)) {
      if (statSync(marker).isDirectory()) return { root: folder, gitDir: marker, name: basename(folder) };
      // A worktree: `.git` is a file that points inside the main repository.
      const gitDir = /^gitdir:\s*(.+)$/m.exec(readText(marker) ?? '')?.[1]?.trim();
      const main = gitDir && /^(.+)\/\.git\/worktrees\//.exec(resolve(folder, gitDir))?.[1];
      return { root: folder, gitDir: gitDir ? resolve(folder, gitDir) : null, name: basename(main || folder) };
    }
    if (folder === dirname(folder)) return { root: resolve(directory), gitDir: null, name: basename(resolve(directory)) };
  }
};

const readBranch = (gitDir: string | null): string | null => {
  const head = gitDir && readText(join(gitDir, 'HEAD'))?.trim();
  if (!head) return null;
  return /^ref: refs\/heads\/(.+)$/.exec(head)?.[1] ?? head.slice(0, 7);
};

/** The NativePHP apps of the repository that holds `directory`: at its root, in `apps/`, then one level down. */
export const findApps = (directory: string): AppInfo[] => {
  if (!existsSync(directory)) return [];
  const { root, gitDir, name } = findRepository(directory);
  const branch = readBranch(gitDir);
  return [root, ...folders(join(root, 'apps')), ...folders(root)].filter(usesNativePhp).map((path) => {
    const appName = readDotenv(path, 'APP_NAME');
    return {
      path,
      name: appName && appName !== DEFAULT_NAME ? appName : name,
      branch,
      hasAndroidProject: existsSync(join(path, 'nativephp', 'android', 'gradlew')),
    };
  });
};
