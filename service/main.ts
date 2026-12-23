import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync } from 'node:fs';

import { agentFile } from '../shared/agent-file.ts';
import type { AppInfo, Prerequisite } from '../shared/state.ts';
import { publishAddress, withdrawAddress } from './agent-address.ts';
import { createAgentApi } from './agent-api.ts';
import { SCREEN } from './device/avd.ts';
import { createEmulator } from './device/emulator.ts';
import { childEnv, exec, sleep } from './device/exec.ts';
import { createFrameHub } from './device/frames.ts';
import { encodePng } from './device/png.ts';
import { endProcesses, ownedBy, ownedProcesses } from './device/processes.ts';
import { phoneOutline } from './device/still.ts';
import { downloadXcbLibrary, findToolchain } from './device/toolchain.ts';
import { readBody, sendJson, serve } from './http.ts';
import { findApps } from './nativephp/apps.ts';
import { createBuilder, runLong } from './nativephp/build.ts';
import { createPhpVersions, createPrerequisites } from './nativephp/prerequisites.ts';
import { createSession } from './nativephp/session.ts';
import { createRouter } from './routes.ts';
import { createSurface } from './surface.ts';

const IDLE_MS = 30 * 60_000;
const PREREQUISITES_TTL_MS = 2000;
const SWEEP_GRACE_MS = 500;

const { OPENCHAMBER_SERVICE_PORT: port, OPENCHAMBER_SERVICE_TOKEN: token, OPENCHAMBER_SERVICE_DATA_DIR: dataDir } = process.env;
if (!port || !token || !dataDir) {
  console.error('OPENCHAMBER_SERVICE_PORT, OPENCHAMBER_SERVICE_TOKEN and OPENCHAMBER_SERVICE_DATA_DIR are required');
  process.exit(1);
}
mkdirSync(dataDir, { recursive: true });
chmodSync(dataDir, 0o700);

const env = childEnv(process.env, ownedBy(dataDir));
const frames = createFrameHub({ still: phoneOutline(SCREEN.width, SCREEN.height), encode: encodePng, now: () => performance.now(), sleep });
const emulator = createEmulator({ dataDir, env, exec, frames, onLost: (lines) => session.emulatorLost(lines) });
const sweep = () => endProcesses(ownedProcesses(dataDir), SWEEP_GRACE_MS);
const session = createSession({
  env, exec, emulator, sweep,
  builder: createBuilder({ dataDir, env, exec, run: runLong, sweep: () => endProcesses(ownedProcesses(dataDir, 'builds'), SWEEP_GRACE_MS) }),
  toolchain: () => findToolchain(env, dataDir),
  // Shortened by the end-to-end check only.
  idleMs: Number(process.env.NATIVEPHP_PANEL_IDLE_MS) || IDLE_MS,
});
const input = () => session.device()?.input ?? null;
const surface = createSurface({ frames, input, title: () => session.active()?.name ?? 'NativePHP', onUserInput: session.touch });

const checkPrerequisites = createPrerequisites({ env, phpVersion: createPhpVersions(exec, env) });
/** The bar asks every second or two: the disk is read less often. */
let known: { app: string | null; at: number; list: Promise<Prerequisite[]> } | null = null;
const prerequisites = (app: AppInfo | null, { isFresh } = { isFresh: false }) => {
  const path = app?.path ?? null;
  if (isFresh || !known || known.app !== path || Date.now() - known.at > PREREQUISITES_TTL_MS) known = { app: path, at: Date.now(), list: checkPrerequisites(findToolchain(env, dataDir), app) };
  return known.list;
};

const route = createRouter({
  session, findApps, prerequisites,
  downloadLibrary: async () => { await downloadXcbLibrary(exec, env, dataDir); known = null; },
});
const agentRoute = createAgentApi({ session, surface, frames, input, screen: SCREEN });

await emulator.stopOrphan();
await sweep();

const panelServer = await serve(Number(port), token, async (req, res, url) => {
  if (url.pathname === '/health') { sendJson(res, { status: 200, data: {} }); return; }
  if (url.pathname.startsWith('/surface/') && await surface.handle(req, res, url, () => readBody(req))) return;
  sendJson(res, await route(req.method ?? 'GET', url, await readBody(req)));
});

const agentToken = randomBytes(32).toString('hex');
const agentServer = await serve(0, agentToken, async (req, res, url) => {
  sendJson(res, await agentRoute(req.method ?? 'GET', url, await readBody(req)));
});
const address = { port: agentServer.port, token: agentToken };
publishAddress(agentFile(), address);

let quitting = false;
const quit = () => {
  if (quitting) return;
  quitting = true;
  withdrawAddress(agentFile(), address);
  panelServer.close();
  agentServer.close();
  void session.dispose().finally(() => process.exit(0));
};
process.on('SIGTERM', quit);
process.on('SIGINT', quit);
