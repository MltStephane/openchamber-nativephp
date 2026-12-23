import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import type { SurfaceController } from '@openchamber/sdk';

import { publishAddress, withdrawAddress } from '../service/agent-address.ts';
import { createAgentApi, type AgentAnswer } from '../service/agent-api.ts';
import { createFrameHub } from '../service/device/frames.ts';
import type { DeviceInput } from '../service/device/input.ts';
import { readBody, sendJson, serve } from '../service/http.ts';
import { createRouter } from '../service/routes.ts';
import { createSurface } from '../service/surface.ts';
import type { AppInfo, Prerequisite, SessionState } from '../shared/state.ts';
import { folder } from './folder.ts';

const TOKEN = 'panel-token';
const app: AppInfo = { path: '/repo/apps/mobile', name: 'Boutique', branch: 'main', hasAndroidProject: true };
const picture = { width: 1, height: 1, data: Buffer.from([1, 2, 3]) };

const setup = ({ hasDevice = true, state = { phase: 'ready', updatedAt: 0 } as SessionState } = {}) => {
  const calls: string[] = [];
  const record = (name: string) => async (...args: unknown[]) => { calls.push(`${name} ${JSON.stringify(args)}`); };
  const device = { apply: record('apply'), release: record('release'), tap: record('tap'), drag: record('drag'), write: record('write'), pressKey: record('pressKey'), readClipboard: async () => 'copié' } as unknown as DeviceInput;
  const input = () => (hasDevice ? device : null);
  const frames = createFrameHub({ still: { ...picture, data: Buffer.alloc(3) }, encode: async () => Buffer.from('png'), now: () => performance.now(), sleep: async () => undefined });
  if (hasDevice) frames.show(picture);
  const session = {
    state: () => state, active: () => app, needsRebuild: () => false, touch: () => undefined,
    start: (chosen: AppInfo) => { calls.push(`start ${chosen.path}`); }, stop: async () => { calls.push('stop'); }, rebuild: () => { calls.push('rebuild'); },
    recover: (recovery: string) => { calls.push(`recover ${recovery}`); },
    logs: async () => ({ laravel: ['local.ERROR: x'], crashes: [], build: [] }),
  };
  const surface = createSurface({ frames, input, title: () => 'Été 家', onUserInput: () => { calls.push('user'); } });
  const agent = createAgentApi({ session, surface, frames: { ...frames, settled: async () => undefined }, input, screen: { width: 540, height: 1200 } });
  return { calls, session, surface, frames, ask: async (path: string, body: object = {}) => (await agent('POST', new URL(path, 'http://x'), JSON.stringify(body))).data as AgentAnswer & { text?: string; image?: string; error?: string } };
};

const servers: { close: () => void }[] = [];
after(() => { for (const server of servers) server.close(); });
const listen = async (surface: ReturnType<typeof setup>['surface']) => {
  const server = await serve(0, TOKEN, async (req, res, url) => {
    if (!await surface.handle(req, res, url, () => readBody(req))) sendJson(res, { status: 404, data: {} });
  });
  servers.push(server);
  return (path: string, options: { body?: string; token?: string } = {}) => fetch(`http://127.0.0.1:${server.port}${path}`, {
    method: options.body === undefined ? 'GET' : 'POST', body: options.body, headers: { authorization: `Bearer ${options.token ?? TOKEN}` },
  });
};
const control = (controller: SurfaceController) => JSON.stringify({ controller, viewer: 'v' });

describe('surface', () => {
  test('nothing answers without the token', async () => {
    const request = await listen(setup().surface);
    for (const path of ['/surface/frame', '/health', '/state']) assert.equal((await request(path, { token: 'wrong' })).status, 401);
  });
  test('pictures carry their number and size, and a readable title', async () => {
    const request = await listen(setup().surface);
    const answer = await request('/surface/frame?after=0&wait=0');
    assert.deepEqual([answer.status, answer.headers.get('content-type'), answer.headers.get('x-surface-seq'), answer.headers.get('x-surface-width'), answer.headers.get('x-surface-title')], [200, 'image/png', '2', '1', 'Été ?']);
    assert.equal((await request('/surface/frame?after=2&wait=10')).status, 204);
  });
  test('the still picture is served without a device, and cannot be used', async () => {
    const request = await listen(setup({ hasDevice: false }).surface);
    assert.equal((await request('/surface/frame?after=0&wait=0')).status, 200);
    assert.equal((await request('/surface/input', { body: JSON.stringify({ events: [{ type: 'text', text: 'a' }] }) })).status, 409);
  });
  test('input, malformed input, resize, clipboard, unknown path', async () => {
    const { surface, calls } = setup();
    const request = await listen(surface);
    assert.equal((await request('/surface/input', { body: JSON.stringify({ events: [{ type: 'text', text: 'a' }] }) })).status, 204);
    assert.equal(calls[0], 'user');
    assert.equal((await request('/surface/input', { body: '{"events":[{}]}' })).status, 400);
    assert.equal((await request('/surface/resize', { body: '{"width":100,"height":100}' })).status, 400);
    assert.deepEqual(await (await request('/surface/clipboard')).json(), { text: 'copié' });
    assert.equal((await request('/surface/other')).status, 404);
  });
  test('the finger is lifted when control changes, not when it is repeated', async () => {
    const { surface, calls } = setup();
    const request = await listen(surface);
    for (const controller of ['user', 'user', 'none'] as const) await request('/surface/control', { body: control(controller) });
    assert.equal(calls.filter((call) => call.startsWith('release')).length, 2);
  });
});

