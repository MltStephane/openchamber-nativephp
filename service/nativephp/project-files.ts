import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, watch, type FSWatcher } from 'node:fs';
import { join } from 'node:path';

/** Relative path to a version of the file: its date and size. */
export type FileSnapshot = ReadonlyMap<string, string>;
export type FileChanges = { changed: string[]; removed: string[] };

const WATCHED_FOLDERS = ['app', 'resources', 'routes', 'config', 'database', 'public', 'lang'];

/** What NativePHP's own watcher leaves out (`WatchesAndroid.php`), except pictures, plus the Vite files of a dev server. */
const EXCLUDED = [
  /(^|\/)\.git/, /(^|\/)(vendor|node_modules)(\/|$)/, /(^|\/)(\.DS_Store|Thumbs\.db)$/,
  /\.(swp|tmp|log)$/, /~$/,
  /\.(mp4|avi|mov|wmv|mp3|wav)$/i, /\.(zip|tar|gz|rar|7z)$/i, /\.(pdf|doc|docx|xls|xlsx)$/i,
  /\.sqlite(-\w+)?$/, /^public\/(storage|vendor)(\/|$)/, /^public\/([\w-]+-)?hot$/,
];

/** What a running build was made from: a change here needs a new one. */
const BUILD_FILES = ['.env', 'composer.lock'];
const BUILD_FOLDERS = ['nativephp/android/app/src/main/java', 'nativephp/android/app/src/main/res', 'nativephp/resources'];
const BUILD_SCRIPTS = ['nativephp/android/app/build.gradle.kts', 'nativephp/android/build.gradle.kts', 'nativephp/android/gradle.properties', 'nativephp/android/app/src/main/AndroidManifest.xml'];

const DEBOUNCE_MS = 150;

const isExcluded = (path: string) => EXCLUDED.some((pattern) => pattern.test(path));

/** Every file under `folder`, and every folder met. Links are not followed. */
const walk = (root: string, folder: string, files: Map<string, string>, directories: string[]) => {
  let entries;
  try { entries = readdirSync(join(root, folder), { withFileTypes: true }); } catch { return; }
  directories.push(folder);
  for (const entry of entries) {
    const path = `${folder}/${entry.name}`;
    if (isExcluded(path)) continue;
    if (entry.isDirectory()) walk(root, path, files, directories);
    else if (entry.isFile()) {
      // It may be gone since it was listed.
      const stat = statSync(join(root, path), { throwIfNoEntry: false });
      if (stat) files.set(path, `${stat.mtimeMs}:${stat.size}`);
    }
  }
};

const scan = (root: string, folders: string[]) => {
  const files = new Map<string, string>();
  const directories: string[] = [];
  for (const folder of folders) walk(root, folder, files, directories);
  return { files, directories };
};

export const snapshotFiles = (root: string): FileSnapshot => scan(root, WATCHED_FOLDERS).files;

export const compareFiles = (before: FileSnapshot, after: FileSnapshot): FileChanges => ({
  changed: [...after].filter(([path, version]) => before.get(path) !== version).map(([path]) => path),
  removed: [...before.keys()].filter((path) => !after.has(path)),
});

const contentHash = (path: string) => {
  try { return createHash('sha1').update(readFileSync(path)).digest('hex'); } catch { return ''; }
};

/** By content for the few files an editor or git may rewrite as they were. */
export const buildInputs = (root: string): { app: string; native: string } => ({
  app: BUILD_FILES.map((path) => contentHash(join(root, path))).join(),
  native: [...BUILD_SCRIPTS.map((path) => contentHash(join(root, path))), ...[...scan(root, BUILD_FOLDERS).files].flat()].join(),
});

/**
 * Calls `onChange` shortly after something moved in the app. It only wakes the caller, who compares snapshots:
 * missed, repeated or misnamed events do not matter.
 */
export const watchFiles = (root: string, onChange: () => void): (() => void) => {
  const watchers = new Map<string, FSWatcher>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const follow = () => {
    const wanted = new Set(['.', ...scan(root, [...WATCHED_FOLDERS, ...BUILD_FOLDERS]).directories]);
    for (const [folder, watcher] of watchers) if (!wanted.has(folder)) { watcher.close(); watchers.delete(folder); }
    for (const folder of wanted) {
      if (watchers.has(folder)) continue;
      try {
        const watcher = watch(join(root, folder), wake);
        watcher.on('error', () => { watcher.close(); watchers.delete(folder); });
        watchers.set(folder, watcher);
      } catch { /* removed since it was listed */ }
    }
  };
  const wake = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { follow(); onChange(); }, DEBOUNCE_MS);
  };

  follow();
  return () => {
    if (timer) clearTimeout(timer);
    for (const watcher of watchers.values()) watcher.close();
    watchers.clear();
  };
};
