// Rebuilds data/directory.json from the prototype's list and a local copy of
// steffentchr/gateway's data/directory.json, keeping European platforms only.
// Usage: npm run build-directory -- path/to/gateway/data/directory.json

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DIRECTORY_PATH, type Platform } from '../src/directory.ts';

type PrototypeRow = [name: string, host: string, country: string, category: string, pitch: string];

type GatewayPlatform = {
  name: string;
  url: string | null;
  country: string | null;
  categories?: string[];
  tier: 'european' | 'global';
  card?: {
    summary?: string;
    audience?: string;
    languages?: string[];
    apps?: { web?: boolean | null; ios?: boolean | null; android?: boolean | null };
    status?: 'active' | 'beta' | 'unclear' | 'closed' | null;
  } | null;
};

export type Report = {
  dropped: { name: string; reason: string }[];
  unknownCountry: string[];
  countryDisagreements: { name: string; prototype: string; gateway: string }[];
  sharedHosts: { host: string; names: string[] }[];
  duplicates: string[];
  renamed: { prototype: string; gateway: string }[];
};

const EUROPEAN = new Set([
  // EU
  'austria', 'belgium', 'bulgaria', 'croatia', 'cyprus', 'czech republic', 'czechia', 'denmark', 'estonia',
  'finland', 'france', 'germany', 'greece', 'hungary', 'ireland', 'italy', 'latvia', 'lithuania', 'luxembourg',
  'malta', 'netherlands', 'the netherlands', 'poland', 'portugal', 'romania', 'slovakia', 'slovenia', 'spain', 'sweden',
  // EEA, the UK and Switzerland
  'iceland', 'liechtenstein', 'norway', 'united kingdom', 'uk', 'switzerland',
  // The other geographic-European states. Russia and Belarus are left out on purpose.
  'albania', 'andorra', 'bosnia and herzegovina', 'faroe islands', 'georgia', 'kosovo', 'moldova', 'monaco',
  'montenegro', 'north macedonia', 'san marino', 'serbia', 'ukraine', 'vatican city',
]);

const UNKNOWN = new Set(['', '?', 'unknown']);

const sameCountry = (a: string, b: string) => {
  const norm = (c: string) => c.trim().toLowerCase().replace(/^the /, '');
  return norm(a) === norm(b);
};

export function hostOf(urlOrHost: string | null | undefined): string {
  if (!urlOrHost) return '';
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(urlOrHost) ? urlOrHost : `https://${urlOrHost}`);
    return url.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

const byName = (a: { name: string }, b: { name: string }) =>
  a.name.toLowerCase().localeCompare(b.name.toLowerCase());

function countryVerdict(country: string | null): 'european' | 'unknown' | 'outside' {
  const parts = String(country ?? '').split(',').map((c) => c.trim().toLowerCase());
  if (parts.every((c) => UNKNOWN.has(c))) return 'unknown';
  return parts.some((c) => EUROPEAN.has(c)) ? 'european' : 'outside';
}

