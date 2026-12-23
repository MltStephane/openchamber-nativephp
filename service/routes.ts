import type { AppInfo, Prerequisite, Recovery, Snapshot } from '../shared/state.ts';
import type { Reply } from './http.ts';
import type { Session } from './nativephp/session.ts';

type RouterDeps = {
  session: Pick<Session, 'state' | 'active' | 'needsRebuild' | 'touch' | 'start' | 'stop' | 'rebuild' | 'recover' | 'logs'>;
  findApps: (directory: string) => AppInfo[];
  prerequisites: (app: AppInfo | null, options?: { isFresh: boolean }) => Promise<Prerequisite[]>;
  downloadLibrary: () => Promise<void>;
};

const NOT_FOUND: Reply = { status: 404, data: {} };
const DONE: Reply = { status: 200, data: {} };
const RECOVERIES: readonly Recovery[] = ['start', 'rebuild', 'relaunch', 'reload'];

const readObject = (body: string): Record<string, unknown> => {
  const value: unknown = JSON.parse(body || '{}');
  return value && typeof value === 'object' ? value as Record<string, unknown> : {};
};

/** Routes of the docked bar, past authentication. */
export const createRouter = ({ session, findApps, prerequisites, downloadLibrary }: RouterDeps) => {
  let downloading = false;

  /** Only an app found from the open folder can be named: a path from the page is never used as such. */
  const pick = (directory: unknown, path: unknown): AppInfo | null => {
    const apps = typeof directory === 'string' ? findApps(directory) : [];
    return apps.find((app) => app.path === path) ?? (path ? null : apps[0] ?? null);
  };

  const readState = async (url: URL): Promise<Reply> => {
    const directory = url.searchParams.get('directory');
    const candidates = directory ? findApps(directory) : [];
    const app = candidates.find(({ path }) => path === url.searchParams.get('app')) ?? candidates[0] ?? null;
    const snapshot: Snapshot = {
      state: session.state(),
      active: session.active(),
      candidates,
      prerequisites: await prerequisites(app ?? session.active()),
      needsRebuild: session.needsRebuild(),
      downloading,
    };
    return { status: 200, data: snapshot };
  };

  const start = async (body: string): Promise<Reply> => {
    const { directory, app: path, createProject } = readObject(body);
    const app = pick(directory, path);
    if (!app) return { status: 404, data: { code: 'noApp' } };
    // Someone who has just run the missing command is not refused on an old answer.
    if ((await prerequisites(app, { isFresh: true })).some(({ ok }) => !ok)) return { status: 409, data: { code: 'prerequisites' } };
    // `native:install` writes tracked files: the bar says so and asks first.
    if (!app.hasAndroidProject && createProject !== true) return { status: 409, data: { code: 'needsProject' } };
    session.start(app);
    return DONE;
  };

  const download = async (): Promise<Reply> => {
    if (downloading) return DONE;
    downloading = true;
    try { await downloadLibrary(); return DONE; } finally { downloading = false; }
  };

  const recover = (body: string): Reply => {
    const recovery = RECOVERIES.find((known) => known === readObject(body).recovery);
    if (!recovery) return { status: 400, data: {} };
    session.recover(recovery);
    return DONE;
  };

  const handlers = new Map<string, (url: URL, body: string) => Reply | Promise<Reply>>([
    ['GET /state', readState],
    ['GET /logs', async () => ({ status: 200, data: await session.logs() })],
    ['POST /start', (_url, body) => start(body)],
    ['POST /rebuild', () => { session.rebuild(); return DONE; }],
    ['POST /stop', async () => { await session.stop(); return DONE; }],
    ['POST /recover', (_url, body) => recover(body)],
    ['POST /download-library', download],
  ]);

  return async (method: string, url: URL, body: string): Promise<Reply> => {
    const handler = handlers.get(`${method} ${url.pathname}`);
    if (!handler) return NOT_FOUND;
    // Pressing a button is using the app; reading the state is not.
    if (method === 'POST') session.touch();
    return handler(url, body);
  };
};
