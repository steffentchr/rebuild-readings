export type Config = {
  port: number;
  infercomApiKey: string;
  infercomBaseUrl: string;
  transcriptionModel: string;
  readingModel: string;
  infercomTimeoutMs: number;
  readingTimeoutMs: number;
  vadThreshold: number;
  pauseMs: number;
  minSpeechMs: number;
  maxSegmentMs: number;
  interimMs: number;
  maxSessionMs: number;
  allowedOrigins: string[];
  startTimeoutMs: number;
  maxSessions: number;
  readingsPerMinute: number;
};

export const defaults: Config = {
  port: 3000,
  infercomApiKey: '',
  infercomBaseUrl: 'https://api.infercom.ai/v1',
  transcriptionModel: 'Whisper-Large-v3',
  readingModel: 'gemma-4-31B-it',
  infercomTimeoutMs: 15_000,
  readingTimeoutMs: 45_000,
  vadThreshold: 0.02,
  pauseMs: 600,
  minSpeechMs: 200,
  maxSegmentMs: 8000,
  interimMs: 2000,
  maxSessionMs: 60_000,
  allowedOrigins: [],
  startTimeoutMs: 10_000,
  maxSessions: 4,
  readingsPerMinute: 5,
};

function number(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${name} must be a number, got "${raw}"`);
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: number(env, 'PORT', defaults.port),
    infercomApiKey: env.INFERCOM_API_KEY ?? '',
    infercomBaseUrl: env.INFERCOM_BASE_URL || defaults.infercomBaseUrl,
    transcriptionModel: env.INFERCOM_TRANSCRIPTION_MODEL || defaults.transcriptionModel,
    readingModel: env.INFERCOM_READING_MODEL || defaults.readingModel,
    infercomTimeoutMs: number(env, 'INFERCOM_TIMEOUT_MS', defaults.infercomTimeoutMs),
    readingTimeoutMs: number(env, 'READING_TIMEOUT_MS', defaults.readingTimeoutMs),
    vadThreshold: number(env, 'VAD_THRESHOLD', defaults.vadThreshold),
    pauseMs: number(env, 'PAUSE_MS', defaults.pauseMs),
    minSpeechMs: number(env, 'MIN_SPEECH_MS', defaults.minSpeechMs),
    maxSegmentMs: number(env, 'MAX_SEGMENT_MS', defaults.maxSegmentMs),
    interimMs: number(env, 'INTERIM_MS', defaults.interimMs),
    maxSessionMs: number(env, 'MAX_SESSION_MS', defaults.maxSessionMs),
    allowedOrigins: (env.ALLOWED_ORIGIN ?? '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean),
    startTimeoutMs: number(env, 'START_TIMEOUT_MS', defaults.startTimeoutMs),
    maxSessions: number(env, 'MAX_SESSIONS', defaults.maxSessions),
    readingsPerMinute: number(env, 'READINGS_PER_MINUTE', defaults.readingsPerMinute),
  };
}
