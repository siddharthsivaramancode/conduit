import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';

test('inline mode streams an answer in normal scrollback and exits cleanly', async () => {
  process.env.CONDUIT_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'cdt-inline-home-'));
  process.env.NO_COLOR = '1';
  const { fakeProvider } = await import('./fake.js');
  const { PROVIDERS } = await import('../src/providers.js');
  const { inline } = await import('../src/tui/inline.js');
  const fake = await fakeProvider([{ text: 'hello from the inline test' }]);
  PROVIDERS.push({ id: 'fakeInline', name: 'Fake Inline', baseURL: fake.url, keyless: true, models: ['m'] });
  const input = new PassThrough();
  const output = new PassThrough();
  let text = '';
  let sent = false;
  output.on('data', (d) => {
    text += d.toString();
    if (!sent && text.includes('hello from the inline test') && text.includes('▣')) {
      sent = true;
      input.write('/exit\n');
    }
  });
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'cdt-inline-proj-'));
  const route = [{ provider: 'fakeInline', model: 'm' }];
  await inline({ cwd, cfg: { route, mode: 'auto' }, route, initial: 'hi', input, output, stdin: input, stdout: output });
  assert.match(text, /v\d+\.\d+\.\d+  inline/);
  assert.match(text, /hello from the inline test/);
  assert.match(text, /▣ Auto/);
  assert.equal(text.includes('\x1b[?1049h'), false, 'inline mode must not switch to the alternate screen');
  fake.close();
});

test('inline mode asks permission for edits and /undo restores the file', async () => {
  const { fakeProvider } = await import('./fake.js');
  const { PROVIDERS } = await import('../src/providers.js');
  const { inline } = await import('../src/tui/inline.js');
  const fake = await fakeProvider([
    { tool: { name: 'edit_file', args: { path: 'calc.py', old_string: 'a - b', new_string: 'a + b' } } },
    { text: 'Fixed add: it subtracted instead of adding.' },
  ]);
  PROVIDERS.push({ id: 'fakeInline2', name: 'Fake Inline 2', baseURL: fake.url, keyless: true, models: ['m'] });
  const input = new PassThrough();
  const output = new PassThrough();
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'cdt-inline-undo-'));
  const file = path.join(cwd, 'calc.py');
  fs.writeFileSync(file, 'def add(a, b):\n    return a - b\n');
  const original = fs.readFileSync(file, 'utf8');
  let text = '';
  let asked = false;
  let undone = false;
  let exited = false;
  output.on('data', (d) => {
    text += d.toString();
    if (!asked && text.includes('Permission required')) {
      asked = true;
      setImmediate(() => input.write('y\n'));
    }
    if (!undone && text.includes('Fixed add') && text.includes('▣')) {
      undone = true;
      assert.match(fs.readFileSync(file, 'utf8'), /a \+ b/);
      setImmediate(() => input.write('/undo\n'));
    }
    if (!exited && text.includes('Undid the last change')) {
      exited = true;
      setImmediate(() => input.write('/exit\n'));
    }
  });
  const route = [{ provider: 'fakeInline2', model: 'm' }];
  await inline({ cwd, cfg: { route, mode: 'ask' }, route, initial: 'fix calc.py', input, output, stdin: input, stdout: output });
  assert.equal(fs.readFileSync(file, 'utf8'), original);
  assert.match(text, /Permission required/);
  assert.match(text, /Fixed add/);
  assert.match(text, /Undid the last change/);
  fake.close();
});
