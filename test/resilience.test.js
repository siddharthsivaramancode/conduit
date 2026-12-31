// Jobs should survive limits, broken replies and restarts. Runs offline against tiny fake providers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.CONDUIT_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'cdt-home-'));
const { fakeProvider } = await import('./fake.js');
const { PROVIDERS } = await import('../src/providers.js');
const { Agent, mended } = await import('../src/agent.js');
const { fitEdit, TOOLS } = await import('../src/tools.js');
const { loadSession } = await import('../src/config.js');

let n = 0;
/** Make a project, one fake provider per script, and an agent that uses them in order. */
async function setup(scripts, files = {}, mode = 'auto') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdt-res-'));
  for (const [f, t] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), t);
  const fakes = [], route = [];
  for (const s of scripts) { const f = await fakeProvider(s), id = `res${++n}`; fakes.push(f); PROVIDERS.push({ id, name: id, baseURL: f.url, keyless: true, models: ['m'] }); route.push({ provider: id, model: 'm' }); }
  const agent = new Agent({ cwd: dir, cfg: {}, mode, route }), log = { text: '', switches: [], waits: [], errors: [], tools: [], done: null };
  agent.on('text', (d) => (log.text += d)); agent.on('switch', (s) => log.switches.push(s)); agent.on('wait', (w) => log.waits.push(w));
  agent.on('error', (e) => log.errors.push(e.message)); agent.on('tool_done', (t) => log.tools.push(t)); agent.on('done', (d) => (log.done = d));
  return { dir, agent, log, fakes, read: (f) => fs.readFileSync(path.join(dir, f), 'utf8'), close: () => fakes.forEach((f) => f.close()) };
}

test('waits out a short limit when no other model is left, but not a daily one', async () => {
  const a = await setup([[{ status: 429, retryAfter: 0.2 }, { text: 'Back again.' }]]);
  await a.agent.send('hi'); a.close();
  assert.deepEqual(a.log.errors, []); assert.equal(a.log.waits.length, 1); assert.match(a.log.text, /Back again/);
  const b = await setup([[{ status: 429, body: '{"error":"requests per day exceeded"}' }]]);
  await b.agent.send('hi'); b.close();
  assert.equal(b.log.waits.length, 0); assert.equal(b.log.errors.length, 1);
});

test('stopping during a wait ends it at once', async () => {
  const a = await setup([[{ status: 429, retryAfter: 20 }]]), t = Date.now();
  a.agent.once('wait', () => setTimeout(() => a.agent.abort(), 20));
  await a.agent.send('hi'); a.close();
  assert.ok(Date.now() - t < 3000); assert.equal(a.log.done.aborted, true);
});

test('a reply that breaks off halfway, or is empty, goes to the next model', async () => {
  const a = await setup([[{ text: 'Half an ans', drop: true }], [{ text: 'The whole answer.' }]]);
  await a.agent.send('hi'); a.close();
  assert.equal(a.log.switches[0].partial, true); assert.equal(a.agent.messages.at(-1).content, 'The whole answer.');
  const b = await setup([[{ think: 'hmm' }], [{ text: 'Hello.' }]]);
  await b.agent.send('hi'); b.close();
  assert.equal(b.log.switches[0].reason, 'it gave an empty answer'); assert.equal(b.agent.messages.at(-1).content, 'Hello.');
});

test('an answer that hits the length limit is carried on', async () => {
  const a = await setup([[{ text: 'One, two,', finish: 'length' }, { text: ' three.' }]]);
  await a.agent.send('count'); a.close();
  assert.equal(a.log.text, 'One, two, three.');
  assert.equal(a.agent.messages.filter((m) => m.auto).length, 1);
});

test('a conversation too long for a model is shortened, and the task is kept', async () => {
  const tool = (i) => ({ tool: { id: 'c' + i, name: 'read_file', args: { path: `f${i}.txt` } } }), files = {};
  for (let i = 0; i < 9; i++) files[`f${i}.txt`] = `${i} `.repeat(6000);
  const a = await setup([[...Array.from({ length: 9 }, (_, i) => tool(i)), { status: 400, body: '{"error":"maximum context length is 8192 tokens"}' }, { text: 'Done.' }]], files);
  await a.agent.send('read them all'); const seen = a.fakes[0].seen; a.close();
  assert.deepEqual(a.log.errors, []); assert.match(a.log.text, /Done/);
  const [big, small] = seen.slice(-2);
  assert.ok(JSON.stringify(small.messages).length < JSON.stringify(big.messages).length * 0.7);
  assert.ok(small.messages.some((m) => m.role === 'user' && m.content.includes('read them all')));
  const calls = new Set(small.messages.flatMap((m) => (m.tool_calls || []).map((c) => c.id)));
  for (const m of small.messages) if (m.role === 'tool') assert.ok(calls.has(m.tool_call_id));
});

test('a model going in circles is replaced', async () => {
  const same = Array.from({ length: 5 }, (_, i) => ({ tool: { id: 'c' + i, name: 'read_file', args: { path: 'a.txt' } } }));
  const a = await setup([same, [{ text: 'Fresh eyes.' }]], { 'a.txt': 'x' });
  await a.agent.send('go'); a.close();
  assert.match(a.log.switches[0].reason, /repeating/); assert.match(a.log.text, /Fresh eyes/);
});

test('a cut-off tool call runs nothing and is stored as valid JSON', async () => {
  const a = await setup([[{ tool: { name: 'write_file', raw: '{"path":"a.txt","content":"half' }, finish: 'length' }, { text: 'Sorry.' }]]);
  await a.agent.send('go'); a.close();
  assert.equal(fs.existsSync(path.join(a.dir, 'a.txt')), false); assert.match(a.log.tools[0].result, /smaller pieces/);
  for (const m of a.agent.messages) for (const c of m.tool_calls || []) JSON.parse(c.function.arguments);
});

