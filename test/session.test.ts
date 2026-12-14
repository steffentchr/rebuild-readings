import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import WebSocket from 'ws';
import { FakeInfercom, assertOrdered, fail, openSession, sleep, startServer, silence, tone } from './helpers.ts';

test('one stretch of speech comes back as a final, then done, then the socket closes', async (t) => {
  const infercom = new FakeInfercom();
  const server = await startServer(infercom);
  t.after(server.close);
  const session = await openSession(server.port);

  session.start();
  await session.waitFor('ready');
  await session.send(tone('alpha', 1000), silence(500));
  session.stop();
  await session.closed;

  const types = session.messages.map((m) => m.type).filter((type) => type !== 'interim');
  assert.deepEqual(types, ['ready', 'speech', 'final', 'done']);
  assert.deepEqual(session.messages.find((m) => m.type === 'final'), { type: 'final', seg: 0, text: 'alpha' });
  assert.equal(session.messages.at(-1)?.text, 'alpha');
});

test('speech, pause, speech gives interims and finals for segments 0 and 1, then done in order', async (t) => {
  const infercom = new FakeInfercom();
  const server = await startServer(infercom);
  t.after(server.close);
  const session = await openSession(server.port);

  session.start();
  await session.waitFor('ready');
  await session.send(tone('alpha', 1000), silence(500), tone('bravo', 1000), silence(500));
  session.stop();
  await session.closed;

  assertOrdered(session.messages, assert);
  const of = (type: string) => session.messages.filter((m) => m.type === type);
  assert.deepEqual(of('final'), [
    { type: 'final', seg: 0, text: 'alpha' },
    { type: 'final', seg: 1, text: 'bravo' },
  ]);
  assert.ok(of('interim').some((m) => m.seg === 0 && m.text === 'alpha'));
  assert.ok(of('interim').some((m) => m.seg === 1 && m.text === 'bravo'));
  assert.deepEqual(session.messages.at(-1), { type: 'done', text: 'alpha bravo' });
});

test('a long unbroken stretch of speech is cut at the maximum segment length', async (t) => {
  const infercom = new FakeInfercom();
  const server = await startServer(infercom, { maxSegmentMs: 1000 });
  t.after(server.close);
  const session = await openSession(server.port);

  session.start();
  await session.waitFor('ready');
  await session.send(tone('alpha', 2500), silence(500));
  session.stop();
  await session.closed;

  assert.deepEqual(
    session.messages.filter((m) => m.type === 'final').map((m) => m.seg),
    [0, 1, 2],
  );
  assert.deepEqual(session.messages.at(-1), { type: 'done', text: 'alpha alpha alpha' });
});

test('an interim that comes back late is never sent after a newer interim or the final', async (t) => {
  const infercom = new FakeInfercom();
  // Earlier calls answer slowest, so their answers overtake nothing and arrive stale.
  infercom.respond = async (call) => {
    await sleep(Math.max(0, 120 - call.index * 30));
    return { text: `${call.word} ${call.index}` };
  };
  const server = await startServer(infercom, { interimMs: 100 });
  t.after(server.close);
  const session = await openSession(server.port);

  session.start();
  await session.waitFor('ready');
  await session.send(tone('alpha', 800), silence(400), tone('bravo', 800), silence(400));
  session.stop();
  await session.closed;

  assertOrdered(session.messages, assert);
  const interims = session.messages.filter((m) => m.type === 'interim');
  assert.ok(interims.length > 0);
  for (let i = 1; i < interims.length; i++) {
    const [prev, cur] = [interims[i - 1], interims[i]];
    const call = (m: typeof cur) => Number(m.text!.split(' ')[1]);
    assert.ok(cur.seg! > prev.seg! || call(cur) > call(prev), `interim ${cur.text} sent after newer ${prev.text}`);
  }
});

