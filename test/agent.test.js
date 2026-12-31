import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fakeProvider } from './fake.js';

process.env.CONDUIT_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'cdt-home-'));
// Loaded after the line above, so tests never write into the real settings folder.
const { PROVIDERS } = await import('../src/providers.js');
const { Agent } = await import('../src/agent.js');
const { textToolCalls } = await import('../src/llm.js');

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sy-proj-'));
  fs.writeFileSync(path.join(dir, 'calc.py'), 'def add(a, b):\n    return a - b\n');
  return dir;
}

// Point two keyless test providers at fake servers.
function useFakes(a, b) {
  PROVIDERS.push({ id: 'fakeA', name: 'Fake A', baseURL: a.url, keyless: true, models: ['fake-model'] });
  PROVIDERS.push({ id: 'fakeB', name: 'Fake B', baseURL: b.url, keyless: true, models: ['fake-model'] });
}

function run(agent, text) {
  const log = { text: '', tools: [], switches: [], errors: [] };
  agent.on('text', (d) => (log.text += d));
  agent.on('tool_done', (t) => log.tools.push(t));
  agent.on('switch', (s) => log.switches.push(s));
  agent.on('error', (e) => log.errors.push(e.message));
  return agent.send(text).then(() => log);
}

test('reads, edits, and falls back to the next provider on a rate limit', async () => {
  const a = await fakeProvider([{ status: 429 }]);
  const b = await fakeProvider([
    { tool: { name: 'read_file', args: { path: 'calc.py' } } },
    { tool: { name: 'edit_file', args: { path: 'calc.py', old_string: 'a - b', new_string: 'a + b' } } },
    { text: 'Fixed add: it subtracted instead of adding.' },
  ]);
  useFakes(a, b);
  const dir = project();
  const agent = new Agent({ cwd: dir, cfg: {}, mode: 'auto', route: [{ provider: 'fakeA', model: 'fake-model' }, { provider: 'fakeB', model: 'fake-model' }] });
  const log = await run(agent, 'fix calc.py');
  assert.deepEqual(log.errors, []);
  assert.equal(log.switches.length, 1);
  assert.equal(log.switches[0].reason, 'rate limit');
  assert.equal(fs.readFileSync(path.join(dir, 'calc.py'), 'utf8'), 'def add(a, b):\n    return a + b\n');
  assert.match(log.text, /Fixed add/);
  assert.equal(b.seen[1].messages.at(-1).role, 'tool');
  a.close(); b.close();
});

test('asks before writing in ask mode, and respects a no', async () => {
  const b = await fakeProvider([
    { tool: { name: 'write_file', args: { path: 'new.txt', content: 'hi' } } },
    { text: 'Okay, I will not write it.' },
  ]);
  PROVIDERS.push({ id: 'fakeC', name: 'Fake C', baseURL: b.url, keyless: true, models: ['m'] });
  const dir = project();
  const agent = new Agent({ cwd: dir, cfg: {}, mode: 'ask', route: [{ provider: 'fakeC', model: 'm' }] });
  const asked = [];
  agent.on('permission', (p) => { asked.push(p); agent.answer(p.id, 'no'); });
  const log = await run(agent, 'make a file');
  assert.equal(asked.length, 1);
  assert.equal(asked[0].tool, 'write_file');
  assert.equal(fs.existsSync(path.join(dir, 'new.txt')), false);
  assert.equal(log.tools[0].ok, false);
  b.close();
});

test('plan mode never offers write tools', async () => {
  const b = await fakeProvider([{ text: 'Plan: 1. change add.' }]);
  PROVIDERS.push({ id: 'fakeD', name: 'Fake D', baseURL: b.url, keyless: true, models: ['m'] });
  const agent = new Agent({ cwd: project(), cfg: {}, mode: 'plan', route: [{ provider: 'fakeD', model: 'm' }] });
  await run(agent, 'plan it');
  const names = b.seen[0].tools.map((t) => t.function.name);
  assert.ok(names.includes('read_file'));
  assert.ok(!names.includes('write_file') && !names.includes('shell'));
  b.close();
});

