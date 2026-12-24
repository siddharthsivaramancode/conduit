// The desktop app's file, search, undo and git actions, through the same server the window talks to.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

process.env.CONDUIT_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'cdt-ws-home-'));
process.env.CONDUIT_NO_BROWSER = '1';
const { startApp } = await import('../src/server.js');
const { saveSession, loadSession } = await import('../src/config.js');

// The project sits inside a bigger repository, because git counts paths from the top of that one.
const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'cdt-ws-')), project = path.join(repo, 'app');
const at = (p) => path.join(project, p), read = (p) => fs.readFileSync(at(p), 'utf8'), has = (p) => fs.existsSync(at(p));
const write = (p, t) => { fs.mkdirSync(path.dirname(at(p)), { recursive: true }); fs.writeFileSync(at(p), t); };
fs.mkdirSync(project);
const app = await startApp({ cwd: project, open: false, quiet: true });
after(() => app.close());
const call = async (p, body) => {
  const r = await fetch(`http://127.0.0.1:${app.port}${p}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-conduit-token': app.token }, body: body && JSON.stringify(body) });
  const j = await r.json(); if (!r.ok) throw new Error(j.error || String(r.status)); return j;
};

test('files: delete many and undo, folders included', async () => {
  write('a.txt', 'a'); write('dir/b.txt', 'b'); write('dir/c.txt', 'c');
  const r = await call('/api/file/delete', { paths: ['a.txt', 'dir', 'dir/b.txt'] });
  assert.equal(r.count, 2); assert.ok(!has('a.txt') && !has('dir'));
  write('a.txt', 'newer');
  await call('/api/undo', { id: r.undo });
  assert.equal(read('a.txt'), 'a'); assert.equal(read('dir/c.txt'), 'c');
  await assert.rejects(call('/api/undo', { id: r.undo }), /Nothing to undo/);
  for (const id of ['../../x', '', null, 'a-' + '0'.repeat(12)]) await assert.rejects(call('/api/undo', { id }), /Nothing to undo/);
});

test('files: the project folder and the inside of .git cannot be deleted, moved or created', async () => {
  for (const p of ['.', '', '.git', '.git/config', 'x/.GIT/hooks']) {
    await assert.rejects(call('/api/file/delete', { paths: [p] })); await assert.rejects(call('/api/file/new', { path: p })); await assert.rejects(call('/api/file/move', { from: p, to: 'z' }));
  }
  for (const paths of [undefined, [], 'a.txt', [null]]) await assert.rejects(call('/api/file/delete', { paths }));
});

test('files: new and rename never replace something', async () => {
  await call('/api/file/new', { path: 'n/one.js' }); assert.equal(read('n/one.js'), '');
  write('two.js', '2');
  await assert.rejects(call('/api/file/new', { path: 'two.js' }), /already taken/);
  await assert.rejects(call('/api/file/move', { from: 'n/one.js', to: 'two.js' }), /already taken/);
  await call('/api/file/move', { from: 'two.js', to: 'Two.js' }); assert.ok(fs.readdirSync(project).includes('Two.js'));
});

test('files: a save is refused when someone else saved first', async () => {
  write('s.txt', 'one'); const f = await call('/api/file?path=s.txt');
  write('s.txt', 'from the agent');
  await assert.rejects(call('/api/file/save', { path: 's.txt', text: 'mine', rev: f.rev }), /changed on disk/);
  const again = await call('/api/file?path=s.txt'); await call('/api/file/save', { path: 's.txt', text: 'mine', rev: again.rev });
  assert.equal(read('s.txt'), 'mine');
  fs.writeFileSync(at('latin.txt'), Buffer.from([0x63, 0xe9])); assert.equal((await call('/api/file?path=latin.txt')).readOnly, true);
});

test('chats: delete many and undo', async () => {
  const ids = ['w-1', 'w-2', 'w-3'];
  for (const id of ids) saveSession({ id, cwd: project, title: id, updated: Date.now(), messages: [{ role: 'user', content: 'hi' }], usage: {} });
  const r = await call('/api/chat/delete', { ids: [...ids, '../../config', 'nope'] });
  assert.equal(r.count, 3); assert.ok(ids.every((id) => !loadSession(id)));
  assert.equal((await call('/api/undo', { id: r.undo })).count, 3); assert.equal(loadSession('w-2').title, 'w-2');
});

test('search: plain words by default, and secret files are left out', async () => {
  write('q.js', 'const x = f(a.b);\n'); write('.env', 'f(a.b)=1');
  assert.deepEqual((await call('/api/search', { q: 'f(a.b' })).hits, [{ path: 'q.js', line: 1, text: 'const x = f(a.b);' }]);
  assert.ok((await call('/api/filelist')).files.includes('q.js'));
});

test('git: discard many and undo, with new folders, renames and staged files', async () => {
  const g = (...a) => spawnSync('git', ['-c', 'user.name=x', '-c', 'user.email=a@b.c', '-c', 'core.autocrlf=false', ...a], { cwd: project, encoding: 'utf8' });
  if (g('init', repo).status !== 0) return;
  g('config', 'core.autocrlf', 'false');
  write('keep.txt', 'k\n'); write('m.txt', 'old\n'); write('gone.txt', 'g\n'); write('from.txt', 'a line to follow\n'); write('[id].js', 'x\n');
  fs.writeFileSync(path.join(repo, 'm.txt'), 'outer\n'); g('add', '-A', repo); g('commit', '-m', 'x');
  write('m.txt', 'new\n'); fs.rmSync(at('gone.txt')); write('fresh/deep/f.txt', 'f\n'); g('mv', 'from.txt', 'to.txt'); write('added.txt', 's\n'); g('add', 'added.txt'); write('[id].js', 'y\n');
  fs.writeFileSync(path.join(repo, 'm.txt'), 'outer changed\n');
  const list = (await call('/api/git')).files; const paths = list.map((f) => f.path).sort();
  assert.deepEqual(paths, ['[id].js', 'added.txt', 'fresh/deep/f.txt', 'gone.txt', 'm.txt', 'to.txt']);
  const r = await call('/api/git/discard', { paths });
  assert.deepEqual((await call('/api/git')).files, []);
  assert.equal(read('m.txt'), 'old\n'); assert.ok(has('gone.txt') && has('from.txt') && !has('to.txt') && !has('added.txt') && !has('fresh/deep/f.txt'));
  assert.equal(fs.readFileSync(path.join(repo, 'm.txt'), 'utf8'), 'outer changed\n');
  await call('/api/undo', { id: r.undo });
  assert.equal(read('m.txt'), 'new\n'); assert.equal(read('fresh/deep/f.txt'), 'f\n'); assert.equal(read('added.txt'), 's\n');
  await assert.rejects(call('/api/git/discard', { paths: ['keep.txt'] }), /no changes/); assert.ok(has('keep.txt'));
});

test('terminal: one command at a time, and stop ends it', async () => {
  await call('/api/term/run', { command: 'node -e "setInterval(()=>{},1000)"' });
  await assert.rejects(call('/api/term/run', { command: 'echo hi' }), /already running/);
  await call('/api/term/stop', {});
  for (let i = 0; i < 50; i++) { try { await call('/api/term/run', { command: 'echo hi' }); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  assert.fail('the command did not stop');
});

test('the map lists real project files and how they are connected', async () => {
  const { projectMap } = await import('../src/search.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'conduit-map-'));
  const put = (f, s) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), s); };
  put('src/a.js', "import { b } from './lib/b.js';\nimport fs from 'node:fs';"); put('src/lib/b.js', 'export const b = 1;'); put('index.html', '<script src="src/a.js"></script>');
  put('.cache-tool/junk.js', 'x'); put('node_modules/p/i.js', 'x'); put('.env', "from './src/a.js'");
  const m = projectMap(dir);
  assert.ok(!m.files.some((f) => /junk|node_modules/.test(f)));
  assert.deepEqual(m.links.sort(), [['index.html', 'src/a.js'], ['src/a.js', 'src/lib/b.js']]);
  assert.deepEqual(projectMap(dir, ['src/a.js', 'gone.js', '../outside.js', '']).files, ['src/a.js']);
});

test('the landing page only names files that exist', () => {
  const root = new URL('../', import.meta.url), text = fs.readFileSync(new URL('site/site.js', root), 'utf8');
  for (const f of new Set(text.match(/(?<=')\+?(src|ui|test)\/[\w./-]+\.js(?=')/g))) assert.ok(fs.existsSync(new URL(f.replace('+', ''), root)), f);
});
