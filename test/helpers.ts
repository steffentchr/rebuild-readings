import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import WebSocket from 'ws';
import { InfercomError, type InfercomClient, type Transcription } from '../src/infercom.ts';
import { createServer } from '../src/server.ts';
import { defaults, type Config } from '../src/config.ts';

const RATE = 16000;
const FRAME_GAP_MS = 5;

// Speech is a tone, and each pitch stands for one word, so the fake can say
// which stretch of speech a clip holds without knowing how it was cut.
export const WORDS = { alpha: 200, bravo: 400, charlie: 800 } as const;
export type Word = keyof typeof WORDS;

export type Call = { index: number; word: string; language?: string };

export class FakeInfercom implements InfercomClient {
  calls: Call[] = [];
  respond: (call: Call) => Promise<Transcription> | Transcription = (call) => ({ text: call.word });

  async transcribe(wav: Buffer, options: { language?: string } = {}): Promise<Transcription> {
    const call = { index: this.calls.length, word: wordIn(wav), language: options.language };
    this.calls.push(call);
    return this.respond(call);
  }
}

export const fail = () => {
  throw new InfercomError('upstream', 'fake failure');
};

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function wordIn(wav: Buffer): string {
  const samples = new Int16Array(wav.buffer.slice(wav.byteOffset + 44, wav.byteOffset + wav.length));
  let voiced = 0;
  let crossings = 0;
  const window = RATE / 50;
  for (let start = 0; start + window <= samples.length; start += window) {
    let energy = 0;
    for (let i = start; i < start + window; i++) energy += samples[i] ** 2;
    if (Math.sqrt(energy / window) < 1000) continue;
    voiced += window;
    for (let i = start + 1; i < start + window; i++) {
      if (samples[i - 1] < 0 !== samples[i] < 0) crossings++;
    }
  }
  if (!voiced) return '';
  const hz = crossings / 2 / (voiced / RATE);
  return Object.entries(WORDS).reduce((best, [word, f]) =>
    Math.abs(f - hz) < Math.abs(WORDS[best as Word] - hz) ? word : best, 'alpha');
}

export function tone(word: Word, ms: number): Int16Array {
  const n = (ms * RATE) / 1000;
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.round(Math.sin((2 * Math.PI * WORDS[word] * i) / RATE) * 0.3 * 32767);
  return out;
}

export function silence(ms: number): Int16Array {
  return new Int16Array((ms * RATE) / 1000);
}

export type Message = { type: string; seg?: number; text?: string; code?: string };

export const testConfig: Partial<Config> = {
  pauseMs: 300,
  interimMs: 200,
  maxSegmentMs: 8000,
  maxSessionMs: 60_000,
};

export async function startServer(infercom: InfercomClient, overrides: Partial<Config> = {}) {
  const server = createServer({ config: { ...defaults, infercomApiKey: 'test', ...testConfig, ...overrides }, infercom });
  server.listen(0);
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  return {
    port,
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

export async function openSession(port: number) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/listen`, { origin: `http://127.0.0.1:${port}` });
  const messages: Message[] = [];
  const closed = new Promise<void>((r) => ws.on('close', () => r()));
  ws.on('message', (data) => messages.push(JSON.parse(String(data))));
  await once(ws, 'open');
  return {
    messages,
    closed,
    start: () => ws.send(JSON.stringify({ type: 'start' })),
    stop: () => ws.send(JSON.stringify({ type: 'stop' })),
    // Paced, like a browser: a burst of frames would close segments before any interim could come back.
    async send(...audio: Int16Array[]) {
      const frame = RATE / 10;
      for (const clip of audio) {
        for (let i = 0; i < clip.length; i += frame) {
          const part = clip.slice(i, i + frame);
          ws.send(Buffer.from(part.buffer, part.byteOffset, part.byteLength));
          await sleep(FRAME_GAP_MS);
        }
      }
    },
    async waitFor(type: string) {
      while (!messages.some((m) => m.type === type)) await sleep(5);
    },
  };
}

// The ordering rules from the WebSocket contract, checked on any message sequence.
export function assertOrdered(messages: Message[], assert: typeof import('node:assert/strict')) {
  const finals = new Set<number>();
  let lastFinal = -1;
  for (const m of messages) {
    if (m.type === 'interim') assert.ok(!finals.has(m.seg!), `interim for segment ${m.seg} after its final`);
    if (m.type === 'final') {
      assert.equal(m.seg, lastFinal + 1, 'finals arrive in segment order');
      finals.add(m.seg!);
      lastFinal = m.seg!;
    }
  }
}
