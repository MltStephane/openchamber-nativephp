import type { SurfaceInputEvent, SurfaceKeyEvent, SurfacePointerEvent, SurfaceWheelEvent } from '@openchamber/sdk';

import type { Adb } from './adb.ts';
import type { EmulatorClient } from './emulator-client.ts';

type Point = { x: number; y: number };
export type InputTarget = {
  client: Pick<EmulatorClient, 'touch' | 'pressKey' | 'setClipboard' | 'readClipboard'>;
  adb: Pick<Adb, 'pressKeys'>;
};
type InputDeps = InputTarget & { screen: { width: number; height: number }; sleep: (ms: number) => Promise<void> };

/** Keys the emulator takes by their W3C name; Escape is Android's back. */
const NAMED_KEYS = new Map([
  ...['Enter', 'Backspace', 'Tab', 'Delete', 'Home', 'End', 'PageUp', 'PageDown', 'GoBack', 'GoHome', 'AppSwitch']
    .map((key) => [key, key] as const),
  ['Escape', 'GoBack'],
]);

/** Android key codes, for what the emulator's own keyboard does badly. */
const ALT = 57;
const SHIFT = 59;
const CTRL = 113;
const LETTER_A = 29;
const letterCode = (letter: string) => LETTER_A + letter.toLowerCase().charCodeAt(0) - 'a'.charCodeAt(0);

/** The emulator's arrows count as a gamepad's: they would leave the text field instead of moving in it. */
const ARROWS = new Map([['ArrowUp', 19], ['ArrowDown', 20], ['ArrowLeft', 21], ['ArrowRight', 22]]);

/** Android's dead keys, pressed with Alt before the letter: acute, grave, circumflex, diaeresis, tilde. */
const DEAD_KEYS = new Map([['\u0301', letterCode('e')], ['\u0300', 68], ['\u0302', letterCode('i')], ['\u0308', letterCode('u')], ['\u0303', letterCode('n')]]);
const CEDILLA = '\u0327';

/** Shortcuts with a key of their own, and the others. */
const EDIT_KEYS = new Map([['c', 'Copy'], ['x', 'Cut']]);
const SHORTCUTS = new Set(['a', 'z']);

const PRINTABLE_ASCII = /^[\x20-\x7e]$/;
/** Lets Android publish the clipboard before the paste reads it. */
const CLIPBOARD_DELAY_MS = 300;
/** Lets the app read the clipboard before the next paste replaces it. */
const PASTE_SETTLE_MS = 500;