export function buildDirectory(prototype: PrototypeRow[], gateway: { platforms: GatewayPlatform[] }) {
  const report: Report = { dropped: [], unknownCountry: [], countryDisagreements: [], sharedHosts: [], duplicates: [], renamed: [] };

  // The gateway lists a few platforms twice under one name; a name is a platform's identity, so the first one wins.
  const gatewayByName = new Map<string, GatewayPlatform>();
  for (const g of gateway.platforms) {
    const key = g.name.toLowerCase();
    if (gatewayByName.has(key)) report.duplicates.push(g.name);
    else gatewayByName.set(key, g);
  }
  const gatewayPlatforms = [...gatewayByName.values()];

  // Names seen on each host, across both sources, for the shared-hosts section of the report.
  const namesByHost = new Map<string, Map<string, string>>();
  const recordName = (host: string, name: string) => {
    if (!host) return;
    if (!namesByHost.has(host)) namesByHost.set(host, new Map());
    const names = namesByHost.get(host)!;
    if (!names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
  };
  const prototypeHostCount = new Map<string, number>();
  for (const [, rawHost] of prototype) {
    const host = hostOf(rawHost);
    prototypeHostCount.set(host, (prototypeHostCount.get(host) ?? 0) + 1);
  }
  const gatewayByHost = new Map<string, GatewayPlatform[]>();
  for (const g of gatewayPlatforms) {
    const host = hostOf(g.url);
    recordName(host, g.name);
    if (host) gatewayByHost.set(host, [...(gatewayByHost.get(host) ?? []), g]);
  }
  const hostIsShared = (host: string) => (prototypeHostCount.get(host) ?? 0) > 1 || (gatewayByHost.get(host)?.length ?? 0) > 1;

  type Candidate = { platform: Platform; tier: GatewayPlatform['tier']; closed: boolean; hasUrl: boolean };
  const candidates: Candidate[] = [];
  const matched = new Set<GatewayPlatform>();

  const fromGateway = (g: GatewayPlatform, row?: PrototypeRow): Candidate => {
    const card = g.card ?? {};
    const host = hostOf(g.url) || hostOf(row?.[1]);
    return {
      platform: {
        name: g.name,
        host,
        url: g.url ?? (host ? `https://${host}` : ''),
        country: countryVerdict(g.country) === 'unknown' ? null : g.country,
        category: g.categories?.[0] ?? row?.[3] ?? '',
        pitch: row?.[4] ?? '',
        summary: card.summary ?? '',
        audience: card.audience ?? '',
        languages: card.languages ?? [],
        status: card.status === 'closed' ? null : (card.status ?? null),
        apps: { web: card.apps?.web ?? null, ios: card.apps?.ios ?? null, android: card.apps?.android ?? null },
      },
      tier: g.tier,
      closed: card.status === 'closed',
      hasUrl: Boolean(host),
    };
  };

  for (const row of prototype) {
    const [name, rawHost, country, category, pitch] = row;
    const host = hostOf(rawHost);
    recordName(host, name);
    const byHost = !hostIsShared(host) ? gatewayByHost.get(host)?.[0] : undefined;
    const g = byHost ?? gatewayByName.get(name.toLowerCase());
    if (g) {
      matched.add(g);
      if (byHost && byHost.name.toLowerCase() !== name.toLowerCase()) report.renamed.push({ prototype: name, gateway: byHost.name });
      if (countryVerdict(country) !== 'unknown' && g.country && !sameCountry(g.country, country)) {
        report.countryDisagreements.push({ name: g.name, prototype: country, gateway: g.country });
      }
      candidates.push(fromGateway(g, row));
      continue;
    }
    candidates.push({
      platform: {
        name,
        host,
        url: host ? `https://${host}` : '',
        country: countryVerdict(country) === 'unknown' ? null : country,
        category,
        pitch,
        summary: '',
        audience: '',
        languages: [],
        status: null,
        apps: { web: null, ios: null, android: null },
      },
      tier: 'european',
      closed: false,
      hasUrl: Boolean(host),
    });
  }
  for (const g of gatewayPlatforms) if (!matched.has(g)) candidates.push(fromGateway(g));

  const platforms: Platform[] = [];
  for (const { platform, tier, closed, hasUrl } of candidates) {
    const verdict = countryVerdict(platform.country);
    const reason =
      tier === 'global' ? 'global tier'
      : !hasUrl ? 'no URL'
      : verdict === 'outside' ? `not European (${platform.country})`
      : closed ? 'closed'
      : '';
    if (reason) {
      report.dropped.push({ name: platform.name, reason });
      continue;
    }
    if (verdict === 'unknown') report.unknownCountry.push(platform.name);
    platforms.push(platform);
  }

  for (const [host, names] of namesByHost) {
    if (hostIsShared(host) && names.size > 1) report.sharedHosts.push({ host, names: [...names.values()].sort((a, b) => byName({ name: a }, { name: b })) });
  }
  platforms.sort(byName);
  report.dropped.sort(byName);
  report.unknownCountry.sort();
  report.countryDisagreements.sort(byName);
  report.sharedHosts.sort((a, b) => a.host.localeCompare(b.host));
  report.duplicates.sort();
  report.renamed.sort((a, b) => a.prototype.toLowerCase().localeCompare(b.prototype.toLowerCase()));
  return { platforms, report };
}

export async function writeDirectory(platforms: Platform[], path = DIRECTORY_PATH) {
  await writeFile(path, `${JSON.stringify(platforms, null, 1)}\n`);
}

function printReport(platforms: Platform[], report: Report) {
  console.log(`Kept ${platforms.length} platforms. Dropped ${report.dropped.length}.`);
  const section = (title: string, lines: string[]) => {
    if (!lines.length) return;
    console.log(`\n${title} (${lines.length}):`);
    for (const line of lines) console.log(`  ${line}`);
  };
  section('Dropped', report.dropped.map((d) => `${d.name}: ${d.reason}`));
  section('Unknown country, kept for review', report.unknownCountry);
  section('Country disagreements, gateway used', report.countryDisagreements.map((d) => `${d.name}: prototype ${d.prototype}, gateway ${d.gateway}`));
  section('Shared hosts, matched by name', report.sharedHosts.map((s) => `${s.host}: ${s.names.join(', ')}`));
  section('Duplicate names in the gateway, first kept', report.duplicates);
  section('Matched by host under a different name, gateway name used', report.renamed.map((r) => `${r.prototype} -> ${r.gateway}`));
}

if (import.meta.main) {
  const gatewayPath = process.argv[2];
  if (!gatewayPath) {
    console.error('Usage: npm run build-directory -- path/to/gateway/data/directory.json');
    process.exit(1);
  }
  const prototype = JSON.parse(await readFile(join(import.meta.dirname, '..', 'prototype', 'directory.json'), 'utf8'));
  const gateway = JSON.parse(await readFile(gatewayPath, 'utf8'));
  const { platforms, report } = buildDirectory(prototype, gateway);
  await writeDirectory(platforms);
  printReport(platforms, report);
}
