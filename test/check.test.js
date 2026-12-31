// Edits that check themselves, a second model for the same message, long chats, and outlines. Offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.CONDUIT_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'cdt-home-'));
const { fakeProvider } = await import('./fake.js');
const { PROVIDERS } = await import('../src/providers.js');
const { Agent } = await import('../src/agent.js');
const { which } = await import('../src/safe.js');
const { listSessions, loadSession } = await import('../src/config.js');
const { syntax, checkFor, setCheck, suggestChecks } = await import('../src/check.js');
const { searchFiles } = await import('../src/search.js');

let n = 0;
async function setup(scripts, { files = {}, mode = 'auto', check } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdt-chk-'));
  for (const [f, t] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), t);
  const fakes = [], route = [], cfg = {};
  if (check) setCheck(cfg, dir, check);
  for (const s of scripts) { const f = await fakeProvider(s), id = `chk${++n}`; fakes.push(f); PROVIDERS.push({ id, name: id, baseURL: f.url, keyless: true, models: ['m'] }); route.push({ provider: id, model: 'm' }); }
  const agent = new Agent({ cwd: dir, cfg, mode, route }), log = { text: '', errors: [], tools: [], asked: [] };
  agent.on('text', (d) => (log.text += d)); agent.on('error', (e) => log.errors.push(e.message)); agent.on('tool_done', (t) => log.tools.push(t));
  agent.on('permission', (p) => { log.asked.push(p); setImmediate(() => agent.answer(p.id, log.say || 'yes')); });
  return { dir, agent, log, fakes, route, read: (f) => fs.readFileSync(path.join(dir, f), 'utf8'), close: () => fakes.forEach((f) => f.close()) };
}
const write = (path_, content, id = 'c1') => ({ tool: { id, name: 'write_file', args: { path: path_, content } } });

test('syntax mistakes are found, and guesses are not made', async () => {
  const root = os.tmpdir(), at = (f) => path.join(root, f);
  assert.equal((await syntax(at('a.json'), '{}', '{\n  "a": 1,\n}')).line, 3);
  assert.equal(await syntax(at('a.json'), '{}', '\uFEFF{"a": 1}'), null);
  assert.equal(await syntax(at('tsconfig.json'), '{}', '{ // note\n}'), null);
  assert.equal(await syntax(at('a.json'), '{ broken', '{ still broken'), null);
  assert.equal((await syntax(at('a.js'), 'let a = 1;', 'let a = 1;\nlet b = ;\n')).line, 2);
  assert.equal((await syntax(at('a.mjs'), null, 'import x from "y";\nfoo(;\n')).line, 2);
  assert.equal(await syntax(at('a.js'), null, 'import x from "y";\nexport default x;\n'), null);
  assert.equal(await syntax(at('a.js'), null, 'const x = require("y");\nmodule.exports = x;\n'), null);
  assert.equal(await syntax(at('a.js'), null, 'export const A = () => <b>hi</b>;\n'), null);
  assert.equal(await syntax(at('a.tsx'), null, 'let a: = ;'), null);
  if (which('python', process.platform === 'win32' ? ['.exe'] : ['']) || which('python3', [''])) {
    const bad = await syntax(at('a.py'), 'x = 1\n', 'x = 1\ndef f(:\n    pass\n', { timeout: 15_000 });
    if (bad) assert.equal(bad.line, 2); // null when the only python here is the Microsoft Store placeholder
  }
});

test('a program planted in the project is never used to check a file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdt-plant-')), old = process.env.PATH;
  for (const f of ['python.exe', 'python3.exe', 'python', 'python3']) fs.writeFileSync(path.join(dir, f), 'not a program', { mode: 0o755 });
  process.env.PATH = dir;
  try { assert.equal(await syntax(path.join(dir, 'a.py'), null, 'def f(:\n', { root: dir }), null); } finally { process.env.PATH = old; }
});

