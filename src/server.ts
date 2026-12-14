import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { WebSocketServer } from 'ws';
import type { Config } from './config.ts';
import type { Platform } from './directory.ts';
import type { InfercomClient } from './infercom.ts';
import { createReadingService, ReadingError } from './reading.ts';
import { runSession } from './session.ts';

const PUBLIC = join(import.meta.dirname, '..', 'public');
const MIN_INTRODUCTION = 20;
const MAX_INTRODUCTION = 4000;
const MAX_BODY_BYTES = 16 * 1024;
const LANG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};

function json(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
}

// Null when the body is too large; undefined when the visitor went away mid-upload.
async function readBody(req: http.IncomingMessage): Promise<string | null | undefined> {
  let size = 0;
  const chunks: Buffer[] = [];
  try {
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) return null;
      chunks.push(chunk);
    }
  } catch {
    return undefined;
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function createServer({ config, infercom, directory }: { config: Config; infercom: InfercomClient; directory: Platform[] }) {
  const makeReading = createReadingService(infercom, directory);

  const reading = async (req: http.IncomingMessage, res: http.ServerResponse) => {
    const raw = await readBody(req);
    if (raw === undefined) return void res.destroy();
    if (raw === null) return json(res, 413, { error: 'too_long' });
    let body: { introduction?: unknown; lang?: unknown };
    try {
      body = JSON.parse(raw);
    } catch {
      return json(res, 400, { error: 'bad_request' });
    }
    const introduction = typeof body?.introduction === 'string' ? body.introduction.trim() : '';
    if (introduction.length < MIN_INTRODUCTION) return json(res, 400, { error: 'too_short' });
    if (introduction.length > MAX_INTRODUCTION) return json(res, 400, { error: 'too_long' });
    const lang = typeof body.lang === 'string' && LANG.test(body.lang) ? body.lang : 'unknown';
    try {
      json(res, 200, await makeReading(introduction, lang));
    } catch (err) {
      const code = err instanceof ReadingError ? err.code : 'failed';
      json(res, code === 'busy' ? 503 : 502, { error: code });
    }
  };

  const server = http.createServer(async (req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (path === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
      return;
    }
    if (path === '/reading' && req.method === 'POST') {
      await reading(req, res);
      return;
    }
    const file = normalize(join(PUBLIC, path === '/' ? 'index.html' : path));
    if (req.method !== 'GET' || !file.startsWith(PUBLIC) || !TYPES[extname(file)]) {
      res.writeHead(404).end();
      return;
    }
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });

  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    if (new URL(req.url ?? '/', 'http://localhost').pathname !== '/listen') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => runSession(ws, config, infercom));
  });
  server.on('close', () => wss.close());
  return server;
}
