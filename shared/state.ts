/** What the service tells the panel. */

export type AppInfo = {
  /** Folder that holds the app's `composer.json`. */
  path: string;
  name: string;
  branch: string | null;
  /** False until `php artisan native:install android` has run. */
  hasAndroidProject: boolean;
};

export type ErrorCode =
  | 'prerequisites' | 'emulatorFailed' | 'bootTimeout' | 'emulatorLost' | 'installFailed' | 'buildFailed'
  | 'launchTimeout' | 'appCrashed' | 'reloadFailed' | 'unexpected';

/** The way out of an error, offered as the main button. */
export type Recovery = 'start' | 'rebuild' | 'relaunch' | 'reload';

export type Step = 'booting' | 'installingProject' | 'building' | 'launching' | 'reloading';

export type SessionState =
  | { phase: 'stopped'; reason: 'idle' | null }
  | { phase: Step; since: number }
  | { phase: 'ready'; updatedAt: number }
  | { phase: 'error'; code: ErrorCode; message: string; lines: string[]; recovery: Recovery };

export type PrerequisiteId = 'kvm' | 'emulator' | 'image' | 'platformTools' | 'jdk' | 'xcb' | 'php' | 'composer' | 'phpVersion' | 'dependencies' | 'env';

export type Fix = { kind: 'download' } | { kind: 'command'; command: string };
export type Prerequisite = { id: PrerequisiteId; ok: true } | { id: PrerequisiteId; ok: false; params: Record<string, string>; fix: Fix };

export type Snapshot = {
  state: SessionState;
  /** The app on the device, or being put on it. */
  active: AppInfo | null;
  /** The apps of the folder the panel is open in. */
  candidates: AppInfo[];
  prerequisites: Prerequisite[];
  /** A file the running build was made from has changed. */
  needsRebuild: boolean;
  downloading: boolean;
};

export const isStep = (state: SessionState): state is Extract<SessionState, { phase: Step }> => 'since' in state;
