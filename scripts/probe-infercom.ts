// Answers the open Infercom questions in HANDOFF.md with real calls.
// The service never imports it. It borrows the client's language mapping so the
// language it sends back is the one the service would pin.

import { readFile } from 'node:fs/promises';
import { languageCode } from '../src/infercom.ts';

const key = process.env.INFERCOM_API_KEY;
if (!key) {
  console.error('INFERCOM_API_KEY is not set. Export it and run again.');
  process.exit(1);
}
const base = (process.env.INFERCOM_BASE_URL ?? 'https://api.infercom.ai/v1').replace(/\/$/, '');
const wavPath = process.argv[2];
const auth = { authorization: `Bearer ${key}` };

type Answer = { question: string; answer: string };
const answers: Answer[] = [];
const answer = (question: string, text: string) => answers.push({ question, answer: text });

function heading(title: string) {
  console.log(`\n== ${title}`);
}

function rateLimitHeaders(res: Response) {
  const found = [...res.headers].filter(([name]) => /rate|limit|retry/i.test(name));
  return found.length ? found.map(([n, v]) => `${n}: ${v}`).join(', ') : 'none';
}

async function timed(url: string, init: RequestInit) {
  const started = performance.now();
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) });
  const body = await res.text();
  return { res, body, ms: Math.round(performance.now() - started) };
}

function parse(body: string): any {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}

function clip(text: string, max = 600) {
  return text.length > max ? `${text.slice(0, max)}… (${text.length} chars)` : text;
}

// The same format the server will send: PCM16LE, 16 kHz, mono, in a WAV container.
function generatedWav(seconds = 2, rate = 16000) {
  const samples = seconds * rate;
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    const s = Math.sin((2 * Math.PI * 220 * i) / rate) * 0.3 * 32767;
    buf.writeInt16LE(Math.round(s), 44 + i * 2);
  }
  return buf;
}

function wavFormat(wav: Buffer) {
  if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') return 'not a RIFF WAV';
  return `${wav.readUInt32LE(24)} Hz, ${wav.readUInt16LE(22)} channel(s), ${wav.readUInt16LE(34)}-bit`;
}

async function models() {
  heading('GET /models?verbose=true');
  try {
    const { res, body, ms } = await timed(`${base}/models?verbose=true`, { headers: auth });
    console.log(`status ${res.status}, ${ms} ms`);
    const list: any[] = parse(body)?.data ?? [];
    if (!res.ok || !list.length) {
      console.log(clip(body));
      answer('Exact model IDs', `unknown: /models returned ${res.status}`);
      return { whisper: undefined, gemma: undefined };
    }
    for (const m of list) console.log(`  ${m.id}  region=${m.sn_metadata?.region || 'global'}`);
    const whisper = list.find((m) => /whisper/i.test(m.id));
    const gemma = list.find((m) => /gemma-?4.*31b/i.test(m.id));
    const region = (m: any) => (m ? `${m.id} (region ${m.sn_metadata?.region || 'global'})` : 'not listed');
    answer('Exact model IDs', `Whisper: ${region(whisper)}; Gemma: ${region(gemma)}`);
    return { whisper: whisper?.id as string | undefined, gemma: gemma?.id as string | undefined };
  } catch (err) {
    console.log(`failed: ${(err as Error).message}`);
    answer('Exact model IDs', 'unknown: /models call failed');
    return { whisper: undefined, gemma: undefined };
  }
}

function transcriptionForm(model: string, wav: Buffer, extra: Record<string, string>) {
  const form = new FormData();
  form.append('model', model);
  form.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'clip.wav');
  for (const [k, v] of Object.entries(extra)) form.append(k, v);
  return form;
}

