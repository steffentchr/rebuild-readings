// The only module that talks to Infercom. It makes one call per operation and
// never retries: retry policy lives in its callers, so tests can fake this whole module.

import type { Config } from './config.ts';

export type Transcription = { text: string; language?: string };

export interface InfercomClient {
  transcribe(wav: Buffer, options?: { language?: string }): Promise<Transcription>;
}

export type InfercomErrorCode = 'busy' | 'timeout' | 'upstream' | 'bad_audio';

export class InfercomError extends Error {
  readonly code: InfercomErrorCode;
  constructor(code: InfercomErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

// Whisper's verbose_json names the language in full ("english"), but the
// language parameter wants ISO-639-1, so a detected language is mapped before
// it can be pinned. Unmapped names are dropped rather than sent back wrong.
const LANGUAGE_CODES: Record<string, string> = {
  albanian: 'sq', basque: 'eu', belarusian: 'be', bosnian: 'bs', bulgarian: 'bg', catalan: 'ca',
  croatian: 'hr', czech: 'cs', danish: 'da', dutch: 'nl', english: 'en', estonian: 'et',
  faroese: 'fo', finnish: 'fi', french: 'fr', galician: 'gl', georgian: 'ka', german: 'de',
  greek: 'el', hungarian: 'hu', icelandic: 'is', italian: 'it', latvian: 'lv', lithuanian: 'lt',
  luxembourgish: 'lb', macedonian: 'mk', maltese: 'mt', norwegian: 'no', nynorsk: 'nn',
  polish: 'pl', portuguese: 'pt', romanian: 'ro', russian: 'ru', serbian: 'sr', slovak: 'sk',
  slovenian: 'sl', spanish: 'es', swedish: 'sv', turkish: 'tr', ukrainian: 'uk', welsh: 'cy',
};

export function languageCode(detected: unknown): string | undefined {
  if (typeof detected !== 'string') return undefined;
  const name = detected.trim().toLowerCase();
  if (/^[a-z]{2}$/.test(name)) return name;
  return LANGUAGE_CODES[name];
}

export function createInfercomClient(config: Config): InfercomClient {
  const base = config.infercomBaseUrl.replace(/\/$/, '');
  return {
    async transcribe(wav, options = {}) {
      const form = new FormData();
      form.append('model', config.transcriptionModel);
      form.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'clip.wav');
      form.append('response_format', 'verbose_json');
      if (options.language) form.append('language', options.language);
      let res: Response;
      try {
        res = await fetch(`${base}/audio/transcriptions`, {
          method: 'POST',
          headers: { authorization: `Bearer ${config.infercomApiKey}` },
          body: form,
          signal: AbortSignal.timeout(config.infercomTimeoutMs),
        });
      } catch (err) {
        const name = (err as Error).name;
        if (name === 'TimeoutError' || name === 'AbortError') throw new InfercomError('timeout', 'Transcription timed out');
        throw new InfercomError('upstream', `Transcription request failed: ${(err as Error).message}`);
      }
      if (res.status === 400 || res.status === 413 || res.status === 415) {
        throw new InfercomError('bad_audio', `Transcription rejected the audio (${res.status})`);
      }
      if (res.status === 429) throw new InfercomError('busy', 'Transcription is rate limited');
      if (!res.ok) throw new InfercomError('upstream', `Transcription failed (${res.status})`);
      const body = (await res.json()) as { text?: unknown; language?: unknown };
      return {
        text: String(body.text ?? '').trim(),
        language: languageCode(body.language),
      };
    },
  };
}
