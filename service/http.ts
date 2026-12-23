import { timingSafeEqual } from 'node:crypto';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';

export type Reply = { status: number; data: unknown };

const MAX_BODY_BYTES = 1024 * 1024;

export const readBody = (req: IncomingMessage): Promise<string> => new Promise((resolve, reject) => {
  const chunks: Buffer[] = [];
  let size = 0;
  req.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) { reject(new Error('Request too large')); req.destroy(); } else chunks.push(chunk);
  });
  req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  req.on('error', reject);
});

const isAuthorized = (header: string | undefined, token: string) => {
  const given = Buffer.from(header ?? '');
  const expected = Buffer.from(`Bearer ${token}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
};

export const sendJson = (res: ServerResponse, { status, data }: Reply) => {
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
};

/** An HTTP server on 127.0.0.1 where every request, without exception, carries the token. Answers its port. */
export const serve = (port: number, token: string, handle: (req: IncomingMessage, res: ServerResponse, url: URL) => Promise<void>) =>
  new Promise<{ port: number; close: () => void }>((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (!isAuthorized(req.headers.authorization, token)) { res.writeHead(401).end(); return; }
      handle(req, res, new URL(req.url ?? '/', 'http://localhost')).catch((error: unknown) => {
        if (res.headersSent) res.destroy();
        else sendJson(res, { status: 500, data: { message: error instanceof Error ? error.message : String(error) } });
      });
    });
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      resolve({
        port: address && typeof address === 'object' ? address.port : port,
        close: () => { server.close(); server.closeAllConnections(); },
      });
    });
  });
