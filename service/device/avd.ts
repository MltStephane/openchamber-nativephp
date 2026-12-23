import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { SystemImage } from './toolchain.ts';

export const AVD_NAME = 'openchamber';
/** Software rendering reaches 22 pictures a second at this size, 1 to 6 at 1080 x 2400. */
export const SCREEN = { width: 540, height: 1200, density: 210 } as const;

const config = (image: SystemImage): Record<string, string | number> => ({
  'avd.ini.encoding': 'UTF-8',
  'PlayStore.enabled': 'no',
  'abi.type': 'x86_64',
  'hw.cpu.arch': 'x86_64',
  'hw.cpu.ncore': 4,
  'hw.ramSize': 3072,
  'vm.heapSize': '228M',
  'disk.dataPartition.size': '6G',
  'hw.lcd.width': SCREEN.width,
  'hw.lcd.height': SCREEN.height,
  'hw.lcd.density': SCREEN.density,
  'hw.initialOrientation': 'portrait',
  'hw.screen': 'multi-touch',
  // Without it the emulator drops the key presses sent over gRPC.
  'hw.keyboard': 'yes',
  'hw.keyboard.charmap': 'qwerty2',
  'hw.mainKeys': 'no',
  'hw.gpu.enabled': 'yes',
  'hw.gpu.mode': 'swiftshader_indirect',
  'hw.camera.back': 'emulated',
  'hw.camera.front': 'none',
  'hw.audioInput': 'no',
  'hw.audioOutput': 'no',
  'hw.sdCard': 'no',
  'fastboot.forceColdBoot': 'yes',
  'fastboot.forceFastBoot': 'no',
  'image.sysdir.1': `system-images/${image.platform}/${image.tag}/x86_64/`,
  'tag.id': image.tag,
  target: image.platform,
});

const toIni = (entries: Record<string, string | number>) => `${Object.entries(entries).map(([key, value]) => `${key}=${value}`).join('\n')}\n`;

/** Writes the virtual device by hand, so `avdmanager` is not needed. Its data partition survives. */
export const writeAvd = (avdHome: string, image: SystemImage): void => {
  const folder = join(avdHome, `${AVD_NAME}.avd`);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(avdHome, `${AVD_NAME}.ini`), toIni({ 'avd.ini.encoding': 'UTF-8', path: folder, target: image.platform }));
  writeFileSync(join(folder, 'config.ini'), toIni(config(image)));
};
