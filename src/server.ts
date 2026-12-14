import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { WebSocketServer } from 'ws';
import type { Config } from './config.ts';
import type { Platform } from './directory.ts';
import type { InfercomClient } from './infercom.ts';
import { stdoutLog, type Log } from './log.ts';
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

// Railway's proxy appends the address it saw to X-Forwarded-For, so the last entry is the one
// a visitor cannot forge. Without the header the server is reached directly.
function visitorIp(req: http.IncomingMessage) {
  const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return forwarded.at(-1) ?? req.socket.remoteAddress ?? '';
}

function originAllowed(req: http.IncomingMessage, allowed: string) {
  const origin = req.headers.origin;
  if (!origin) return false;
  if (allowed) return allowed.split(',').map((o) => o.trim()).includes(origin);
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

export function createServer({
  config,
  infercom,
  directory,
  log = stdoutLog,
}: {
  config: Config;
  infercom: InfercomClient;
  directory: Platform[];
  log?: Log;
}) {
  const makeReading = createReadingService(infercom, directory);
  let sessions = 0;
  let window = { startedAt: Date.now(), counts: new Map<string, number>() };

  const overLimit = (ip: string) => {
    if (Date.now() - window.startedAt >= 60_000) window = { startedAt: Date.now(), counts: new Map() };
    const count = (window.counts.get(ip) ?? 0) + 1;
    window.counts.set(ip, count);
    return count > config.readingsPerMinute;
  };

  const reading = async (req: http.IncomingMessage, res: http.ServerResponse) => {
    if (overLimit(visitorIp(req))) {
      log('reading', { status: 429 });
      return json(res, 429, { error: 'rate_limited' });
    }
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
    const started = performance.now();
    try {
      const result = await makeReading(introduction, lang);
      log('reading', { status: 200, ms: Math.round(performance.now() - started), platforms: result.platforms.length });
      json(res, 200, result);
    } catch (err) {
      const code = err instanceof ReadingError ? err.code : 'failed';
      const status = code === 'busy' ? 503 : 502;
      log('reading', { status, ms: Math.round(performance.now() - started), error: code });
      json(res, status, { error: code });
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
    if (!originAllowed(req, config.allowedOrigin)) {
      log('session_refused', { reason: 'origin' });
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      if (sessions >= config.maxSessions) {
        log('session_refused', { reason: 'busy', sessions });
        ws.send(JSON.stringify({ type: 'error', code: 'busy', message: 'Lots of people are talking right now.' }));
        ws.close();
        return;
      }
      sessions++;
      log('session_start', { sessions });
      ws.on('close', () => sessions--);
      runSession(ws, config, infercom, log);
    });
  });
  server.on('close', () => wss.close());
  return server;
}
