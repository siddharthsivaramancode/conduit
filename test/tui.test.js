// The full-screen terminal app, driven through a pretend keyboard and screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';

process.env.CONDUIT_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'cdt-home-'));
process.env.CONDUIT_NO_BROWSER = '1';
const { fakeProvider } = await import('./fake.js');
const { byId } = await import('../src/providers.js');
const { saveConfig } = await import('../src/config.js');
const { tui } = await import('../src/tui/app.js');
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

test('keys from a sentence still being typed do not approve a request, and cut content is announced', async (t) => {
  const f = await fakeProvider([{ tool: { name: 'write_file', args: { path: 'new.txt', content: 'line\n'.repeat(30) } } }, { text: 'finished' }]);
  Object.assign(byId('groq'), { baseURL: f.url, keyless: true });
  saveConfig({ route: [{ provider: 'groq', model: 'm' }], mode: 'ask' });
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'cdt-tui-')), file = path.join(cwd, 'new.txt');
  const stdin = new PassThrough(), stdout = new PassThrough();
  Object.assign(stdin, { isTTY: true, setRawMode() {} }); Object.assign(stdout, { isTTY: true, columns: 100, rows: 40 });
  let screen = ''; stdout.on('data', (d) => { screen += d; });
  t.mock.method(process, 'exit', () => {});
  tui({ cwd, stdin, stdout, mode: 'ask' });
  await wait(500);
  for (const ch of 'go') stdin.write(ch);
  await wait(50); stdin.write('\r');
  for (let i = 0; i < 100 && !screen.includes('Permission required'); i++) await wait(50);
  assert.match(screen, /Permission required/);
  assert.match(screen, /23 more lines not shown here/);
  for (const ch of 'yay 1\r') { stdin.write(ch); await wait(40); }
  await wait(200);
  assert.equal(fs.existsSync(file), false, 'typing must not approve');
  await wait(700); stdin.write('y');
  for (let i = 0; i < 60 && !fs.existsSync(file); i++) await wait(50);
  assert.equal(fs.existsSync(file), true, 'a deliberate key still works');
  f.close();
});
