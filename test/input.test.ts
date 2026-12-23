import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { SurfaceInputEvent } from '@openchamber/sdk';

import { createInput } from '../service/device/input.ts';

const none = { alt: false, ctrl: false, meta: false, shift: false };
const pointer = (action: 'down' | 'up' | 'move', x: number, y: number): SurfaceInputEvent => ({ type: 'pointer', action, x, y, button: 0, buttons: 1, modifiers: none });
const wheel = (deltaY: number): SurfaceInputEvent => ({ type: 'wheel', x: 270, y: 600, deltaX: 0, deltaY, modifiers: none });
const key = (name: string, modifiers = none): SurfaceInputEvent => ({ type: 'key', action: 'down', key: name, code: '', modifiers });

const device = () => {
  const calls: string[] = [];
  const input = createInput({
    screen: { width: 540, height: 1200 },
    sleep: async () => undefined,
    client: {
      touch: async (x, y, pressed) => { calls.push(`${pressed ? 'touch' : 'lift'} ${x},${y}`); return Buffer.alloc(0); },
      pressKey: async (name) => { calls.push(`key ${name}`); return Buffer.alloc(0); },
      setClipboard: async (text) => { calls.push(`clipboard ${text}`); return Buffer.alloc(0); },
      readClipboard: async () => 'copied',
    },
    adb: { pressKeys: async (...steps) => { calls.push(`adb ${steps.map((codes) => codes.join('+')).join(' ')}`); return { code: 0, stdout: Buffer.alloc(0), stderr: '' }; } },
  });
  return { input, calls };
};

describe('pointer', () => {
  test('moves count only with the finger down, and stay on the screen', async () => {
    const { input, calls } = device();
    await input.apply([pointer('move', 5, 5), pointer('down', 10, 10), pointer('move', 900, -40), pointer('up', 900, -40), pointer('move', 1, 1)]);
    assert.deepEqual(calls, ['touch 10,10', 'touch 539,0', 'lift 539,0']);
  });
  test('batches sent together keep their order', async () => {
    const { input, calls } = device();
    await Promise.all([input.apply([pointer('down', 1, 1)]), input.apply([pointer('move', 2, 2)]), input.apply([pointer('up', 3, 3)])]);
    assert.deepEqual(calls, ['touch 1,1', 'touch 2,2', 'lift 3,3']);
  });
  test('a change of control lifts the finger, once', async () => {
    const { input, calls } = device();
    await input.apply([pointer('down', 1, 1)]);
    await input.release();
    await input.release();
    assert.deepEqual(calls, ['touch 1,1', 'lift 1,1']);
  });
});

describe('wheel', () => {
  test('scrolling down drags the finger up, then lifts it', async () => {
    const { input, calls } = device();
    await input.apply([wheel(100)]);
    await input.release();
    assert.equal(calls[0], 'touch 270,600');
    assert.equal(calls.at(-1), 'lift 270,500');
  });
  test('a tiny move never becomes a tap', async () => {
    const { input, calls } = device();
    await input.apply([wheel(5)]);
    await input.release();
    assert.deepEqual(calls, []);
  });
  test('a long scroll starts over instead of leaving the screen', async () => {
    const { input, calls } = device();
    await input.apply([wheel(2000), wheel(100)]);
    await input.release();
    assert.ok(calls.includes('lift 270,90'));
    assert.equal(calls.filter((call) => call === 'touch 270,600').length, 2);
  });
});

describe('keyboard', () => {
  test('letters and named keys go to the emulator, Escape goes back, modifiers alone do nothing', async () => {
    const { input, calls } = device();
    await input.apply([key('a'), key('Shift'), key('Dead'), key('Escape'), key('Enter')]);
    assert.deepEqual(calls, ['key a', 'key GoBack', 'key Enter']);
  });
  test('accents use the dead keys of Android, so that fast typing never mixes two clipboards', async () => {
    const { input, calls } = device();
    await input.apply([key('é'), key('À'), key('ç')]);
    assert.deepEqual(calls, ['adb 57+33 33', 'adb 57+68 59+29', 'adb 57+31']);
  });
  test('arrows never come from the gamepad-like keyboard, which would leave the field', async () => {
    const { input, calls } = device();
    await input.apply([key('ArrowLeft')]);
    assert.deepEqual(calls, ['adb 21']);
  });
  test('pasted text and other letters go through the clipboard', async () => {
    const { input, calls } = device();
    await input.apply([key('œ'), { type: 'text', text: 'été@ça.fr' }, { type: 'text', text: 'ok' }, { type: 'text', text: 'o' }]);
    assert.deepEqual(calls, ['clipboard œ', 'key Paste', 'clipboard été@ça.fr', 'key Paste', 'clipboard ok', 'key Paste', 'key o']);
  });
  test('shortcuts', async () => {
    const { input, calls } = device();
    await input.apply([key('a', { ...none, ctrl: true }), key('C', { ...none, meta: true }), key('q', { ...none, ctrl: true })]);
    assert.deepEqual(calls, ['adb 113+29', 'key Copy']);
  });
});
