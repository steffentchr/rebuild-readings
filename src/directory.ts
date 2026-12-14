import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export type Platform = {
  name: string;
  host: string;
  url: string;
  country: string | null;
  category: string;
  pitch: string;
  summary: string;
  audience: string;
  languages: string[];
  status: 'active' | 'beta' | 'unclear' | null;
  apps: { web: boolean | null; ios: boolean | null; android: boolean | null };
};

export const DIRECTORY_PATH = join(import.meta.dirname, '..', 'data', 'directory.json');

export async function loadDirectory(path = DIRECTORY_PATH): Promise<Platform[]> {
  return JSON.parse(await readFile(path, 'utf8'));
}