describe('agent', () => {
  test('sees the state and the screen, told the content is not to be trusted', async () => {
    const answer = await setup().ask('/screen');
    assert.match(answer.text!, /Boutique[\s\S]*Up to date[\s\S]*untrusted/);
    assert.equal(answer.image, Buffer.from('png').toString('base64'));
  });
  test('taps, drags and types, and shows as active meanwhile', async () => {
    const { ask, calls, surface } = setup();
    await ask('/tap', { x: 10, y: 20 });
    await ask('/tap', { x: 10, y: 900, toY: 100 });
    await ask('/type', { text: 'été', key: 'Enter' });
    assert.deepEqual(calls, ['tap [{"x":10,"y":20}]', 'drag [{"x":10,"y":900},{"x":10,"y":100}]', 'write ["été"]', 'pressKey ["Enter"]']);
    assert.equal((await (await listen(surface))('/surface/frame?after=0&wait=0')).headers.get('x-surface-agent-active'), '1');
  });
  test('is refused while the user is in control, but still sees', async () => {
    const { ask, calls, surface } = setup();
    await (await listen(surface))('/surface/control', { body: control('user') });
    calls.length = 0;
    for (const answer of [await ask('/tap', { x: 1, y: 1 }), await ask('/type', { text: 'a' })]) assert.match(answer.error!, /Hand back to agent/);
    assert.deepEqual(calls, []);
    assert.ok((await ask('/screen')).image);
  });
  test('gets a clear refusal for bad values', async () => {
    const { ask, calls } = setup();
    for (const [path, body] of [['/tap', { x: 540, y: 1 }], ['/tap', { x: '1', y: 1 }], ['/tap', { x: 1, y: 1, toX: -1 }], ['/type', {}], ['/type', { key: 'F1' }], ['/type', { text: 3 }]] as const) assert.ok((await ask(path, body)).error, JSON.stringify(body));
    assert.deepEqual(calls, []);
  });
  test('is told to have the app started when none runs', async () => {
    const { ask } = setup({ hasDevice: false, state: { phase: 'stopped', reason: null } });
    for (const path of ['/screen', '/logs']) assert.match((await ask(path)).error!, /click Start/);
    assert.match((await ask('/tap', { x: 1, y: 1 })).error!, /click Start/);
  });
  test('has no other route', async () => {
    const { session, surface, frames } = setup();
    const agent = createAgentApi({ session, surface, frames, input: () => null, screen: { width: 1, height: 1 } });
    for (const path of ['/start', '/stop', '/state', '/surface/frame']) assert.equal((await agent('POST', new URL(path, 'http://x'), '{}')).status, 404);
  });
});

describe('panel routes', () => {
  const route = (options: { apps?: AppInfo[]; needs?: Prerequisite[]; download?: () => Promise<void> } = {}) => {
    const { session, calls } = setup();
    const checks: boolean[] = [];
    const handle = createRouter({ session, findApps: () => options.apps ?? [app], prerequisites: async (_app, { isFresh } = { isFresh: false }) => { checks.push(isFresh); return options.needs ?? []; }, downloadLibrary: options.download ?? (async () => { calls.push('download'); }) });
    return { calls, checks, call: (method: string, path: string, body?: object) => handle(method, new URL(path, 'http://x'), body ? JSON.stringify(body) : '') };
  };
  test('/state gives everything the bar shows, and no token', async () => {
    const { data } = await route().call('GET', '/state?directory=/repo');
    assert.deepEqual(Object.keys(data as object).sort(), ['active', 'candidates', 'downloading', 'needsRebuild', 'prerequisites', 'state']);
  });
  test('/start takes only an app found from the open folder', async () => {
    const { call, calls, checks } = route();
    assert.equal((await call('POST', '/start', { directory: '/repo', app: '/etc' })).status, 404);
    assert.equal((await call('POST', '/start', { app: app.path })).status, 404);
    assert.equal((await call('POST', '/start', { directory: '/repo' })).status, 200);
    assert.deepEqual(calls, [`start ${app.path}`]);
    assert.deepEqual(checks, [true], 'what is missing is read again, not taken from the last refresh');
  });
  test('/start waits for what is missing, and for the consent to create the Android project', async () => {
    const need: Prerequisite = { id: 'env', ok: false, params: {}, fix: { kind: 'command', command: 'x' } };
    assert.deepEqual((await route({ needs: [need] }).call('POST', '/start', { directory: '/repo' })).data, { code: 'prerequisites' });
    const { call, calls } = route({ apps: [{ ...app, hasAndroidProject: false }] });
    assert.deepEqual((await call('POST', '/start', { directory: '/repo' })).data, { code: 'needsProject' });
    assert.deepEqual(calls, []);
    assert.equal((await call('POST', '/start', { directory: '/repo', createProject: true })).status, 200);
  });
  test('nothing is downloaded without its own request, and reading needs GET', async () => {
    const { call, calls } = route();
    await call('GET', '/state?directory=/repo');
    assert.equal((await call('GET', '/stop')).status, 404);
    assert.equal((await call('POST', '/recover', { recovery: 'format' })).status, 400);
    assert.deepEqual(calls, []);
    await call('POST', '/download-library');
    assert.deepEqual(calls, ['download']);
  });
});

test("the agent's address is private, and removed only by its owner", () => {
  const file = join(folder(), 'state/agent.json');
  publishAddress(file, { port: 1, token: 'old' });
  publishAddress(file, { port: 2, token: 'new' });
  assert.equal(statSync(file).mode & 0o777, 0o600);
  withdrawAddress(file, { port: 1, token: 'old' });
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { port: 2, token: 'new' });
  withdrawAddress(file, { port: 2, token: 'new' });
  assert.ok(!existsSync(file));
});
