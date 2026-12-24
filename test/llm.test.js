import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeProvider } from './fake.js';
import { PROVIDERS, pruneRoute } from '../src/providers.js';
import { routed } from '../src/llm.js';

const add = (id, fake) => PROVIDERS.push({ id, name: id, baseURL: fake.url, keyless: true, models: ['m'] });

test('a provider that never answers times out and falls back to the next one', async () => {
  const hang = await fakeProvider([{ hang: true }]);
  const ok = await fakeProvider([{ text: 'answer from the next provider' }]);
  add('hangA', hang); add('okA', ok);
  const switches = [];
  const out = await routed({
    route: [{ provider: 'hangA', model: 'm' }, { provider: 'okA', model: 'm' }],
    cfg: {}, messages: [{ role: 'user', content: 'hi' }],
    timeouts: { headers: 800, firstToken: 800, idle: 800 },
    onSwitch: (s) => switches.push(s),
  });
  assert.equal(out.via.provider, 'okA');
  assert.equal(out.text, 'answer from the next provider');
  assert.equal(switches.length, 1);
  assert.equal(switches[0].reason, 'timeout');
  assert.equal(switches[0].from.provider, 'hangA');
  assert.equal(switches[0].to.provider, 'okA');
  hang.close(); ok.close();
});

test('a stream that sends headers but no tokens times out and falls back', async () => {
  const stall = await fakeProvider([{ stall: true }]);
  const ok = await fakeProvider([{ text: 'recovered' }]);
  add('stallA', stall); add('okB', ok);
  const switches = [];
  const out = await routed({
    route: [{ provider: 'stallA', model: 'm' }, { provider: 'okB', model: 'm' }],
    cfg: {}, messages: [{ role: 'user', content: 'hi' }],
    timeouts: { headers: 2000, firstToken: 600, idle: 600 },
    onSwitch: (s) => switches.push(s),
  });
  assert.equal(out.via.provider, 'okB');
  assert.equal(out.text, 'recovered');
  assert.equal(switches[0].reason, 'timeout');
  stall.close(); ok.close();
});

test('user abort stops the request without falling back', async () => {
  const hang = await fakeProvider([{ hang: true }]);
  const ok = await fakeProvider([{ text: 'should not run' }]);
  add('hangB', hang); add('okC', ok);
  const ctl = new AbortController();
  const switches = [];
  const pending = routed({
    route: [{ provider: 'hangB', model: 'm' }, { provider: 'okC', model: 'm' }],
    cfg: {}, messages: [{ role: 'user', content: 'hi' }], signal: ctl.signal,
    timeouts: { headers: 5000, firstToken: 5000, idle: 5000 },
    onSwitch: (s) => switches.push(s),
  });
  setTimeout(() => ctl.abort(), 40);
  await assert.rejects(pending, (e) => e.name === 'AbortError' || e.code === 'ABORT_ERR');
  assert.equal(switches.length, 0);
  assert.equal(ok.seen.length, 0);
  hang.close(); ok.close();
});

test('a small balance gets a shorter answer from the same model before another one is tried', async () => {
  const no = { text: 'This request needs about $0.1434 available. That is more than your balance.' };
  const p = await fakeProvider([no, no, { text: 'short' }, { text: 'again' }]); add('smallA', p); const switches = [];
  const go = () => routed({ route: [{ provider: 'smallA', model: 'm' }], cfg: {}, messages: [{ role: 'user', content: 'hi' }], onSwitch: (s) => switches.push(s) });
  assert.equal((await go()).text, 'short'); assert.equal((await go()).text, 'again');
  assert.deepEqual(p.seen.map((x) => x.max_tokens), [undefined, 8000, 3000, 3000]); assert.equal(switches.length, 0);
  p.close();
});

test('a low-balance notice sent as a normal 200 reply falls back to the next provider', async () => {
  const broke = await fakeProvider(Array.from({ length: 4 }, () => ({ text: 'This request needs about $0.0510 available. That is more than your balance. [Complete a Quest](https://enter.pollinations.ai/quests)' })));
  const ok = await fakeProvider([{ text: 'real answer' }]);
  add('brokeA', broke); add('okD', ok);
  const shown = [];
  const switches = [];
  const out = await routed({
    route: [{ provider: 'brokeA', model: 'm' }, { provider: 'okD', model: 'm' }],
    cfg: {}, messages: [{ role: 'user', content: 'hi' }],
    on: { text: (d) => shown.push(d) },
    onSwitch: (s) => switches.push(s),
  });
  assert.equal(out.via.provider, 'okD');
  assert.equal(out.text, 'real answer');
  assert.equal(shown.join(''), 'real answer');
  assert.equal(switches.length, 1);
  assert.equal(switches[0].reason, 'credit limit');
  broke.close(); ok.close();
});

test('routes are pruned of paid, unknown and duplicate entries', () => {
  const route = [
    { provider: 'kilo', model: 'anthropic/claude-mythos-5.2' },
    { provider: 'kilo', model: 'kilo-auto/free' },
    { provider: 'kilo', model: 'kilo-auto/free' },
    { provider: 'openrouter', model: 'some/paid-model' },
    { provider: 'openrouter', model: 'z-ai/glm-5.3:free' },
    { provider: 'nope', model: 'x' },
  ];
  assert.deepEqual(pruneRoute(route, {}), [
    { provider: 'kilo', model: 'kilo-auto/free' },
    { provider: 'openrouter', model: 'z-ai/glm-5.3:free' },
  ]);
});