test('tool calls written as text by small models are understood, prose is kept', async () => {
  const names = ['read_file', 'edit_file'];
  assert.equal(textToolCalls('{"name": "read_file", "arguments": {"path": "a"}}', names).length, 1);
  assert.equal(textToolCalls('<tool_call>{"name":"read_file","arguments":{"path":"a"}}</tool_call>', names).length, 1);
  assert.equal(textToolCalls('{"name": "rm_rf", "arguments": {}}', names).length, 0);
  assert.equal(textToolCalls('Here is JSON: {"a":1}', names).length, 0);

  const b = await fakeProvider([
    { text: 'I will fix it now.\n\n{"name": "edit_file", "arguments": {"path": "calc.py", "old_string": "a - b", "new_string": "a + b"}}' },
    { text: 'Done.' },
  ]);
  PROVIDERS.push({ id: 'fakeE', name: 'Fake E', baseURL: b.url, keyless: true, models: ['m'] });
  const dir = project();
  const agent = new Agent({ cwd: dir, cfg: {}, mode: 'auto', route: [{ provider: 'fakeE', model: 'm' }] });
  const log = await run(agent, 'fix');
  assert.doesNotMatch(log.text, /"name"/);
  assert.match(log.text, /I will fix it now/);
  assert.match(fs.readFileSync(path.join(dir, 'calc.py'), 'utf8'), /a \+ b/);
  b.close();
});

test('files outside the project always need permission, even in auto mode', async () => {
  const b = await fakeProvider([{ tool: { name: 'read_file', args: { path: '../outside.txt' } } }, { text: 'ok' }]);
  PROVIDERS.push({ id: 'fakeF', name: 'Fake F', baseURL: b.url, keyless: true, models: ['m'] });
  const agent = new Agent({ cwd: project(), cfg: {}, mode: 'auto', route: [{ provider: 'fakeF', model: 'm' }] });
  const asked = [];
  agent.on('permission', (p) => { asked.push(p); agent.answer(p.id, 'no'); });
  await run(agent, 'read outside');
  assert.equal(asked.length, 1);
  assert.equal(asked[0].outside, true);
  b.close();
});

test('helpers run on the helper model and answer back', async () => {
  const main = await fakeProvider([
    { tool: { name: 'task', args: { description: 'find the bug', prompt: 'Look at calc.py and say what is wrong.' } } },
    { text: 'The helper found it.' },
  ]);
  const helper = await fakeProvider([{ text: 'add subtracts.' }]);
  PROVIDERS.push({ id: 'fakeMain', name: 'Main', baseURL: main.url, keyless: true, models: ['m'] });
  PROVIDERS.push({ id: 'fakeHelp', name: 'Helper', baseURL: helper.url, keyless: true, models: ['h'] });
  const agent = new Agent({ cwd: project(), cfg: { helper: [{ provider: 'fakeHelp', model: 'h' }] }, mode: 'auto', route: [{ provider: 'fakeMain', model: 'm' }] });
  const log = await run(agent, 'what is wrong?');
  assert.deepEqual(log.errors, []);
  const t = log.tools.find((x) => x.name === 'task');
  assert.ok(t.ok);
  assert.match(t.result, /fakeHelp\/h/);
  assert.match(t.result, /add subtracts/);
  assert.equal(helper.seen[0].tools.some((x) => x.function.name === 'write_file'), false);
  assert.equal(main.seen[1].messages.at(-1).role, 'tool');
  main.close(); helper.close();
});

test('messages sent to providers carry only standard fields', async () => {
  const b = await fakeProvider([{ text: 'one' }, { text: 'two' }]);
  PROVIDERS.push({ id: 'fakeG', name: 'Fake G', baseURL: b.url, keyless: true, models: ['m'] });
  const agent = new Agent({ cwd: project(), cfg: {}, mode: 'auto', route: [{ provider: 'fakeG', model: 'm' }] });
  agent.messages.push({ role: 'user', content: 'earlier' }, { role: 'assistant', content: 'from an engine', via: { provider: 'opencode', model: 'x' } });
  await run(agent, 'next');
  for (const m of b.seen[0].messages) assert.deepEqual(Object.keys(m).filter((k) => !['role', 'content', 'tool_calls', 'tool_call_id'].includes(k)), []);
  b.close();
});
