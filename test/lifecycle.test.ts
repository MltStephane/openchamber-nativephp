import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { createEmulator } from '../service/device/emulator.ts';
import type { Toolchain } from '../service/device/toolchain.ts';
import { sleep, type Exec } from '../service/device/exec.ts';
import type { FrameHub } from '../service/device/frames.ts';
import { createSession } from '../service/nativephp/session.ts';
import { folder as temporaryFolder } from './folder.ts';

const app = { path: '/nowhere', name: 'demo', branch: null, hasAndroidProject: true };
const frames = { show: () => undefined, clear: () => undefined } as unknown as FrameHub;

test('a boot given up on leaves no emulator behind: the next start boots a new one', async () => {
  const folder = temporaryFolder();
  mkdirSync(join(folder, 'sdk'), { recursive: true });
  const program = join(folder, 'sdk', 'emulator');
  // Publishes its gRPC address like the emulator does, then never finishes booting.
  writeFileSync(program, `#!/bin/sh\nmkdir -p "$XDG_RUNTIME_DIR/avd/running"\nprintf 'grpc.port=1\\ngrpc.token=x\\n' > "$XDG_RUNTIME_DIR/avd/running/pid_$$.ini"\nexec sleep 60\n`);
  chmodSync(program, 0o755);
  const exec: Exec = async () => ({ code: 0, stdout: Buffer.alloc(0), stderr: '' });
  const emulator = createEmulator({ dataDir: folder, env: { PATH: process.env.PATH }, exec, frames, onLost: () => undefined });
  const toolchain = { sdk: folder, adb: 'adb', emulator: program, image: { platform: 'android-35', tag: 'google_apis' }, libraries: '' } as Toolchain;

  const boot = new AbortController();
  const started = emulator.start(toolchain, boot.signal);
  started.catch(() => undefined);
  for (let waited = 0; waited < 5000 && !emulator.device(); waited += 50) await sleep(50);
  assert.ok(emulator.device(), 'the picture is available while the device boots');
  boot.abort();
  await assert.rejects(started);
  assert.equal(emulator.device(), null);
});

test('a start asked right after a stop waits for the end of that stop', async () => {
  const events: string[] = [];
  const session = createSession({
    env: { PATH: process.env.PATH },
    exec: async () => ({ code: 0, stdout: Buffer.alloc(0), stderr: '' }),
    emulator: {
      device: () => null,
      start: async () => { events.push('boot'); throw new Error('enough'); },
      stop: async () => { await sleep(50); events.push('stopped'); },
      stopOrphan: async () => undefined,
    },
    builder: {} as never,
    toolchain: () => ({}) as Toolchain,
    sweep: async () => { events.push('swept'); },
    idleMs: 60_000,
  });
  const stopping = session.stop();
  session.start(app);
  await stopping;
  await sleep(100);
  assert.deepEqual(events, ['stopped', 'swept', 'boot']);
  await session.dispose();
});
