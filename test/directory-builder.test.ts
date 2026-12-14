import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildDirectory, writeDirectory } from '../scripts/build-directory.ts';

const fixture = async (name: string) =>
  JSON.parse(await readFile(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

test('the builder merges both sources into European platforms and reports what needs review', async () => {
  const prototype = await fixture('prototype-directory.json');
  const gateway = await fixture('gateway-directory.json');

  const { platforms, report } = buildDirectory(prototype, gateway);
  const byName = new Map(platforms.map((p) => [p.name, p]));

  assert.deepEqual(platforms.map((p) => p.name), ['Birda', 'Hazy', 'Hostess App', 'komoot', 'MYCY', 'Mystery', 'Nested', 'Tangled']);

  assert.deepEqual(byName.get('komoot'), {
    name: 'komoot',
    host: 'komoot.com',
    url: 'https://www.komoot.com/',
    country: 'Germany',
    category: 'Outdoor routes',
    pitch: 'You want the best route.',
    summary: 'Route planning for hiking and cycling.',
    audience: 'Hikers and cyclists',
    languages: ['de', 'en'],
    status: 'active',
    apps: { web: true, ios: true, android: true },
  });

  assert.equal(byName.get('MYCY')?.pitch, 'Your career, minus the humblebrags.');
  assert.equal(byName.get('Nested')?.pitch, 'Find a flat before the flat finds someone else.');
  assert.equal(byName.get('Nested')?.status, 'beta');

  assert.equal(byName.get('Hazy')?.status, 'unclear');
  assert.equal(byName.get('Birda')?.pitch, '');
  assert.equal(byName.get('Mystery')?.url, 'https://mystery.app');

  assert.deepEqual(
    Object.fromEntries(report.dropped.map((d) => [d.name, d.reason])),
    {
      LinkedIn: 'global tier',
      Oldie: 'closed',
      'Moscow Chat': 'not European (Russia)',
      Disagree: 'not European (United States)',
      NoUrl: 'no URL',
    },
  );
  assert.deepEqual(report.unknownCountry, ['Mystery']);
  assert.deepEqual(report.countryDisagreements, [{ name: 'Disagree', prototype: 'Germany', gateway: 'United States' }]);
  assert.deepEqual(report.sharedHosts, [{ host: 'linkedin.com', names: ['LinkedIn', 'MYCY', 'Nested'] }]);
  assert.deepEqual(report.duplicates, ['tangled']);
  assert.deepEqual(report.renamed, [{ prototype: 'Hostess', gateway: 'Hostess App' }]);
});

test('rebuilding from the same inputs writes the same file', async () => {
  const prototype = await fixture('prototype-directory.json');
  const gateway = await fixture('gateway-directory.json');
  const dir = await mkdtemp(join(tmpdir(), 'directory-'));

  await writeDirectory(buildDirectory(prototype, gateway).platforms, join(dir, 'first.json'));
  await writeDirectory(buildDirectory(prototype, gateway).platforms, join(dir, 'second.json'));

  assert.deepEqual(await readFile(join(dir, 'first.json')), await readFile(join(dir, 'second.json')));
});