test('a failed transcription is retried once and then succeeds', async (t) => {
  const infercom = new FakeInfercom();
  infercom.respond = (call) => (call.index === 0 ? fail() : { text: call.word });
  const server = await startServer(infercom, { interimMs: 60_000 });
  t.after(server.close);
  const session = await openSession(server.port);

  session.start();
  await session.waitFor('ready');
  await session.send(tone('alpha', 600), silence(400));
  session.stop();
  await session.closed;

  assert.equal(session.messages.some((m) => m.type === 'error'), false);
  assert.deepEqual(session.messages.at(-1), { type: 'done', text: 'alpha' });
});

test('a transcription that fails twice gives an error and the session carries on', async (t) => {
  const infercom = new FakeInfercom();
  infercom.respond = (call) => (call.word === 'bravo' ? fail() : { text: call.word });
  const server = await startServer(infercom, { interimMs: 60_000 });
  t.after(server.close);
  const session = await openSession(server.port);

  session.start();
  await session.waitFor('ready');
  await session.send(tone('alpha', 600), silence(400), tone('bravo', 600), silence(400), tone('charlie', 600), silence(400));
  session.stop();
  await session.closed;

  assert.equal(infercom.calls.filter((c) => c.word === 'bravo').length, 2);
  assert.deepEqual(
    session.messages.filter((m) => m.type === 'error').map((m) => m.code),
    ['upstream'],
  );
  assert.deepEqual(
    session.messages.filter((m) => m.type === 'final').map((m) => [m.seg, m.text]),
    [[0, 'alpha'], [1, ''], [2, 'charlie']],
  );
  assert.deepEqual(session.messages.at(-1), { type: 'done', text: 'alpha charlie' });
});

test('after the first final, later segments are sent with the language detected for it', async (t) => {
  const infercom = new FakeInfercom();
  infercom.respond = (call) => ({ text: call.word, language: call.index === 0 ? 'da' : 'no' });
  const server = await startServer(infercom, { interimMs: 60_000 });
  t.after(server.close);
  const session = await openSession(server.port);

  session.start();
  await session.waitFor('ready');
  await session.send(tone('alpha', 600), silence(400));
  await session.waitFor('final');
  await session.send(tone('bravo', 600), silence(400), tone('charlie', 600), silence(400));
  session.stop();
  await session.closed;

  assert.deepEqual(
    infercom.calls.map((c) => c.language),
    [undefined, 'da', 'da'],
  );
});

test('the maximum session length ends the session with limit, keeping what was said', async (t) => {
  const infercom = new FakeInfercom();
  const server = await startServer(infercom, { maxSessionMs: 400 });
  t.after(server.close);
  const session = await openSession(server.port);

  session.start();
  await session.waitFor('ready');
  void session.send(tone('alpha', 3000));
  await session.closed;

  const error = session.messages.find((m) => m.type === 'error');
  assert.equal(error?.code, 'limit');
  assert.deepEqual(session.messages.at(-1), { type: 'done', text: 'alpha' });
});

test('stopping in silence gives done with empty text', async (t) => {
  const infercom = new FakeInfercom();
  const server = await startServer(infercom);
  t.after(server.close);
  const session = await openSession(server.port);

  session.start();
  await session.waitFor('ready');
  await session.send(silence(1000));
  session.stop();
  await session.closed;

  assert.deepEqual(session.messages.map((m) => m.type), ['ready', 'done']);
  assert.equal(session.messages.at(-1)?.text, '');
  assert.equal(infercom.calls.length, 0);
});

test('when the first final has no usable language, later segments are left to auto-detect', async (t) => {
  const infercom = new FakeInfercom();
  infercom.respond = (call) => ({ text: call.word, language: call.index === 0 ? undefined : 'da' });
  const server = await startServer(infercom, { interimMs: 60_000 });
  t.after(server.close);
  const session = await openSession(server.port);

  session.start();
  await session.waitFor('ready');
  await session.send(tone('alpha', 600), silence(400));
  await session.waitFor('final');
  await session.send(tone('bravo', 600), silence(400), tone('charlie', 600), silence(400));
  session.stop();
  await session.closed;

  assert.deepEqual(
    infercom.calls.map((c) => c.language),
    [undefined, undefined, undefined],
  );
});

