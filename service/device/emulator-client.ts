import { Client, credentials, Metadata } from '@grpc/grpc-js';

import { bytesField, intField, readFields } from './protobuf.ts';

const SERVICE = '/android.emulation.control.EmulatorController';
const MAX_FRAME_BYTES = 32 * 1024 * 1024;

export const PIXELS = { png: 0, rgb: 2 } as const;

export type Frame = { width: number; height: number; seq: number; data: Buffer };
export type FrameRequest = { pixels: keyof typeof PIXELS; width: number; height: number };

const decodeFrame = (message: Buffer): Frame => {
  const image = readFields(message);
  const format = image.get(1);
  const size = Buffer.isBuffer(format) ? readFields(format) : new Map<number, number | Buffer>();
  const data = image.get(4);
  return {
    width: Number(size.get(3) ?? 0),
    height: Number(size.get(4) ?? 0),
    seq: Number(image.get(5) ?? 0),
    data: Buffer.isBuffer(data) ? data : Buffer.alloc(0),
  };
};

const identity = (message: Buffer): Buffer => message;

/** gRPC client of one running emulator, on localhost, authenticated by its token. */
export const createEmulatorClient = ({ port, token }: { port: number; token: string }) => {
  const client = new Client(`127.0.0.1:${port}`, credentials.createInsecure(), { 'grpc.max_receive_message_length': MAX_FRAME_BYTES });
  const auth = () => { const metadata = new Metadata(); metadata.set('authorization', `Bearer ${token}`); return metadata; };

  const call = (method: string, message: Buffer) => new Promise<Buffer>((resolve, reject) => {
    client.makeUnaryRequest(`${SERVICE}/${method}`, identity, identity, message, auth(), { deadline: Date.now() + 5000 },
      (error, answer) => { if (error) reject(error); else resolve(answer ?? Buffer.alloc(0)); });
  });

  return {
    /** A new frame each time the screen changes. Returns the function that ends the stream. */
    streamFrames: ({ pixels, width, height }: FrameRequest, onFrame: (frame: Frame) => void, onEnd: (error: Error | null) => void) => {
      const request = Buffer.concat([intField(1, PIXELS[pixels]), intField(3, width), intField(4, height)]);
      const stream = client.makeServerStreamRequest(`${SERVICE}/streamScreenshot`, identity, decodeFrame, request, auth());
      let ended = false;
      const end = (error: Error | null) => { if (!ended) { ended = true; onEnd(error); } };
      stream.on('data', onFrame);
      stream.on('error', end);
      stream.on('end', () => end(null));
      return () => { ended = true; stream.cancel(); };
    },
    /** `x` and `y` in device pixels; `pressed: false` lifts the finger. */
    touch: (x: number, y: number, pressed: boolean) =>
      call('sendTouch', bytesField(1, Buffer.concat([intField(1, Math.round(x)), intField(2, Math.round(y)), intField(4, pressed ? 1024 : 0)]))),
    /** A W3C `KeyboardEvent.key` value, pressed and released. */
    pressKey: (key: string) => call('sendKey', Buffer.concat([intField(2, 2), bytesField(4, key)])),
    setClipboard: (text: string) => call('setClipboard', bytesField(1, text)),
    readClipboard: async () => {
      const text = readFields(await call('getClipboard', Buffer.alloc(0))).get(1);
      return Buffer.isBuffer(text) ? text.toString('utf8') : '';
    },
    close: () => client.close(),
  };
};

export type EmulatorClient = ReturnType<typeof createEmulatorClient>;
