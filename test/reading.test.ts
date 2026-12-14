import { test } from 'node:test';
import { once } from 'node:events';
import net from 'node:net';
import assert from 'node:assert/strict';
import { InfercomError } from '../src/infercom.ts';
import { loadDirectory } from '../src/directory.ts';
import { FakeInfercom, startServer } from './helpers.ts';

const INTRODUCTION = 'I live in Aarhus, I love long walks in the woods and I am a dad of three.';

async function postReading(url: string, body: unknown) {
  const res = await fetch(`${url}/reading`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

const reading = (platforms: unknown[], paras = ['You love [[long walks]] in the woods.', 'At home you are a [[dad of three]].']) =>
  JSON.stringify({ paras, platforms });

test('a valid reading passes through, with recommendations matched to directory platforms', async (t) => {
  const infercom = new FakeInfercom();
  infercom.readings.push(
    reading([
      { name: 'komoot', phrase: 'Long walks', why: 'You want the best route. Or a new one.', echo: 'a new one' },
      { name: 'Familio', phrase: 'dad of three', why: 'Three kids is a team already.', echo: 'Three kids' },
    ]),
  );
  const server = await startServer(infercom);
  t.after(server.close);

  const { status, body } = await postReading(server.url, { introduction: INTRODUCTION, lang: 'da-DK' });

  assert.equal(status, 200);
  assert.deepEqual(body, {
    paras: ['You love [[long walks]] in the woods.', 'At home you are a [[dad of three]].'],
    platforms: [
      { name: 'Komoot', host: 'komoot.com', url: 'https://www.komoot.com/', why: 'You want the best route. Or a new one.', phrase: 'long walks', echo: 'a new one' },
      { name: 'Familio', host: 'familiohq.com', url: 'https://familiohq.com/', why: 'Three kids is a team already.', phrase: 'dad of three', echo: 'Three kids' },
    ],
  });
});

test('a platform that is not in the directory is dropped, and its phrase loses its marking', async (t) => {
  const infercom = new FakeInfercom();
  infercom.readings.push(
    reading([
      { name: 'Instagram', phrase: 'long walks', why: 'Post the woods.', echo: 'the woods' },
      { name: 'Familio', phrase: 'dad of three', why: 'Three kids is a team already.', echo: 'Three kids' },
    ]),
  );
  const server = await startServer(infercom);
  t.after(server.close);

  const { body } = await postReading(server.url, { introduction: INTRODUCTION });

  assert.deepEqual(body.platforms.map((p: { name: string }) => p.name), ['Familio']);
  assert.deepEqual(body.paras, ['You love long walks in the woods.', 'At home you are a [[dad of three]].']);
});

test('two recommendations on one phrase keep only the first', async (t) => {
  const infercom = new FakeInfercom();
  infercom.readings.push(
    reading([
      { name: 'Komoot', phrase: 'long walks', why: 'Routes.', echo: 'Routes' },
      { name: 'Landjord', phrase: 'long walks', why: 'Camping.', echo: 'Camping' },
    ]),
  );
  const server = await startServer(infercom);
  t.after(server.close);

  const { body } = await postReading(server.url, { introduction: INTRODUCTION });

  assert.deepEqual(body.platforms.map((p: { name: string }) => p.name), ['Komoot']);
  assert.deepEqual(body.paras, ['You love [[long walks]] in the woods.', 'At home you are a dad of three.']);
});

test('more than six recommendations are capped at six', async (t) => {
  const names = ['Komoot', 'Birda', 'MYCY', 'Opiwide', 'Eddie', 'Familio', 'Landjord'];
  const paras = [names.map((_, i) => `[[phrase ${i}]]`).join(' '), 'More.'];
  const infercom = new FakeInfercom();
  infercom.readings.push(reading(names.map((name, i) => ({ name, phrase: `phrase ${i}`, why: 'Why.', echo: '' })), paras));
  const server = await startServer(infercom);
  t.after(server.close);

  const { body } = await postReading(server.url, { introduction: INTRODUCTION });

  assert.deepEqual(body.platforms.map((p: { name: string }) => p.name), names.slice(0, 6));
  assert.equal(body.paras[0].endsWith('[[phrase 5]] phrase 6'), true);
});

test('a malformed reading is retried once', async (t) => {
  const infercom = new FakeInfercom();
  infercom.readings.push('{"paras": ["unfinished', reading([]));
  const server = await startServer(infercom);
  t.after(server.close);

  const { status, body } = await postReading(server.url, { introduction: INTRODUCTION });

  assert.equal(status, 200);
  assert.equal(body.paras.length, 2);
  assert.equal(infercom.prompts.length, 2);
});

test('a reading that is malformed twice returns an error', async (t) => {
  const infercom = new FakeInfercom();
  infercom.readings.push('not json', '{"paras": []}', reading([]));
  const server = await startServer(infercom);
  t.after(server.close);

  const { status, body } = await postReading(server.url, { introduction: INTRODUCTION });

  assert.equal(status, 502);
  assert.deepEqual(body, { error: 'failed' });
  assert.equal(infercom.prompts.length, 2);
});

test('a busy Infercom gives busy, after one retry', async (t) => {
  const infercom = new FakeInfercom();
  infercom.readings.push(new InfercomError('busy', 'rate limited'), new InfercomError('busy', 'rate limited'));
  const server = await startServer(infercom);
  t.after(server.close);

  const { status, body } = await postReading(server.url, { introduction: INTRODUCTION });

  assert.equal(status, 503);
  assert.deepEqual(body, { error: 'busy' });
  assert.equal(infercom.prompts.length, 2);
});

test('an empty or too-short introduction is rejected without calling Infercom', async (t) => {
  const infercom = new FakeInfercom();
  const server = await startServer(infercom);
  t.after(server.close);

  for (const introduction of ['', '   ', 'Hi, I am Sam.', 42]) {
    const { status, body } = await postReading(server.url, { introduction });
    assert.equal(status, 400);
    assert.deepEqual(body, { error: 'too_short' });
  }
  assert.equal(infercom.prompts.length, 0);
});

test('the prompt built from the committed directory stays within the token budget', async (t) => {
  const infercom = new FakeInfercom();
  infercom.readings.push(reading([]));
  const server = await startServer(infercom, {}, await loadDirectory());
  t.after(server.close);

  await postReading(server.url, { introduction: INTRODUCTION, lang: 'en-GB' });

  // No Gemma tokenizer offline; four characters a token is the usual estimate for mixed European text.
  const estimatedTokens = infercom.prompts[0].length / 4;
  assert.ok(estimatedTokens < 35_000, `prompt is about ${Math.round(estimatedTokens)} tokens`);
});

test('an introduction that contains a template placeholder stays inside its data block', async (t) => {
  const infercom = new FakeInfercom();
  infercom.readings.push(reading([]));
  const server = await startServer(infercom);
  t.after(server.close);
  const introduction = 'I write templates all day, like {{directory}} and {{lang}}, and I love long walks.';

  await postReading(server.url, { introduction, lang: 'en-GB' });

  const prompt = infercom.prompts[0];
  assert.ok(prompt.includes(`<introduction>\n${introduction}\n</introduction>`));
  assert.equal(prompt.split('You want the best route.').length - 1, 1, 'the directory appears exactly once');
  assert.ok(prompt.includes('"en-GB"'));
});

test('a visitor who aborts an upload does not take the server down', async (t) => {
  const infercom = new FakeInfercom();
  const server = await startServer(infercom);
  t.after(server.close);

  const socket = net.connect(server.port, '127.0.0.1');
  await once(socket, 'connect');
  socket.write('POST /reading HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 5000\r\n\r\n{"introduction": "half');
  await new Promise((r) => setTimeout(r, 50));
  socket.destroy();
  await new Promise((r) => setTimeout(r, 50));

  const res = await fetch(`${server.url}/health`);
  assert.equal(res.status, 200);
});

test('readings over the per-visitor limit get 429', async (t) => {
  const infercom = new FakeInfercom();
  infercom.readings.push(reading([]), reading([]), reading([]));
  const server = await startServer(infercom, { readingsPerMinute: 2 });
  t.after(server.close);
  const asVisitor = (ip: string) =>
    fetch(`${server.url}/reading`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': `203.0.113.9, ${ip}` },
      body: JSON.stringify({ introduction: INTRODUCTION }),
    });

  assert.equal((await asVisitor('198.51.100.1')).status, 200);
  assert.equal((await asVisitor('198.51.100.1')).status, 200);
  const limited = await asVisitor('198.51.100.1');
  assert.equal(limited.status, 429);
  assert.deepEqual(await limited.json(), { error: 'rate_limited' });
  assert.equal((await asVisitor('198.51.100.2')).status, 200);
});

test('reading logs hold counts and timings, never the introduction', async (t) => {
  const infercom = new FakeInfercom();
  infercom.readings.push(reading([{ name: 'Komoot', phrase: 'long walks', why: 'Routes.', echo: 'Routes' }]));
  const server = await startServer(infercom);
  t.after(server.close);

  await postReading(server.url, { introduction: INTRODUCTION });

  const lines = server.logs;
  const done = lines.map((l) => JSON.parse(l)).find((l) => l.event === 'reading');
  assert.equal(done?.status, 200);
  assert.equal(done?.platforms, 1);
  assert.equal(typeof done?.ms, 'number');
  for (const line of lines) assert.ok(!/Aarhus|long walks|Routes/.test(line), `log line leaks text: ${line}`);
});
