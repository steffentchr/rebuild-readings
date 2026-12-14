import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Platform } from './directory.ts';
import { InfercomError, type InfercomClient } from './infercom.ts';

export type Recommendation = { name: string; host: string; url: string; why: string; phrase: string; echo: string };
export type Reading = { paras: string[]; platforms: Recommendation[] };

export class ReadingError extends Error {
  readonly code: 'busy' | 'failed';
  constructor(code: 'busy' | 'failed', message: string) {
    super(message);
    this.code = code;
  }
}

const TEMPLATE = readFileSync(join(import.meta.dirname, '..', 'prompts', 'reading.md'), 'utf8');
const MAX_RECOMMENDATIONS = 6;
// The whole directory goes into every prompt; 15 words keeps it inside the token budget.
const SUMMARY_WORDS = 15;
const MARK = /\[\[([^\]|]+)\]\]/g;

function firstWords(text: string, count: number) {
  const words = text.split(/\s+/).filter(Boolean);
  return words.length > count ? `${words.slice(0, count).join(' ')}…` : words.join(' ');
}

function directoryLines(directory: Platform[]) {
  return directory
    .map((p) =>
      [
        p.name,
        p.country ?? '',
        p.category,
        p.pitch,
        p.languages.join(' '),
        p.status === 'active' ? '' : (p.status ?? ''),
        firstWords(p.summary, SUMMARY_WORDS),
      ].join(' | '),
    )
    .join('\n');
}

// Gemma can name platforms that are not in the directory, reuse a phrase or
// mark more than the page can colour, so nothing reaches the page unchecked.
function shape(raw: string, byName: Map<string, Platform>): Reading | null {
  let out: { paras?: unknown; platforms?: unknown };
  try {
    out = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(out?.paras) || !out.paras.length || !out.paras.every((p) => typeof p === 'string')) return null;
  const paras = out.paras as string[];

  const marks: string[] = [];
  for (const para of paras) for (const [, mark] of para.matchAll(MARK)) marks.push(mark.trim());

  const platforms: Recommendation[] = [];
  const used = new Set<string>();
  for (const item of Array.isArray(out.platforms) ? out.platforms : []) {
    const platform = byName.get(String(item?.name ?? '').toLowerCase());
    const wanted = String(item?.phrase ?? '').trim().toLowerCase();
    const phrase = marks.find((m) => m.toLowerCase() === wanted);
    if (!platform || !phrase || used.has(wanted) || platforms.length >= MAX_RECOMMENDATIONS) continue;
    used.add(wanted);
    platforms.push({
      name: platform.name,
      host: platform.host,
      url: platform.url,
      why: String(item.why || platform.pitch),
      phrase,
      echo: String(item.echo ?? ''),
    });
  }

  return {
    paras: paras.map((para) =>
      para.replace(MARK, (_, mark: string) => (used.has(mark.trim().toLowerCase()) ? `[[${mark.trim()}]]` : mark)),
    ),
    platforms,
  };
}

export function createReadingService(infercom: InfercomClient, directory: Platform[]) {
  const byName = new Map(directory.map((p) => [p.name.toLowerCase(), p]));
  const lines = directoryLines(directory);

  return async function makeReading(introduction: string, lang: string): Promise<Reading> {
    // One pass, so placeholder text inside the introduction is left as the visitor wrote it.
    const values: Record<string, string> = { introduction, lang, directory: lines };
    const prompt = TEMPLATE.replace(/\{\{(introduction|lang|directory)\}\}/g, (_, key: string) => values[key]);
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const reading = shape(await infercom.generateReading(prompt), byName);
        if (reading) return reading;
        lastError = new ReadingError('failed', 'The reading did not validate');
      } catch (err) {
        lastError = err;
      }
    }
    if (lastError instanceof InfercomError && lastError.code === 'busy') throw new ReadingError('busy', 'Readings are busy');
    throw new ReadingError('failed', 'The reading could not be made');
  };
}