const DRAG_STEP_MS = 12;
const DRAG_STEP_PX = 40;
/** A shorter wheel move would be read as a tap, so it waits for the next one. */
const WHEEL_SLOP_PX = 24;
const WHEEL_REST_MS = 120;
/** Away from the edges, where Android reads a back or home gesture. */
const WHEEL_MARGIN_PX = 90;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Turns surface events and agent actions into touches and keys, strictly one after the other. */
export const createInput = ({ client, adb, screen, sleep }: InputDeps) => {
  let queue: Promise<unknown> = Promise.resolve();
  let finger: Point | null = null;
  let wheel: { origin: Point; pending: Point; timer: ReturnType<typeof setTimeout> | null } | null = null;

  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const done = queue.then(task);
    queue = done.catch(() => undefined);
    return done;
  };

  const onScreen = ({ x, y }: Point, margin = 0): Point => ({
    x: clamp(Math.round(x), margin, screen.width - 1 - margin),
    y: clamp(Math.round(y), margin, screen.height - 1 - margin),
  });
  const press = async (point: Point) => { finger = onScreen(point); await client.touch(finger.x, finger.y, true); };
  const lift = async () => {
    if (!finger) return;
    const { x, y } = finger;
    finger = null;
    await client.touch(x, y, false);
  };
  const glide = async (to: Point) => {
    if (!finger) return;
    const from = finger;
    const target = onScreen(to);
    const steps = Math.max(1, Math.ceil(Math.hypot(target.x - from.x, target.y - from.y) / DRAG_STEP_PX));
    for (let step = 1; step <= steps; step++) {
      await press({ x: from.x + ((target.x - from.x) * step) / steps, y: from.y + ((target.y - from.y) * step) / steps });
      if (step < steps) await sleep(DRAG_STEP_MS);
    }
  };

  const endWheel = async () => {
    if (!wheel) return;
    if (wheel.timer) clearTimeout(wheel.timer);
    wheel = null;
    await lift();
  };

  const scroll = async (event: SurfaceWheelEvent) => {
    if (finger && !wheel) return;
    const origin = onScreen(event, WHEEL_MARGIN_PX);
    wheel ??= { origin, pending: { x: 0, y: 0 }, timer: null };
    if (wheel.timer) clearTimeout(wheel.timer);
    wheel.timer = setTimeout(() => { void enqueue(endWheel); }, WHEEL_REST_MS);
    wheel.pending = { x: wheel.pending.x - event.deltaX, y: wheel.pending.y - event.deltaY };
    if (Math.hypot(wheel.pending.x, wheel.pending.y) < WHEEL_SLOP_PX) return;
    if (!finger) await press(wheel.origin);
    const from = finger ?? wheel.origin;
    const wanted = { x: from.x + wheel.pending.x, y: from.y + wheel.pending.y };
    const reached = onScreen(wanted, WHEEL_MARGIN_PX);
    await glide(reached);
    wheel.pending = { x: 0, y: 0 };
    // The finger met the edge of its area: it starts over from under the pointer on the next move.
    if (reached.x !== Math.round(wanted.x) || reached.y !== Math.round(wanted.y)) await lift();
  };

  const point = async (event: SurfacePointerEvent) => {
    await endWheel();
    if (event.action === 'down' && event.button === 0) await press(event);
    else if (event.action === 'move' && finger) await press(event);
    else if (event.action === 'up' && finger) { finger = onScreen(event); await lift(); }
  };

  const paste = async (text: string) => {
    await client.setClipboard(text);
    await sleep(CLIPBOARD_DELAY_MS);
    await client.pressKey('Paste');
    await sleep(PASTE_SETTLE_MS);
  };

  /** An accent has no key, but Android composes it. The clipboard would mix letters typed fast. */
  const composition = (character: string): number[][] | null => {
    const [letter = '', accent = '', ...others] = character.normalize('NFD');
    if (others.length || !/^[a-z]$/i.test(letter)) return null;
    const code = letterCode(letter);
    const shift = letter === letter.toLowerCase() ? [] : [SHIFT];
    if (accent === CEDILLA && code === letterCode('c')) return [[ALT, ...shift, code]];
    const deadKey = DEAD_KEYS.get(accent);
    return deadKey === undefined ? null : [[ALT, deadKey], [...shift, code]];
  };

  const typeCharacter = async (character: string) => {
    if (PRINTABLE_ASCII.test(character)) { await client.pressKey(character); return; }
    const steps = composition(character);
    if (steps) await adb.pressKeys(...steps);
    else await paste(character);
  };

  /** Text of several characters is pasted: an app that syncs its field at each key loses letters typed in a burst. */
  const write = (text: string) => ([...text].length > 1 ? paste(text) : typeCharacter(text));

  const pressKey = async (event: SurfaceKeyEvent) => {
    if (event.action !== 'down') return;
    const { ctrl, meta, alt } = event.modifiers;
    if ((ctrl || meta) && !alt) {
      const letter = event.key.toLowerCase();
      const editKey = EDIT_KEYS.get(letter);
      if (editKey) await client.pressKey(editKey);
      else if (SHORTCUTS.has(letter)) await adb.pressKeys([CTRL, letterCode(letter)]);
      return;
    }
    const named = NAMED_KEYS.get(event.key);
    const arrow = ARROWS.get(event.key);
    if (named) await client.pressKey(named);
    else if (arrow) await adb.pressKeys([arrow]);
    // Modifiers and dead keys have longer names and are left out.
    else if ([...event.key].length === 1) await typeCharacter(event.key);
  };

  const apply = async (event: SurfaceInputEvent) => {
    if (event.type === 'pointer') return point(event);
    if (event.type === 'wheel') return scroll(event);
    await endWheel();
    return event.type === 'text' ? write(event.text) : pressKey(event);
  };

  return {
    apply: (events: SurfaceInputEvent[]) => enqueue(async () => { for (const event of events) await apply(event); }),
    /** Lifts the finger: whoever was driving no longer is. */
    release: () => enqueue(async () => { await endWheel(); await lift(); }),
    tap: (at: Point) => enqueue(async () => { await endWheel(); await press(at); await sleep(60); await lift(); }),
    drag: (from: Point, to: Point) => enqueue(async () => {
      await endWheel();
      await press(from);
      await glide(to);
      // A still finger before lifting: the list stops where asked.
      await sleep(WHEEL_REST_MS);
      await lift();
    }),
    write: (text: string) => enqueue(() => write(text)),
    pressKey: (key: string) => enqueue(() => client.pressKey(NAMED_KEYS.get(key) ?? key)),
    readClipboard: () => enqueue(() => client.readClipboard()),
  };
};

export type DeviceInput = ReturnType<typeof createInput>;