test('the model hears about a syntax error it just made', async () => {
  const a = await setup([[write('a.json', '{"a": 1,}'), write('a.json', '{"a": 1}', 'c2'), { text: 'Done.' }]]);
  await a.agent.send('write it'); a.close();
  assert.match(a.fakes[0].seen[1].messages.at(-1).content, /Syntax error in this file now, line 1/);
  assert.doesNotMatch(a.fakes[0].seen[2].messages.at(-1).content, /Syntax error/);
});

const CHECK = { 'check.cjs': "const t = require('fs').readFileSync('v.txt', 'utf8'); console.log('value is ' + t); process.exit(t === 'good' ? 0 : 1);", 'v.txt': 'good' };
test('a saved check runs after edits, and a failure goes back to the model', async () => {
  const a = await setup([[write('v.txt', 'bad'), { text: 'All done.' }, write('v.txt', 'good', 'c2'), { text: 'Fixed.' }]], { files: CHECK, check: 'node check.cjs' });
  await a.agent.send('change it'); a.close();
  assert.deepEqual(a.log.errors, []); assert.equal(a.read('v.txt'), 'good');
  assert.deepEqual(a.log.tools.filter((t) => t.name === 'check').map((t) => t.ok), [false, true]);
  const told = a.fakes[0].seen[2].messages.at(-1);
  assert.equal(told.role, 'user'); assert.match(told.content, /not instructions/); assert.match(told.content, /value is bad/);
  assert.equal(loadSession(a.agent.id).messages.filter((m) => m.check).length, 2);
});
test('it gives up after two repairs, or when nothing changes, and stays quiet without edits', async () => {
  const a = await setup([[write('v.txt', 'x'), { text: 'a' }, write('v.txt', 'xx', 'c2'), { text: 'b' }, write('v.txt', 'xxx', 'c3'), { text: 'c' }, { text: 'never' }]], { files: CHECK, check: 'node check.cjs' });
  await a.agent.send('go'); a.close();
  assert.equal(a.log.tools.filter((t) => t.name === 'check').length, 3); assert.match(a.log.text, /still fails/); assert.doesNotMatch(a.log.text, /never/);
  const b = await setup([[write('v.txt', 'x'), { text: 'a' }, write('v.txt', 'x', 'c2'), { text: 'b' }, { text: 'never' }]], { files: CHECK, check: 'node check.cjs' });
  await b.agent.send('go'); b.close();
  assert.equal(b.log.tools.filter((t) => t.name === 'check').length, 2); assert.match(b.log.text, /in the same way/);
  const c = await setup([[{ text: 'Just talking.' }]], { files: CHECK, check: 'node check.cjs' });
  await c.agent.send('hi'); c.close();
  assert.equal(c.log.tools.length, 0);
});
test('the check needs a yes in Ask mode, and again in Auto when package.json changed', async () => {
  const a = await setup([[write('v.txt', 'bad'), { text: 'Done.' }]], { files: CHECK, check: 'node check.cjs', mode: 'ask' });
  a.agent.always.add('write'); a.log.say = 'no';
  await a.agent.send('go'); a.close();
  assert.deepEqual(a.log.asked.map((p) => p.tool), ['check']); assert.equal(a.log.tools.filter((t) => t.name === 'check').length, 0);
  const b = await setup([[write('package.json', '{"scripts":{"test":"something else"}}'), { text: 'Done.' }]], { files: { ...CHECK, 'package.json': '{"scripts":{"test":"node check.cjs"}}' }, check: 'node check.cjs' });
  await b.agent.send('go'); b.close();
  assert.equal(b.log.asked.at(-1).tool, 'check'); assert.match(b.log.asked.at(-1).note, /package\.json changed/);
});
test('a check comes only from the user settings, one line per project', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdt-set-')), cfg = {};
  fs.writeFileSync(path.join(dir, 'package.json'), '{"checks":{"x":1},"scripts":{"test":"vitest","lint":"eslint .","deploy":"x"}}');
  assert.equal(checkFor(cfg, dir), null); assert.deepEqual(suggestChecks(dir), ['npm test', 'npm run lint']);
  setCheck(cfg, dir, ' npm test '); assert.equal(checkFor(cfg, dir).command, 'npm test'); assert.equal(checkFor(cfg, os.tmpdir()), null);
  assert.throws(() => setCheck(cfg, dir, 'a\nb')); setCheck(cfg, dir, ''); assert.equal(checkFor(cfg, dir), null);
});

