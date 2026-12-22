import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';

process.env.CONDUIT_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'cdt-mcp-home-'));
const { serveMcp, jobFolder } = await import('../src/mcp.js');
const { fakeProvider } = await import('./fake.js');
const { PROVIDERS } = await import('../src/providers.js');

function client(opts) {
  const input = new PassThrough(), output = new PassThrough(), got = [], waiting = [];
  let buf = '';
  output.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { got.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); waiting.splice(0).forEach((f) => f()); } });
  const ended = serveMcp({ input, output, ...opts });
  const until = async (fn) => { for (;;) { const m = got.find(fn); if (m) return m; await new Promise((r) => waiting.push(r)); } };
  return {
    got, raw: (s) => input.write(s), note: (method, params) => input.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n'),
    call(id, method, params) { input.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); return until((m) => m.id === id); },
    until, end: () => { input.end(); return ended; },
  };
}
const project = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cdt-mcp-proj-')); fs.writeFileSync(path.join(d, 'a.txt'), 'alpha'); return d; };

test('it introduces itself, lists its tools and survives bad messages', async () => {
  const c = client();
  const hi = await c.call(1, 'initialize', { protocolVersion: '2025-06-18' });
  assert.equal(hi.result.protocolVersion, '2025-06-18');
  assert.equal(hi.result.serverInfo.name, 'conduit');
  c.note('notifications/initialized');
  assert.deepEqual((await c.call(2, 'tools/list')).result.tools.map((t) => t.name), ['ask', 'models', 'team_read', 'team_post']);
  c.raw('not json\n'); c.raw('[]\n');
  assert.equal((await c.until((m) => m.error?.code === -32700)).id, null);
  assert.equal((await c.until((m) => m.error?.code === -32600)).id, null);
  assert.equal((await c.call(3, 'nope')).error.code, -32601);
  assert.equal((await c.call(4, 'tools/call', { name: 'shell', arguments: {} })).error.code, -32602);
  assert.equal((await c.call(5, 'tools/call', { name: 'ask', arguments: { task: 'x', mode: 'auto' } })).error.code, -32602);
  await c.end();
});

test('a job can read the project but not write, run or read outside', async () => {
  const cwd = project(), outside = path.join(project(), 'a.txt');
  const fake = await fakeProvider([
    { tool: { name: 'read_file', args: { path: 'a.txt' } } },
    { tool: { name: 'write_file', args: { path: 'b.txt', content: 'no' } } },
    { tool: { name: 'shell', args: { command: 'echo hi > c.txt' } } },
    { tool: { name: 'read_file', args: { path: outside } } },
    { text: 'The file says alpha.' },
  ]);
  PROVIDERS.push({ id: 'fakeMcp', name: 'Fake', baseURL: fake.url, keyless: true, models: ['m'] });
  const c = client();
  const r = await c.call(1, 'tools/call', { name: 'ask', arguments: { task: 'What is in a.txt?', folder: cwd, model: 'fakeMcp/m' }, _meta: { progressToken: 'p' } });
  assert.match(r.result.content[0].text, /^The file says alpha\.[\s\S]*Answered by fakeMcp\/m/);
  assert.equal(r.result.isError, undefined);
  assert.deepEqual(fs.readdirSync(cwd), ['a.txt']);
  const last = fake.seen.at(-1).messages.filter((m) => m.role === 'tool').map((m) => m.content);
  assert.match(last[0], /alpha/);
  for (const refused of last.slice(1)) assert.equal(/alpha/.test(refused), false);
  assert.deepEqual(fake.seen[0].tools.map((t) => t.function.name).filter((n) => /write|edit|shell|web/.test(n)), []);
  assert.ok(c.got.some((m) => m.method === 'notifications/progress' && m.params.progressToken === 'p'));
  assert.equal(fs.existsSync(path.join(process.env.CONDUIT_HOME, 'sessions')) && fs.readdirSync(path.join(process.env.CONDUIT_HOME, 'sessions')).length > 0, false, 'jobs are not saved as chats');
  await c.end(); fake.close();
});

test('a slow job times out, and a cancelled one stays quiet', async () => {
  const fake = await fakeProvider([{ hang: true }, { hang: true }]);
  PROVIDERS.push({ id: 'fakeSlow', name: 'Slow', baseURL: fake.url, keyless: true, models: ['m'] });
  const args = { name: 'ask', arguments: { task: 'x', folder: project(), model: 'fakeSlow/m' } };
  const c = client({ timeout: 400 });
  const r = await c.call(1, 'tools/call', args);
  assert.equal(r.result.isError, true);
  assert.match(r.result.content[0].text, /No answer within/);
  c.call(2, 'tools/call', args);
  c.note('notifications/cancelled', { requestId: 2 });
  await new Promise((ok) => setTimeout(ok, 600));
  assert.equal(c.got.some((m) => m.id === 2), false);
  await c.end(); fake.close();
});

test('only real project folders are accepted', () => {
  const home = os.homedir();
  for (const bad of ['relative', '\\\\server\\share', '//server/share', home, path.dirname(home), path.parse(home).root, path.join(home, 'no-such-folder-here'), 5]) assert.throws(() => jobFolder(bad), undefined, String(bad));
  const ssh = path.join(home, '.ssh');
  if (fs.existsSync(ssh)) assert.throws(() => jobFolder(ssh), /settings folder/);
  const ok = project();
  assert.equal(jobFolder(undefined, ok).toLowerCase(), fs.realpathSync.native(ok).toLowerCase());
});
