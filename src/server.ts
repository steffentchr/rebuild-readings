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

// Railway's edge proxy passes the visitor's address as X-Real-IP and the public host as
// X-Forwarded-Host. Without them the server is being reached directly, as in local runs.
function visitorIp(req: http.IncomingMessage) {
  return String(req.headers['x-real-ip'] ?? '') || req.socket.remoteAddress || '';
}

function originAllowed(req: http.IncomingMessage, allowed: string[]) {
  const origin = req.headers.origin?.replace(/\/+$/, '');
  if (!origin) return false;
  if (allowed.length) return allowed.includes(origin);
  try {
    return new URL(origin).host === (req.headers['x-forwarded-host'] ?? req.headers.host);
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
  const slots = {
    take: () => (sessions < config.maxSessions ? (sessions++, true) : false),
    release: () => void sessions--,
  };
  let minute = { startedAt: Date.now(), counts: new Map<string, number>() };

  const countReading = (ip: string) => {
    if (Date.now() - minute.startedAt >= 60_000) minute = { startedAt: Date.now(), counts: new Map() };
    const count = (minute.counts.get(ip) ?? 0) + 1;
    minute.counts.set(ip, count);
    return count;
  };

  const reading = async (req: http.IncomingMessage, res: http.ServerResponse) => {
    if (countReading(visitorIp(req)) > config.readingsPerMinute) {
      log('reading', { status: 429 });
      return json(res, 429, { error: 'rate_limited', message: 'Too many readings. Try again in a minute.' });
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
    if (!originAllowed(req, config.allowedOrigins)) {
      log('session_refused', { reason: 'origin' });
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => runSession(ws, config, infercom, log, slots));
  });
  server.on('close', () => wss.close());
  return server;
}