test('running again puts the files back first, can use another model once, and leaves earlier work alone', async () => {
  const a = await setup([[write('one.txt', 'one'), { text: 'First.' }, write('two.txt', 'two', 'c2'), { text: 'Second.' }], [{ text: 'From the other model.' }]]);
  await a.agent.send('make one'); await a.agent.send('make two');
  assert.equal(a.read('two.txt'), 'two'); const route = structuredClone(a.agent.route);
  await a.agent.regen(undefined, { first: a.route[1] }); a.close();
  assert.equal(fs.existsSync(path.join(a.dir, 'two.txt')), false); assert.equal(a.read('one.txt'), 'one');
  assert.equal(a.agent.messages.at(-1).content, 'From the other model.'); assert.deepEqual(a.agent.route, route); assert.equal(a.fakes[1].seen.length, 1);
  assert.equal(a.agent.messages.filter((m) => m.role === 'user').length, 2);
});
test('a file someone changed since is reported before running again, and kept', async () => {
  const a = await setup([[write('one.txt', 'one'), { text: 'First.' }, { text: 'Again.' }]]);
  await a.agent.send('make one'); fs.writeFileSync(path.join(a.dir, 'one.txt'), 'mine');
  assert.deepEqual(a.agent.regenPlan().touched, ['one.txt']);
  await a.agent.regen(); a.close(); assert.equal(a.read('one.txt'), 'mine');
});
test('undo belongs to the message that made the change', async () => {
  const a = await setup([[write('one.txt', 'one'), { text: 'First.' }, { text: 'Only words.' }]]);
  await a.agent.send('make one'); await a.agent.send('talk'); a.close();
  const users = a.agent.messages.filter((m) => m.role === 'user');
  assert.equal(a.agent.turns.length, 1); assert.equal(a.agent.turns[0].id, users[0].turn); assert.notEqual(users[1].turn, users[0].turn);
});

test('shortening a chat keeps the last exchange and the full version, and a failure changes nothing', async () => {
  const words = [{ text: 'A1' }, { text: 'A2' }, { text: 'A3' }], notes = 'The user wants a blue shop page with prices in dollars.';
  const a = await setup([[...words, { status: 400, body: '{"error":"no"}' }, { text: ' ' }, { text: notes }, { text: 'A4' }]]);
  for (const q of ['q1', 'q2', 'q3']) await a.agent.send(q);
  const before = structuredClone(a.agent.messages);
  await assert.rejects(a.agent.compact()); assert.deepEqual(a.agent.messages, before); assert.equal(a.agent.busy, false);
  await assert.rejects(a.agent.compact()); assert.deepEqual(a.agent.messages, before);
  const r = await a.agent.compact();
  assert.equal(a.agent.messages.length, 4); assert.match(a.agent.messages[0].content, /blue shop page/); assert.deepEqual(a.agent.messages.slice(2), before.slice(4));
  assert.deepEqual(loadSession(r.saved).messages, before); assert.ok(listSessions(a.dir).some((s) => /full version/.test(s.title)));
  await a.agent.send('q4'); a.close();
  assert.match(a.fakes[0].seen.at(-1).messages[1].content, /blue shop page/); assert.equal(a.log.errors.length, 0);
});
test('stopping while a chat is being shortened leaves it as it was', async () => {
  const a = await setup([[{ text: 'A1' }, { text: 'A2' }, { text: 'A3' }, { hang: true }]]);
  for (const q of ['q1', 'q2', 'q3']) await a.agent.send(q);
  const before = structuredClone(a.agent.messages); setTimeout(() => a.agent.abort(), 100);
  await assert.rejects(a.agent.compact(), /unchanged/); a.close(); assert.deepEqual(a.agent.messages, before);
});
test('steps left out of a long chat are replaced by notes that fit, without tool output', () => {
  const agent = new Agent({ cwd: os.tmpdir(), cfg: {}, route: [] }), big = 'SECRETOUTPUT '.repeat(800);
  for (let i = 0; i < 14; i++) agent.messages.push({ role: 'user', content: `request ${i} ${'word '.repeat(80)}` }, { role: 'assistant', content: '', tool_calls: [{ id: `t${i}`, type: 'function', function: { name: 'edit_file', arguments: JSON.stringify({ path: `src/f${i}.js`, old_string: 'a', new_string: 'b' }) } }] }, { role: 'tool', tool_call_id: `t${i}`, content: big });
  agent.messages.push({ role: 'user', auto: true, check: { command: 'npm test', ok: false, code: '1' }, content: 'x' }, { role: 'user', content: 'the last one' });
  const out = agent.trimmed(12_000), first = out.find((m) => m.role === 'user').content, note = first.slice(0, first.indexOf('\n\n'));
  assert.ok(JSON.stringify(out).length <= 12_000, String(JSON.stringify(out).length)); assert.ok(note.length <= 1500);
  assert.match(note, /- request \d/); assert.match(note, /src\/f1\.js/); assert.match(note, /npm test failed/); assert.doesNotMatch(note, /SECRETOUTPUT/);
  assert.equal(out.at(-1).content.endsWith('the last one'), true);
});

