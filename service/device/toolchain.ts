import { accessSync, constants, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { delimiter, join } from 'node:path';

import type { Env, Exec } from './exec.ts';

export type SystemImage = { platform: string; tag: string };
export type Toolchain = {
  sdk: string;
  adb: string | null;
  emulator: string | null;
  image: SystemImage | null;
  jdk: string | null;
  /** Folder of the downloaded libraries, for `LD_LIBRARY_PATH`. */
  libraries: string;
  hasXcbLibrary: boolean;
  hasKvm: boolean;
};

const PREFERRED_PLATFORM = 'android-35';
const IMAGE_TAG = 'google_apis';
const MIN_JDK = 17;
const PREFERRED_JDK = 21;
const XCB_LIBRARY = 'libX11-xcb.so.1';
const XCB_PACKAGE = 'libx11-xcb1';
const SYSTEM_LIBRARY_FOLDERS = ['/usr/lib/x86_64-linux-gnu', '/lib/x86_64-linux-gnu', '/usr/lib64', '/lib64', '/usr/lib'];
const DOWNLOADED_LIBRARIES = ['usr', 'lib', 'x86_64-linux-gnu'];

const isAccessible = (path: string, mode: number) => { try { accessSync(path, mode); return true; } catch { return false; } };
const existing = (path: string) => (isAccessible(path, constants.X_OK) ? path : null);
const entries = (folder: string): string[] => { try { return readdirSync(folder); } catch { return []; } };

/** Absolute path of a program in a `PATH` value, or null. */
export const findProgram = (name: string, path: string | undefined): string | null =>
  (path ?? '').split(delimiter).filter(Boolean).map((folder) => join(folder, name)).find((file) => isAccessible(file, constants.X_OK)) ?? null;

const apiLevel = (platform: string) => Number(platform.replace('android-', '')) || 0;

const findImage = (sdk: string): SystemImage | null => {
  const platforms = entries(join(sdk, 'system-images')).filter((platform) => existsSync(join(sdk, 'system-images', platform, IMAGE_TAG, 'x86_64', 'system.img')));
  const platform = platforms.includes(PREFERRED_PLATFORM) ? PREFERRED_PLATFORM : platforms.sort((a, b) => apiLevel(b) - apiLevel(a))[0];
  return platform ? { platform, tag: IMAGE_TAG } : null;
};

const jdkVersion = (folder: string) => Number(/(\d+)/.exec(folder.split('/').at(-1) ?? '')?.[1] ?? 0);

/** A JDK has `javac`; the `java` of the system is often a runtime only. */
const findJdk = (env: Env): string | null => {
  const installed = [join(env.HOME ?? '', '.local/share/jdk'), '/usr/lib/jvm']
    .flatMap((parent) => entries(parent).map((name) => join(parent, name)))
    .filter((folder) => jdkVersion(folder) >= MIN_JDK)
    .sort((a, b) => Math.abs(jdkVersion(a) - PREFERRED_JDK) - Math.abs(jdkVersion(b) - PREFERRED_JDK));
  return [...installed, env.JAVA_HOME].find((folder): folder is string => Boolean(folder) && existsSync(join(folder!, 'bin', 'javac'))) ?? null;
};

export const sdkFolder = (env: Env): string =>
  [env.ANDROID_HOME, env.ANDROID_SDK_ROOT].find((folder) => folder && existsSync(folder)) ?? join(env.HOME ?? '', 'Android', 'Sdk');

const librariesIn = (dataDir: string) => join(dataDir, 'libraries');

/** What this machine has to run a virtual device. Reads the disk only. */
export const findToolchain = (env: Env, dataDir: string): Toolchain => {
  const sdk = sdkFolder(env);
  const libraries = join(librariesIn(dataDir), ...DOWNLOADED_LIBRARIES);
  return {
    sdk,
    adb: existing(join(sdk, 'platform-tools', 'adb')),
    emulator: existing(join(sdk, 'emulator', 'emulator')),
    image: findImage(sdk),
    jdk: findJdk(env),
    libraries,
    hasXcbLibrary: [...SYSTEM_LIBRARY_FOLDERS, libraries].some((folder) => existsSync(join(folder, XCB_LIBRARY))),
    hasKvm: isAccessible('/dev/kvm', constants.R_OK | constants.W_OK),
  };
};

/** Fetches the X11 library the emulator loads, without root: the package is unpacked in the data folder. */
export const downloadXcbLibrary = async (exec: Exec, env: Env, dataDir: string): Promise<void> => {
  const folder = librariesIn(dataDir);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  const download = await exec('apt-get', ['download', XCB_PACKAGE], { env, cwd: folder, timeoutMs: 120_000 });
  const archive = entries(folder).find((name) => name.endsWith('.deb'));
  if (download.code !== 0 || !archive) throw new Error(download.stderr.trim() || `${XCB_PACKAGE} could not be downloaded`);
  const unpack = await exec('dpkg-deb', ['-x', archive, '.'], { env, cwd: folder });
  if (unpack.code !== 0) throw new Error(unpack.stderr.trim());
};
