import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { inflateSync } from 'node:zlib';

import { quote } from '../service/device/adb.ts';
import { writeAvd } from '../service/device/avd.ts';
import { childEnv } from '../service/device/exec.ts';
import { createFrameHub } from '../service/device/frames.ts';
import { encodePng } from '../service/device/png.ts';
import { bytesField, intField, readFields } from '../service/device/protobuf.ts';
import { downloadXcbLibrary, findProgram, findToolchain } from '../service/device/toolchain.ts';
import { folder } from './folder.ts';

const program = (path: string) => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, '', { mode: 0o755 }); };

describe('protobuf', () => {
  test('reads back what it writes, and leaves zeros out', () => {
    const fields = readFields(Buffer.concat([intField(1, 0), intField(2, 300), bytesField(3, 'été')]));
    assert.deepEqual([fields.get(1), fields.get(2), String(fields.get(3))], [undefined, 300, 'été']);
  });
  test('refuses a truncated message', () => {
    assert.throws(() => readFields(bytesField(1, 'abcdef').subarray(0, 4)), /Truncated/);
  });
});

describe('png', () => {
  test('is a valid RGB image with the same pixels', async () => {
    const data = Buffer.from([255, 0, 0, 0, 255, 0, 0, 0, 255, 9, 9, 9]);
    const png = await encodePng({ width: 2, height: 2, data });
    assert.equal(png.subarray(1, 4).toString(), 'PNG');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20), png[24], png[25]], [2, 2, 8, 2]);
    const length = png.readUInt32BE(33);
    assert.deepEqual(inflateSync(png.subarray(41, 41 + length)), Buffer.concat([Buffer.from([0]), data.subarray(0, 6), Buffer.from([0]), data.subarray(6)]));
  });
  test('refuses an incomplete picture', async () => {
    await assert.rejects(encodePng({ width: 2, height: 2, data: Buffer.alloc(3) }), /Incomplete/);
  });
});

describe('frames', () => {
  const hub = () => {
    let time = 0;
    let encoded = 0;
    const picture = (value: number) => ({ width: 1, height: 1, data: Buffer.from([value, 0, 0]) });
    const frames = createFrameHub({
      still: picture(0), now: () => time,
      sleep: async (ms) => { time += ms; },
      encode: async (image) => { encoded += 1; return Buffer.from([image.data[0]!]); },
    });
    return { frames, picture, encodedCount: () => encoded, time: () => time };
  };

  test('starts at 1 with the still picture, so a panel never waits for its first one', async () => {
    const { frames } = hub();
    assert.deepEqual(await frames.next(0, 0), { seq: 1, width: 1, height: 1, png: Buffer.from([0]) });
    assert.equal(await frames.next(1, 1), null);
  });
  test('wakes a waiting reader, and forgets it afterwards', async () => {
    const { frames, picture } = hub();
    const waiting = frames.next(1, 1000);
    frames.show(picture(7));
    assert.equal((await waiting)?.png[0], 7);
    await frames.next(2, 1);
    assert.equal(frames.readers(), 0);
  });
  test('encodes only what is read, once for all readers', async () => {
    const { frames, picture, encodedCount } = hub();
    for (let value = 1; value < 50; value++) frames.show(picture(value));
    assert.equal(encodedCount(), 0);
    await Promise.all([frames.next(0, 0), frames.next(0, 0)]);
    assert.equal(encodedCount(), 1);
  });
  test('gives at most 30 pictures a second', async () => {
    const { frames, picture, time } = hub();
    let seq = 0;
    for (let value = 0; value < 31; value++) { frames.show(picture(value)); seq = (await frames.next(seq, 0))!.seq; }
    assert.ok(time() >= 999, `${time()}`);
  });
  test('a number from before a restart gets the current picture', async () => {
    assert.equal((await hub().frames.next(900, 1))?.seq, 1);
  });
});

test('the virtual device has the measured screen and a keyboard', () => {
  const home = folder();
  writeAvd(home, { platform: 'android-35', tag: 'google_apis' });
  const config = readFileSync(join(home, 'openchamber.avd/config.ini'), 'utf8');
  for (const line of ['hw.lcd.width=540', 'hw.lcd.height=1200', 'hw.lcd.density=210', 'hw.keyboard=yes', 'hw.ramSize=3072', 'image.sysdir.1=system-images/android-35/google_apis/x86_64/']) {
    assert.ok(config.split('\n').includes(line), line);
  }
  assert.match(readFileSync(join(home, 'openchamber.ini'), 'utf8'), new RegExp(`^path=${home}/openchamber.avd$`, 'm'));
});

describe('toolchain', () => {
  test('says what is missing on an empty machine', () => {
    const { adb, emulator, image, jdk } = findToolchain({ HOME: folder() }, folder());
    assert.deepEqual([adb, emulator, image], [null, null, null]);
    assert.ok(jdk === null || jdk.startsWith('/usr/lib/jvm'));
  });
  test('finds the SDK, the Android 15 image and a real JDK', () => {
    const home = folder();
    const sdk = join(home, 'Android/Sdk');
    for (const path of ['platform-tools/adb', 'emulator/emulator', 'system-images/android-36/google_apis/x86_64/system.img', 'system-images/android-35/google_apis/x86_64/system.img', 'system-images/android-34/android-wear/x86_64/system.img']) program(join(sdk, path));
    program(join(home, '.local/share/jdk/21/bin/javac'));
    mkdirSync(join(home, '.local/share/jdk/17/bin'), { recursive: true });
    const found = findToolchain({ HOME: home }, folder());
    assert.equal(found.adb, join(sdk, 'platform-tools/adb'));
    assert.equal(found.image?.platform, 'android-35');
    assert.equal(found.jdk, join(home, '.local/share/jdk/21'));
  });
  test('programs come from the given PATH only', () => {
    const bin = folder();
    program(join(bin, 'php'));
    assert.equal(findProgram('php', `/nowhere:${bin}`), join(bin, 'php'));
    assert.equal(findProgram('php', undefined), null);
  });
  test('a failed library download says why', async () => {
    await assert.rejects(downloadXcbLibrary(async () => ({ code: 100, stdout: Buffer.alloc(0), stderr: 'E: no network\n' }), {}, folder()), /no network/);
  });
});

test('children never get the service token', () => {
  assert.deepEqual(childEnv({ OPENCHAMBER_SERVICE_TOKEN: 'secret', PATH: '/bin', NODE_OPTIONS: '-r x' }, { A: '1' }), { PATH: '/bin', A: '1' });
});

test('device shell quoting', () => {
  assert.deepEqual(['/a/b.txt', "it's $(id)", ''].map(quote), ['/a/b.txt', `'it'\\''s $(id)'`, `''`]);
});
