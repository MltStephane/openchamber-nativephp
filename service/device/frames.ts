import type { RawImage } from './png.ts';

export type EncodedFrame = { seq: number; width: number; height: number; png: Buffer };
type Timers = { now: () => number; sleep: (ms: number) => Promise<void> };

const MIN_INTERVAL_MS = 1000 / 30;

/**
 * The current picture and who waits for the next one. A picture is encoded only when someone reads it,
 * once whatever the number of readers, and at most 30 times a second.
 */
export const createFrameHub = ({ still, encode, now, sleep }: { still: RawImage; encode: (image: RawImage) => Promise<Buffer> } & Timers) => {
  let image = still;
  let seq = 1;
  let changedAt = now();
  let lastEncodeAt = -Infinity;
  let encoding: Promise<EncodedFrame> | null = null;
  let encodedSeq = 0;
  const waiters = new Set<() => void>();

  const announce = () => {
    seq += 1;
    for (const wake of [...waiters]) wake();
  };

  const nextChange = (waitMs: number) => new Promise<void>((resolve) => {
    const done = () => { clearTimeout(timer); waiters.delete(done); resolve(); };
    const timer = setTimeout(done, waitMs);
    waiters.add(done);
  });

  const current = (): Promise<EncodedFrame> => {
    if (encoding && encodedSeq === seq) return encoding;
    const { width, height } = image;
    const frameSeq = seq;
    lastEncodeAt = now();
    encodedSeq = frameSeq;
    encoding = encode(image).then((png) => ({ seq: frameSeq, width, height, png }));
    return encoding;
  };

  return {
    show: (next: RawImage) => { image = next; changedAt = now(); announce(); },
    /** Back to the still picture. */
    clear: () => { image = still; changedAt = now(); announce(); },
    /** Same picture, sent again: its headers changed. */
    refresh: announce,
    isLive: () => image !== still,
    current,
    /** The first picture newer than `after`, or null when none came within `waitMs`. */
    next: async (after: number, waitMs: number): Promise<EncodedFrame | null> => {
      // A number from before a restart of the service is ahead of ours: the reader has none of our pictures.
      const known = after > seq ? 0 : after;
      if (seq <= known) await nextChange(waitMs);
      if (seq <= known) return null;
      const early = lastEncodeAt + MIN_INTERVAL_MS - now();
      if (early > 0 && encodedSeq !== seq) await sleep(early);
      return current();
    },
    /** Resolves once the screen has not changed for `quietMs`, or after `maxMs`. */
    settled: async (quietMs: number, maxMs: number): Promise<void> => {
      const startedAt = now();
      for (;;) {
        const quietFor = now() - Math.max(changedAt, startedAt);
        if (quietFor >= quietMs || now() - startedAt >= maxMs) return;
        await sleep(Math.min(quietMs - quietFor, maxMs));
      }
    },
    readers: () => waiters.size,
  };
};

export type FrameHub = ReturnType<typeof createFrameHub>;
