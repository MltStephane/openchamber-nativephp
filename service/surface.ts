import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  SURFACE_AGENT_ACTIVE_HEADER, SURFACE_CLIPBOARD_PATH, SURFACE_CONTROL_PATH, SURFACE_FRAME_PATH, SURFACE_FRAME_WAIT_MS,
  SURFACE_HEIGHT_HEADER, SURFACE_INPUT_PATH, SURFACE_RESIZE_PATH, SURFACE_SEQ_HEADER, SURFACE_TITLE_HEADER, SURFACE_TITLE_MAX,
  SURFACE_WIDTH_HEADER, readSurfaceControlNotice, readSurfaceInputBatch, type SurfaceController,
} from '@openchamber/sdk';

import type { DeviceInput } from './device/input.ts';
import type { FrameHub } from './device/frames.ts';

const AGENT_ACTIVE_MS = 3000;

type SurfaceDeps = {
  frames: FrameHub;
  input: () => DeviceInput | null;
  title: () => string;
  /** The user acted on the device. */
  onUserInput: () => void;
};

/** Headers carry Latin-1 only. */
const headerText = (text: string) => text.replace(/[^\x20-\x7e\xa0-\xff]/g, '?').slice(0, SURFACE_TITLE_MAX);

/** The shared surface: pictures out, input in, and who is in control. */
export const createSurface = ({ frames, input, title, onUserInput }: SurfaceDeps) => {
  let controller: SurfaceController = 'none';
  let agentActiveUntil = 0;

  const sendFrame = async (url: URL, res: ServerResponse) => {
    const after = Number(url.searchParams.get('after')) || 0;
    const wait = Math.min(Math.max(0, Number(url.searchParams.get('wait')) || 0), SURFACE_FRAME_WAIT_MS);
    const frame = await frames.next(after, wait);
    if (!frame) { res.writeHead(204).end(); return; }
    res.writeHead(200, {
      'Content-Type': 'image/png',
      'Content-Length': frame.png.length,
      [SURFACE_SEQ_HEADER]: String(frame.seq),
      [SURFACE_WIDTH_HEADER]: String(frame.width),
      [SURFACE_HEIGHT_HEADER]: String(frame.height),
      [SURFACE_TITLE_HEADER]: headerText(title()),
      ...(Date.now() < agentActiveUntil ? { [SURFACE_AGENT_ACTIVE_HEADER]: '1' } : {}),
    }).end(frame.png);
  };

  const applyInput = async (body: string): Promise<number> => {
    const batch = readSurfaceInputBatch(body);
    if (!batch) return 400;
    const device = input();
    // The still picture cannot be used: the viewer is told its input was not applied.
    if (!device) return 409;
    onUserInput();
    await device.apply(batch.events);
    return 204;
  };

  const setController = async (body: string): Promise<number> => {
    const notice = readSurfaceControlNotice(body);
    if (!notice) return 400;
    if (notice.controller !== controller) await input()?.release();
    controller = notice.controller;
    return 204;
  };

  return {
    controller: () => controller,
    markAgentActive: () => {
      agentActiveUntil = Date.now() + AGENT_ACTIVE_MS;
      frames.refresh();
    },
    /** Answers a `/surface/` request; false when the path is none of ours. */
    handle: async (req: IncomingMessage, res: ServerResponse, url: URL, readBody: () => Promise<string>): Promise<boolean> => {
      const route = `${req.method} ${url.pathname}`;
      if (route === `GET ${SURFACE_FRAME_PATH}`) await sendFrame(url, res);
      else if (route === `POST ${SURFACE_INPUT_PATH}`) res.writeHead(await applyInput(await readBody())).end();
      else if (route === `POST ${SURFACE_CONTROL_PATH}`) res.writeHead(await setController(await readBody())).end();
      // The screen keeps its size: it was chosen for the speed of the picture.
      else if (route === `POST ${SURFACE_RESIZE_PATH}`) res.writeHead(400).end();
      else if (route === `GET ${SURFACE_CLIPBOARD_PATH}`) {
        const text = await input()?.readClipboard() ?? '';
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ text }));
      } else return false;
      return true;
    },
  };
};

export type Surface = ReturnType<typeof createSurface>;
