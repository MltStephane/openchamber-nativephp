import type { RawImage } from './png.ts';

const PAPER = 128;
const LINE = 168;

/** Distance from a point to the edge of a centred rounded rectangle, negative inside. */
const edgeDistance = (x: number, y: number, halfWidth: number, halfHeight: number, radius: number): number => {
  const dx = Math.abs(x) - halfWidth + radius;
  const dy = Math.abs(y) - halfHeight + radius;
  return Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - radius;
};

/** The picture shown while no device runs: a phone outline in neutral greys, readable on both themes. */
export const phoneOutline = (width: number, height: number): RawImage => {
  const data = Buffer.alloc(width * height * 3, PAPER);
  const paint = (x: number, y: number, inked: number) => data.fill(Math.round(PAPER + (LINE - PAPER) * Math.max(0, Math.min(1, inked))), (y * width + x) * 3, (y * width + x) * 3 + 3);
  const stroke = width / 90;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cx = x - width / 2;
      const cy = y - height / 2;
      const body = stroke / 2 - Math.abs(edgeDistance(cx, cy, width * 0.24, height * 0.22, width * 0.05)) + 0.5;
      const speaker = -edgeDistance(cx, cy + height * 0.2, width * 0.05, stroke / 2, stroke / 2) + 0.5;
      paint(x, y, Math.max(body, speaker));
    }
  }
  return { width, height, data };
};