async function transcribe(model: string, wav: Buffer) {
  heading('POST /audio/transcriptions (verbose_json)');
  let detected: string | undefined;
  try {
    const { res, body, ms } = await timed(`${base}/audio/transcriptions`, {
      method: 'POST',
      headers: auth,
      body: transcriptionForm(model, wav, { response_format: 'verbose_json' }),
    });
    const json = parse(body);
    console.log(`status ${res.status}, ${ms} ms, rate-limit headers: ${rateLimitHeaders(res)}`);
    console.log(`text: ${clip(String(json?.text ?? body))}`);
    console.log(`language: ${json?.language ?? '(not in response)'}`);
    detected = json?.language;
    answer(
      'Whisper on pay-per-token for this key',
      res.ok ? `yes: transcription succeeded (${ms} ms)` : `no or unclear: status ${res.status}`,
    );
    answer(`WAV accepted (${wavFormat(wav)})`, res.ok ? 'yes' : `no: status ${res.status}`);
    answer('Detected language in response', detected ? `yes (${detected})` : 'no');
    answer('Rate limits', `headers seen: ${rateLimitHeaders(res)}. Size limit is not probed.`);
  } catch (err) {
    console.log(`failed: ${(err as Error).message}`);
    answer('Whisper on pay-per-token for this key', 'unknown: call failed');
  }

  heading('POST /audio/transcriptions (language set)');
  const language = languageCode(detected) ?? 'en';
  try {
    const { res, body, ms } = await timed(`${base}/audio/transcriptions`, {
      method: 'POST',
      headers: auth,
      body: transcriptionForm(model, wav, { response_format: 'json', language }),
    });
    console.log(`status ${res.status}, ${ms} ms, language=${language}`);
    console.log(clip(body));
    answer('Language can be passed in', res.ok ? `yes (${language}, ${ms} ms)` : `no: status ${res.status}`);
  } catch (err) {
    console.log(`failed: ${(err as Error).message}`);
    answer('Language can be passed in', 'unknown: call failed');
  }

  heading('POST /audio/transcriptions (stream=true)');
  try {
    const { res, body, ms } = await timed(`${base}/audio/transcriptions`, {
      method: 'POST',
      headers: auth,
      body: transcriptionForm(model, wav, { stream: 'true' }),
    });
    const type = res.headers.get('content-type') ?? '';
    console.log(`status ${res.status}, ${ms} ms, content-type: ${type}`);
    console.log(clip(body));
    const shape = !res.ok
      ? `rejected: status ${res.status}`
      : type.includes('event-stream')
        ? 'an event stream of text deltas for one uploaded file'
        : `one body (${type})`;
    answer('What stream does on transcription', shape);
  } catch (err) {
    console.log(`failed: ${(err as Error).message}`);
    answer('What stream does on transcription', 'unknown: call failed');
  }
}

async function chat(model: string) {
  const messages = [
    { role: 'user', content: 'Return a JSON object with keys "colour" and "animal". Return only JSON.' },
  ];
  heading('POST /chat/completions (JSON mode)');
  try {
    const { res, body, ms } = await timed(`${base}/chat/completions`, {
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ model, messages, response_format: { type: 'json_object' } }),
    });
    const content = parse(body)?.choices?.[0]?.message?.content;
    console.log(`status ${res.status}, ${ms} ms, rate-limit headers: ${rateLimitHeaders(res)}`);
    console.log(clip(String(content ?? body)));
    if (res.ok) {
      answer('Gemma JSON mode', parse(String(content)) ? `yes: accepted and parsed (${ms} ms)` : 'accepted, but the reply did not parse');
      return;
    }
  } catch (err) {
    console.log(`failed: ${(err as Error).message}`);
  }
  heading('POST /chat/completions (without JSON mode)');
  try {
    const { res, body, ms } = await timed(`${base}/chat/completions`, {
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ model, messages }),
    });
    const content = parse(body)?.choices?.[0]?.message?.content;
    console.log(`status ${res.status}, ${ms} ms`);
    console.log(clip(String(content ?? body)));
    answer('Gemma JSON mode', `no: rejected; without it the reply ${parse(String(content)) ? 'parsed' : 'did not parse'}`);
  } catch (err) {
    console.log(`failed: ${(err as Error).message}`);
    answer('Gemma JSON mode', 'unknown: both calls failed');
  }
}

const wav = wavPath ? await readFile(wavPath) : generatedWav();
console.log(`Base URL: ${base}`);
console.log(`Audio: ${wavPath ?? 'generated 2 s tone (format check only)'}, ${wav.length} bytes, ${wavFormat(wav)}`);

const ids = await models();
const whisper = process.env.INFERCOM_TRANSCRIPTION_MODEL ?? ids.whisper ?? 'Whisper-Large-v3';
const gemma = process.env.INFERCOM_READING_MODEL ?? ids.gemma ?? 'gemma-4-31B-it';
await transcribe(whisper, wav);
await chat(gemma);

heading('Summary');
for (const { question, answer } of answers) console.log(`- ${question}: ${answer}`);