test('a click too short to be speech is never sent for transcription', async (t) => {
  const infercom = new FakeInfercom();
  const server = await startServer(infercom, { minSpeechMs: 200 });
  t.after(server.close);
  const session = await openSession(server.port);

  session.start();
  await session.waitFor('ready');
  await session.send(tone('alpha', 60), silence(1000));
  session.stop();
  await session.closed;

  assert.deepEqual(session.messages, [{ type: 'ready' }, { type: 'done', text: '' }]);
  assert.equal(infercom.calls.length, 0);
});

test('a connection from a foreign origin is refused', async (t) => {
  const server = await startServer(new FakeInfercom());
  t.after(server.close);

  const ws = new WebSocket(`ws://127.0.0.1:${server.port}/listen`, { origin: 'https://elsewhere.example' });
  const status = await new Promise<number | undefined>((resolve) => {
    ws.on('unexpected-response', (_req, res) => resolve(res.statusCode));
    ws.on('open', () => resolve(undefined));
    ws.on('error', () => {});
  });

  assert.equal(status, 403);
});

test('a configured origin is the only one accepted', async (t) => {
  const server = await startServer(new FakeInfercom(), { allowedOrigins: ['https://readings.example'] });
  t.after(server.close);

  const session = await openSession(server.port, 'https://readings.example');
  session.start();
  await session.waitFor('ready');
  session.stop();
  await session.closed;
});

test('going over the concurrent session limit returns busy', async (t) => {
  const server = await startServer(new FakeInfercom(), { maxSessions: 1 });
  t.after(server.close);

  const first = await openSession(server.port);
  first.start();
  await first.waitFor('ready');
  const second = await openSession(server.port);
  second.start();
  await second.closed;

  assert.deepEqual(second.messages.map((m) => [m.type, m.code]), [['error', 'busy']]);

  first.stop();
  await first.closed;
  const third = await openSession(server.port);
  third.start();
  await third.waitFor('ready');
  third.stop();
  await third.closed;
});

test('session logs hold counts and timings, never what was said', async (t) => {
  const infercom = new FakeInfercom();
  const server = await startServer(infercom, { interimMs: 60_000 });
  t.after(server.close);
  const session = await openSession(server.port);

  session.start();
  await session.waitFor('ready');
  await session.send(tone('alpha', 600), silence(400), tone('bravo', 600), silence(400));
  session.stop();
  await session.closed;
  await sleep(20);

  const lines = server.logs;
  const end = lines.map((l) => JSON.parse(l)).find((l) => l.event === 'session_end');
  assert.equal(end?.segments, 2);
  assert.equal(typeof end?.durationMs, 'number');
  assert.ok(lines.some((l) => JSON.parse(l).event === 'transcription' && typeof JSON.parse(l).ms === 'number'));
  for (const line of lines) assert.ok(!/alpha|bravo/.test(line), `log line leaks text: ${line}`);
});

test('a socket that never sends start does not hold a session slot', async (t) => {
  const server = await startServer(new FakeInfercom(), { maxSessions: 1 });
  t.after(server.close);

  await openSession(server.port);
  const talker = await openSession(server.port);
  talker.start();
  await talker.waitFor('ready');
  talker.stop();
  await talker.closed;
});

test('a socket that never sends start is closed after the start deadline', async (t) => {
  const server = await startServer(new FakeInfercom(), { startTimeoutMs: 200 });
  t.after(server.close);

  const idle = await openSession(server.port);
  await idle.closed;

  assert.deepEqual(idle.messages, []);
});

test('the origin check uses the host Railway forwards', async (t) => {
  const server = await startServer(new FakeInfercom());
  t.after(server.close);

  const ws = new WebSocket(`ws://127.0.0.1:${server.port}/listen`, {
    origin: 'https://readings.example',
    headers: { 'x-forwarded-host': 'readings.example' },
  });
  await once(ws, 'open');
  ws.close();
});