test('one undo puts back every file an answer changed, unless a file changed since', async () => {
  const script = () => [[{ tool: { name: 'edit_file', args: { path: 'a.txt', old_string: 'two', new_string: 'TWO' } } }, { tool: { name: 'write_file', args: { path: 'new.txt', content: 'n' } } }, { text: 'ok' }]];
  const a = await setup(script(), { 'a.txt': 'one two\r\n' });
  await a.agent.send('go'); a.close();
  assert.deepEqual(a.log.done.changed.sort(), ['a.txt', 'new.txt']); assert.equal(a.read('a.txt'), 'one TWO\r\n');
  assert.deepEqual(a.agent.undoTurn(a.log.done.turn).kept, []);
  assert.equal(a.read('a.txt'), 'one two\r\n'); assert.equal(fs.existsSync(path.join(a.dir, 'new.txt')), false);
  assert.throws(() => a.agent.undoTurn(), /Nothing to undo/);
  const b = await setup(script(), { 'a.txt': 'one two' });
  await b.agent.send('go'); b.close(); fs.writeFileSync(path.join(b.dir, 'a.txt'), 'mine');
  assert.deepEqual(b.agent.undoTurn().kept, ['a.txt']); assert.equal(b.read('a.txt'), 'mine');
});

test('the question before replacing a file carries what it holds now, and stays open for a new window', async () => {
  const a = await setup([[{ tool: { name: 'write_file', args: { path: 'a.txt', content: 'new' } } }, { text: 'ok' }]], { 'a.txt': 'old' }, 'ask');
  let ask; a.agent.on('permission', (p) => { ask = p; assert.equal(a.agent.asking.size, 1); setTimeout(() => a.agent.answer(p.id, 'yes'), 10); });
  await a.agent.send('go'); a.close();
  assert.equal(ask.old, 'old'); assert.equal(a.agent.asking.size, 0); assert.equal(a.read('a.txt'), 'new');
});

test('a file someone else changed after it was read is not replaced', async () => {
  const a = await setup([[{ tool: { name: 'read_file', args: { path: 'a.txt' } } }, { tool: { id: 'c2', name: 'write_file', args: { path: 'a.txt', content: 'mine' } } }, { text: 'ok' }]], { 'a.txt': 'old' });
  a.agent.on('tool_done', (t) => { if (t.name === 'read_file') setImmediate(() => { fs.writeFileSync(path.join(a.dir, 'a.txt'), 'theirs'); fs.utimesSync(path.join(a.dir, 'a.txt'), 1, 1); }); });
  await a.agent.send('go'); a.close();
  assert.equal(a.read('a.txt'), 'theirs'); assert.match(a.log.tools[1].result, /changed by someone else/);
});

test('the chat is saved while it runs, and a chat cut off in a tool call is mended', async () => {
  const a = await setup([[{ tool: { name: 'read_file', args: { path: 'a.txt' } } }, { text: 'ok' }]], { 'a.txt': 'x' }); let saved;
  a.agent.on('tool_done', () => { saved = loadSession(a.agent.id); });
  await a.agent.send('remember me'); a.close();
  assert.equal(saved.messages[0].content, 'remember me'); assert.equal(saved.mode, 'auto');
  const m = mended([{ role: 'user', content: 'x' }, { role: 'assistant', content: '', tool_calls: [{ id: '1' }, { id: '2' }] }, { role: 'tool', tool_call_id: '1', content: 'fine' }]);
  assert.deepEqual(m.slice(2).map((x) => x.tool_call_id), ['1', '2']); assert.match(m[3].content, /Interrupted/);
});

test('edits survive small copying mistakes, but never guess between two places', () => {
  const src = 'function a() {\n    return 1;\n}\nfunction b() {\n    return 2;   \n}\n';
  const go = (o, w) => { const e = fitEdit(src, { path: 'x.js', old_string: o, new_string: w }); assert.equal(src.split(e.old_string).length, 2); return src.replace(e.old_string, () => e.new_string); };
  assert.match(go('    2      return 1;', '    2      return 9;'), /^function a\(\) \{\n    return 9;\n/);
  assert.match(go('    return 2;\n}', '    return 8;\n}'), /    return 8;\n\}\n$/);
  assert.match(go('function a() {\n  return 1;\n}', 'function a() {\n  return 7;\n}'), /return 7;/);
  assert.throws(() => fitEdit(src, { path: 'x.js', old_string: '}\nfunction c() {\n  return 2', new_string: '' }), /closest lines[\s\S]*function b/);
  assert.throws(() => fitEdit('a \nb\na\nb', { path: 'x', old_string: 'a\nb\n', new_string: '' }), /2 times/);
});

test('long output keeps its end, and a server in the background does not hold the command up', { timeout: 90_000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdt-sh-')), ctx = { cwd: dir, env: process.env, resolve: (p) => path.join(dir, p) };
  fs.writeFileSync(path.join(dir, 'big.js'), 'console.log("start"); console.log("x".repeat(60000)); console.log("THE END")');
  fs.writeFileSync(path.join(dir, 'stay.js'), 'setTimeout(() => {}, 40_000)');
  const out = await TOOLS.shell.run({ command: 'node big.js' }, ctx);
  assert.match(out, /^start/); assert.match(out, /THE END\s+\[exit code 0\]$/);
  if (process.platform === 'win32' && !/bash/.test((await import('../src/tools.js')).SHELL.name)) return;
  const t = Date.now(), bg = await TOOLS.shell.run({ command: 'node stay.js & echo up' }, ctx);
  assert.ok(Date.now() - t < 35_000); assert.match(bg, /up/); assert.match(bg, /still running/);
});
