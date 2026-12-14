import type { WebSocket } from 'ws';
import type { Config } from './config.ts';
import { InfercomError, type InfercomClient, type Transcription } from './infercom.ts';
import type { Log } from './log.ts';
import { Segmenter, type SegmenterEvent } from './segmenter.ts';
import { toWav } from './wav.ts';

type Outgoing =
  | { type: 'ready' }
  | { type: 'speech' }
  | { type: 'interim'; seg: number; text: string }
  | { type: 'final'; seg: number; text: string }
  | { type: 'done'; text: string }
  | { type: 'error'; code: string; message: string };

const MESSAGES: Record<string, string> = {
  timeout: 'Transcription took too long for part of what you said.',
  upstream: 'Transcription failed for part of what you said.',
  bad_audio: 'Part of the audio could not be transcribed.',
  busy: 'Lots of people are talking right now.',
  limit: 'That is the maximum length for one go.',
};

export type Slots = { take(): boolean; release(): void };

export function runSession(ws: WebSocket, config: Config, infercom: InfercomClient, log: Log, slots: Slots) {
  const openedAt = performance.now();
  let errors = 0;
  const segmenter = new Segmenter(config);
  const finals: (Transcription | undefined)[] = [];
  const pending: Promise<void>[] = [];
  let seg = 0;
  let finalsSent = 0;
  let newestInterim = { seg: -1, version: -1 };
  let interimVersion = 0;
  let language: string | undefined;
  let languageDecided = false;
  let started = false;
  let stopping = false;
  let limitTimer: NodeJS.Timeout | undefined;
  let holdsSlot = false;
  // A slot is only taken on start, so a socket that never starts must not linger either.
  const startTimer = setTimeout(() => ws.close(), config.startTimeoutMs);

  const send = (message: Outgoing) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
  };

  const error = (code: string) => {
    errors++;
    send({ type: 'error', code, message: MESSAGES[code] });
  };

  // Whisper guesses the language for each request, and short segments guess badly,
  // so the first final's language is pinned for the rest of the session.
  const transcribe = async (audio: Int16Array, kind: 'interim' | 'final') => {
    const started = performance.now();
    try {
      const result = await infercom.transcribe(toWav(audio), language ? { language } : {});
      log('transcription', { kind, ms: Math.round(performance.now() - started), audioMs: Math.round(audio.length / 16) });
      return result;
    } catch (err) {
      const code = err instanceof InfercomError ? err.code : 'upstream';
      log('transcription', { kind, ms: Math.round(performance.now() - started), error: code });
      throw err;
    }
  };

  // A later segment's final can come back first; hold it so finals reach the browser in order.
  const flushFinals = () => {
    while (finals[finalsSent] !== undefined) {
      const result = finals[finalsSent]!;
      if (!languageDecided && result.text) {
        languageDecided = true;
        language = result.language;
      }
      send({ type: 'final', seg: finalsSent, text: result.text });
      finalsSent++;
    }
  };

  const interim = (n: number, audio: Int16Array) => {
    const version = interimVersion++;
    transcribe(audio, 'interim').then(
      ({ text }) => {
        // The segment has closed, or a newer interim already went out: this one would move the text backwards.
        if (n !== seg || n < newestInterim.seg || (n === newestInterim.seg && version < newestInterim.version)) return;
        newestInterim = { seg: n, version };
        send({ type: 'interim', seg: n, text });
      },
      () => {},
    );
  };

  const final = (n: number, audio: Int16Array) => {
    pending.push(
      transcribe(audio, 'final')
        .catch(() => transcribe(audio, 'final'))
        .catch((err: unknown) => {
          error(err instanceof InfercomError ? err.code : 'upstream');
          return { text: '' };
        })
        .then((result) => {
          finals[n] = result;
          flushFinals();
        }),
    );
  };

  const handle = (event: SegmenterEvent) => {
    if (event.type === 'speech') send({ type: 'speech' });
    else if (event.type === 'interim') interim(seg, event.audio);
    else final(seg++, event.audio);
  };

  const stop = async () => {
    if (stopping) return;
    stopping = true;
    clearTimeout(limitTimer);
    segmenter.stop().forEach(handle);
    await Promise.all(pending);
    send({ type: 'done', text: finals.map((f) => f!.text).filter(Boolean).join(' ') });
    ws.close();
  };

  ws.on('message', (data, isBinary) => {
    if (isBinary) {
      if (!started || stopping) return;
      const buf = data as Buffer;
      const frame = new Int16Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 2)).slice();
      segmenter.push(frame).forEach(handle);
      return;
    }
    let message: { type?: string };
    try {
      message = JSON.parse(String(data));
    } catch {
      return;
    }
    if (message.type === 'start' && !started) {
      clearTimeout(startTimer);
      if (!slots.take()) {
        log('session_refused', { reason: 'busy' });
        error('busy');
        ws.close();
        return;
      }
      holdsSlot = true;
      log('session_start', {});
      started = true;
      limitTimer = setTimeout(() => {
        error('limit');
        void stop();
      }, config.maxSessionMs);
      send({ type: 'ready' });
    } else if (message.type === 'stop' && started) {
      void stop();
    }
  });

  ws.on('close', () => {
    stopping = true;
    clearTimeout(startTimer);
    clearTimeout(limitTimer);
    if (holdsSlot) slots.release();
    log('session_end', { segments: seg, errors, durationMs: Math.round(performance.now() - openedAt) });
  });
}
