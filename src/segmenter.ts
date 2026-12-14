// Decides where speech starts, pauses and must be cut. Pure: it counts time in
// audio received, not wall-clock time, so a burst of frames behaves like real speech.

import { SAMPLE_RATE } from './wav.ts';

export type SegmenterOptions = {
  vadThreshold: number;
  pauseMs: number;
  maxSegmentMs: number;
  interimMs: number;
};

export type SegmenterEvent =
  | { type: 'speech' }
  | { type: 'interim'; audio: Int16Array }
  | { type: 'close'; audio: Int16Array };

const WINDOW = SAMPLE_RATE / 50;
const ms = (samples: number) => (samples * 1000) / SAMPLE_RATE;

export class Segmenter {
  private readonly options: SegmenterOptions;
  private pending = new Int16Array(0);
  private segment: Int16Array[] = [];
  private segmentSamples = 0;
  private silentSamples = 0;
  private sinceInterim = 0;

  constructor(options: SegmenterOptions) {
    this.options = options;
  }

  push(frame: Int16Array): SegmenterEvent[] {
    const events: SegmenterEvent[] = [];
    const joined = new Int16Array(this.pending.length + frame.length);
    joined.set(this.pending);
    joined.set(frame, this.pending.length);
    let offset = 0;
    for (; offset + WINDOW <= joined.length; offset += WINDOW) {
      this.window(joined.subarray(offset, offset + WINDOW), events);
    }
    this.pending = joined.slice(offset);
    return events;
  }

  stop(): SegmenterEvent[] {
    return this.segmentSamples ? [this.close()] : [];
  }

  private window(window: Int16Array, events: SegmenterEvent[]) {
    const voiced = rms(window) >= this.options.vadThreshold;
    if (!this.segmentSamples && !voiced) return;
    if (!this.segmentSamples) events.push({ type: 'speech' });

    this.segment.push(window.slice());
    this.segmentSamples += window.length;
    this.silentSamples = voiced ? 0 : this.silentSamples + window.length;
    this.sinceInterim += window.length;

    if (ms(this.silentSamples) >= this.options.pauseMs || ms(this.segmentSamples) >= this.options.maxSegmentMs) {
      events.push(this.close());
    } else if (voiced && ms(this.sinceInterim) >= this.options.interimMs) {
      this.sinceInterim = 0;
      events.push({ type: 'interim', audio: concat(this.segment, this.segmentSamples) });
    }
  }

  private close(): SegmenterEvent {
    const audio = concat(this.segment, this.segmentSamples);
    this.segment = [];
    this.segmentSamples = 0;
    this.silentSamples = 0;
    this.sinceInterim = 0;
    return { type: 'close', audio };
  }
}

function rms(window: Int16Array) {
  let sum = 0;
  for (const s of window) sum += (s / 32768) ** 2;
  return Math.sqrt(sum / window.length);
}

function concat(parts: Int16Array[], length: number) {
  const out = new Int16Array(length);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
