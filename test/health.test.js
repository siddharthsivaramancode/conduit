import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

process.env.CONDUIT_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'conduit-health-'));
const { PROVIDERS } = await import('../src/providers.js');
const { routed } = await import('../src/llm.js');
const { checkModels, healthOf, healthWord, needsCheck, remember, sortByHealth } = await import('../src/health.js');

/** Answers by model name: good, gone (404), down (503), silent (never replies), limit (429). */
async function provider(id, models, extra = {}) {
  const hits = [];
  const s = http.createServer((q, r) => { let b = ''; q.on('data', (d) => (b += d)).on('end', () => {
    if (q.url.endsWith('/models')) return r.end(JSON.stringify({ data: models.map((m) => ({ id: m })) }));
    const j = JSON.parse(b); hits.push(j.model);
    if (/silent/.test(j.model)) return;
    const code = /gone/.test(j.model) ? 404 : /down/.test(j.model) ? 503 : /limit/.test(j.model) ? 429 : 200;
    if (code !== 200) { r.writeHead(code); return r.end('{}'); }
    r.writeHead(200, { 'content-type': 'text/event-stream' }); r.end('data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n');
  }); });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const p = { id, name: id, baseURL: `http://127.0.0.1:${s.address().port}/v1`, keyless: true, models: [], probe: true, ...extra };
  PROVIDERS.push(p);
  return { p, hits, close: () => { s.closeAllConnections(); s.close(); } };
}
const ask = (route, more = {}) => routed({ route, cfg: {}, messages: [{ role: 'user', content: 'hi' }], timeouts: { headers: 500, firstToken: 500, idle: 500 }, ...more });

test('a check tells working, missing, broken and silent models apart, and puts them in that order', async () => {
  const f = await provider('chk', ['silent', 'gone', 'down', 'limit', 'good']);
  assert.equal(needsCheck(f.p, ['good']), true);
  const [a, b] = [checkModels(f.p, {}, { timeout: 500 }), checkModels(f.p, {}, { timeout: 500 })];
  assert.equal(a, b); await a;
  assert.equal(f.hits.length, 5);
  const s = (m) => healthOf({ provider: 'chk', model: m })?.state;
  assert.deepEqual(['good', 'gone', 'down', 'silent', 'limit'].map(s), ['ok', 'gone', 'down', 'slow', undefined]);
  assert.deepEqual(sortByHealth('chk', ['gone', 'silent', 'limit', 'down', 'good']), ['good', 'limit', 'silent', 'down', 'gone']);
  assert.equal(needsCheck(f.p, ['good', 'new']), false);
  f.close();
});

test('providers with a daily limit are never checked', async () => {
  const f = await provider('daily', ['good'], { probe: false });
  assert.deepEqual(await checkModels(f.p, {}), []); assert.equal(f.hits.length, 0); f.close();
});

test('a dead first choice is skipped without waiting, and the user is told once per chat', async () => {
  const f = await provider('rt', []);
  const route = [{ provider: 'rt', model: 'silent' }, { provider: 'rt', model: 'good' }];
  remember(route[0], 'slow');
  const said = [], told = new Set();
  for (let i = 0; i < 2; i++) assert.equal((await ask(route, { told, onSwitch: (x) => said.push(x) })).via.model, 'good');
  assert.deepEqual(f.hits, ['good', 'good']);
  assert.equal(said.length, 1); assert.equal(said[0].reason, 'too slow right now'); assert.equal(said[0].to.model, 'good');
  f.close();
});

test('real use teaches too, a failing model is still tried when it is the only one', async () => {
  const f = await provider('use', []);
  await ask([{ provider: 'use', model: 'gone' }, { provider: 'use', model: 'good' }]);
  assert.equal(healthWord({ provider: 'use', model: 'gone' }), 'not on your account');
  assert.equal(healthOf({ provider: 'use', model: 'good' }).state, 'ok');
  remember({ provider: 'use', model: 'better' }, 'down');
  assert.equal((await ask([{ provider: 'use', model: 'better' }])).via.model, 'better');
  assert.equal(healthOf({ provider: 'use', model: 'better' }).state, 'ok');
  await assert.rejects(ask([{ provider: 'use', model: 'limit' }])); assert.equal(healthOf({ provider: 'use', model: 'limit' }), null);
  f.close();
});

test('findings about test and local servers are not written down', async () => {
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(fs.existsSync(path.join(process.env.CONDUIT_HOME, 'health.json')), false);
});

test('a dead model hands over to the same model at another provider, but never to a stranger', async () => {
  const { plainName, twinOf } = await import('../src/health.js'), { listModels } = await import('../src/providers.js');
  assert.equal(plainName('moonshotai/kimi-k3.1-pro'), plainName('kimi-k3.1-pro:free')); assert.equal(plainName('deepseek/deepseek-v4.1-flash-1017'), 'deepseek-v4.1-flash'); assert.equal(plainName('openrouter/free'), '');
  const one = await provider('tw1', ['maker/twin-9-down'], { cloud: true }), two = await provider('tw2', ['community/x/twin-9-down', 'other/twin-9-down:free'], { cloud: true });
  const far = await provider('tw3', ['community/x/twin-8-gone'], { cloud: true });
  for (const f of [one, two, far]) await listModels(f.p, {});
  const r = { provider: 'tw1', model: 'maker/twin-9-down' };
  assert.deepEqual(twinOf(r, {}), { provider: 'tw2', model: 'other/twin-9-down:free' });
  assert.equal(twinOf(r, { sameModelElsewhere: false }), null);
  assert.equal(twinOf({ provider: 'tw1', model: 'maker/twin-8-gone' }, {}), null);
  const said = []; await assert.rejects(ask([r], { onSwitch: (x) => said.push(x) })); assert.equal(said[0].to.provider, 'tw2');
  for (const f of [one, two, far]) f.close();
});
