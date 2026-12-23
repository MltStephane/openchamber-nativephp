import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import type { AppInfo, Fix, Prerequisite, PrerequisiteId } from '../../shared/state.ts';
import { quote } from '../device/adb.ts';
import type { Env, Exec } from '../device/exec.ts';
import { findProgram, type Toolchain } from '../device/toolchain.ts';

const LAUNCHABLE_IMAGE = 'system-images;android-35;google_apis;x86_64';

const command = (text: string): Fix => ({ kind: 'command', command: text });
const minor = (version: string) => version.split('.').slice(0, 2).join('.');

/** The PHP version the bundled runtime is locked to, as `8.4`, with the text of the lock. */
const lockedPhp = (appPath: string): string | null => {
  try {
    const version = (JSON.parse(readFileSync(join(appPath, 'nativephp.lock'), 'utf8')) as { php?: { version?: unknown } }).php?.version;
    return typeof version === 'string' && version ? version : null;
  } catch { return null; }
};

/** The PHP to run Artisan with: the locked version when it is installed, else the default one. */
export const findPhp = (appPath: string, env: Env): string | null => {
  const locked = lockedPhp(appPath);
  return (locked && findProgram(`php${minor(locked)}`, env.PATH)) || findProgram('php', env.PATH);
};

/** Asks PHP its version once per binary, and again when the binary is replaced. */
export const createPhpVersions = (exec: Exec, env: Env) => {
  const known = new Map<string, Promise<string>>();
  return (php: string): Promise<string> => {
    const key = `${php}:${statSync(php).mtimeMs}`;
    const version = known.get(key) ?? exec(php, ['-r', 'echo PHP_MAJOR_VERSION.".".PHP_MINOR_VERSION;'], { env, timeoutMs: 10_000 }).then(({ stdout }) => stdout.toString('utf8').trim());
    known.set(key, version);
    return version;
  };
};

type Deps = { env: Env; phpVersion: (php: string) => Promise<string> };

/** Everything a build needs, in the order to solve it, each with the way to get what is missing. */
export const createPrerequisites = ({ env, phpVersion }: Deps) => async (toolchain: Toolchain, app: AppInfo | null): Promise<Prerequisite[]> => {
  const list: Prerequisite[] = [];
  const check = (id: PrerequisiteId, ok: boolean, fix: () => Fix, params: Record<string, string> = {}) => {
    list.push(ok ? { id, ok } : { id, ok, params, fix: fix() });
  };
  const sdkmanager = (packageName: string) => command(`yes | ${quote(join(toolchain.sdk, 'cmdline-tools/latest/bin/sdkmanager'))} '${packageName}'`);

  check('kvm', toolchain.hasKvm, () => command('sudo usermod -aG kvm "$USER"'));
  check('jdk', toolchain.jdk !== null, () => command('sudo apt-get install -y openjdk-21-jdk-headless'));
  check('platformTools', toolchain.adb !== null, () => sdkmanager('platform-tools'));
  check('emulator', toolchain.emulator !== null, () => sdkmanager('emulator'));
  check('image', toolchain.image !== null, () => sdkmanager(LAUNCHABLE_IMAGE));
  check('xcb', toolchain.hasXcbLibrary, () => ({ kind: 'download' }));

  const defaultPhp = findProgram('php', env.PATH);
  check('php', defaultPhp !== null, () => command('sudo apt-get install -y php-cli'));
  check('composer', findProgram('composer', env.PATH) !== null, () => command('sudo apt-get install -y composer'));
  if (!app) return list;

  const inApp = (text: string) => command(`cd ${quote(app.path)} && ${text}`);
  const locked = lockedPhp(app.path);
  const php = findPhp(app.path, env);
  if (locked && php) {
    const installed = await phpVersion(php);
    // Left to itself, `native:run` rewrites the lock, a tracked file, without asking.
    check('phpVersion', installed === minor(locked),
      () => inApp(`sed -i 's/"version": "${locked.replace(/[^\d.]/g, '')}"/"version": "${installed}"/' nativephp.lock && php artisan native:install android --force`),
      { locked: minor(locked), installed });
  }
  check('dependencies', existsSync(join(app.path, 'vendor', 'autoload.php')), () => inApp('composer install'));
  check('env', existsSync(join(app.path, '.env')), () => inApp('cp .env.example .env && php artisan key:generate'));
  return list;
};
