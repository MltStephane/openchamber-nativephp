import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { publishAddress } from '../service/agent-address.ts';
import { readBody, sendJson, serve } from '../service/http.ts';
import { agentFile } from '../shared/agent-file.ts';
import { folder } from './folder.ts';

type Tool = { name: string; options: { codemode: boolean }; input: { required?: string[] }; execute: (input: object) => Promise<{ content: string | { type: string; text?: string; uri?: string; mime?: string; name?: string }[] }> };

/** The built plugin, as OpenCode loads it, against a fake service. */
describe('built plugin', () => {
  const home = process.env.HOME;
  const tools = new Map<string, Tool>();
  const requests: { path: string; body: unknown }[] = [];
  let answer: object = {};
  let server: { port: number; close: () => void };

  before(async () => {
    process.env.HOME = folder();
    const { default: plugin } = await import('../plugin/index.js') as { default: { setup: (context: object) => Promise<void> } };
    await plugin.setup({ tool: { transform: async (edit: (list: { add: (tool: Tool) => void }) => void) => edit({ add: (tool) => { tools.set(tool.name, tool); } }) } });
    server = await serve(0, 'agent-token', async (req, res, url) => {
      requests.push({ path: url.pathname, body: JSON.parse(await readBody(req)) });
      sendJson(res, { status: 200, data: answer });
    });
  });
  after(() => { server.close(); process.env.HOME = home; });

  test('adds four direct tools', () => {
    assert.deepEqual([...tools.keys()], ['nativephp_screen', 'nativephp_tap', 'nativephp_type', 'nativephp_logs']);
    assert.ok([...tools.values()].every(({ options }) => options.codemode === false));
    assert.deepEqual(tools.get('nativephp_tap')!.input.required, ['x', 'y']);
  });
  test('without the service, says what to ask the user', async () => {
    assert.match(String((await tools.get('nativephp_screen')!.execute({})).content), /open the NativePHP panel.*click Start/);
  });
  test('gives the picture beside the text, and passes a refusal on', async () => {
    publishAddress(agentFile(), { port: server.port, token: 'agent-token' });
    answer = { text: 'App: Boutique.', image: 'AAAA' };
    assert.deepEqual((await tools.get('nativephp_tap')!.execute({ x: 1, y: 2 })).content, [
      { type: 'text', text: 'App: Boutique.' }, { type: 'file', uri: 'data:image/png;base64,AAAA', mime: 'image/png', name: 'screen.png' },
    ]);
    assert.deepEqual(requests, [{ path: '/tap', body: { x: 1, y: 2 } }]);
    answer = { error: 'The user is using the phone.' };
    assert.equal((await tools.get('nativephp_type')!.execute({ text: 'a' })).content, 'The user is using the phone.');
  });
});