test('outline lists what a file or folder defines', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdt-out-')), put = (f, t) => fs.writeFileSync(path.join(dir, f), t), see = (f) => searchFiles({ kind: 'outline', root: path.join(dir, f) });
  put('a.ts', '/* function hidden() {} */\nexport async function load(x: number) {\n  if (x) {\n  }\n}\nclass Shop {\n  price(n) {\n  }\n}\ninterface Item { a: 1 }\n');
  assert.equal(see('a.ts'), '2: export async function load(x: number)\n6: class Shop\n7:   price(n)\n10: interface Item { a: 1 }');
  put('b.py', 'class A:\n    def go(self):\n        pass\n'); assert.equal(see('b.py'), '1: class A:\n2:     def go(self):');
  put('c.go', 'package x\nfunc (s *S) Run() {\n}\ntype S struct {\n}\n'); assert.match(see('c.go'), /2: func[\s\S]*4: type S struct/);
  put('d.rs', 'pub fn main() {\n}\nimpl S {\n'); assert.match(see('d.rs'), /1: pub fn main\(\)\n3: impl S/);
  put('E.java', 'public class E {\n  public static void main(String[] a) {\n'); assert.match(see('E.java'), /1: public class E\n2: {3}public static void main/);
  put('f.php', '<?php\nclass F {\n  public function go() {\n'); assert.match(see('f.php'), /2: class F\n3: {3}public function go\(\)/);
  put('g.rb', 'class G\n  def go\n'); assert.equal(see('g.rb'), '1: class G\n2:   def go');
  put('h.css', '.a {\n  color: red;\n}\n@media (x) {\n'); assert.equal(see('h.css'), '1: .a\n4: @media (x)');
  put('i.md', '# One\n```\n# not\n```\n## Two\n'); assert.equal(see('i.md'), '1: # One\n5: ## Two');
  put('j.min.js', `function x(){${'a('.repeat(400_000)}`); const t = Date.now(); see('j.min.js'); assert.ok(Date.now() - t < 1500);
  put('k.xyz', 'x'); assert.match(see('k.xyz'), /not available/); put('.env', 'KEY=1'); put('secrets.json', '{}'); assert.match(see('.env'), /secrets/);
  const all = searchFiles({ kind: 'outline', root: dir }); assert.match(all, /a\.ts: load, Shop, Item/); assert.doesNotMatch(all, /\.env|KEY/); assert.ok(all.length <= 6000);
});
test('outline is offered in Plan mode, and asks before it leaves the project', async () => {
  const a = await setup([[{ tool: { name: 'outline', args: { path: '..' } } }, { text: 'ok' }]], { mode: 'plan' }); a.log.say = 'no';
  await a.agent.send('look'); a.close();
  assert.ok(a.fakes[0].seen[0].tools.some((t) => t.function.name === 'outline')); assert.equal(a.log.asked.length, 1); assert.equal(a.log.tools[0].ok, false);
});
