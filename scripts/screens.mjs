// Draws the README pictures from the real terminal app: runs it against a scripted model, keeps the cells it paints
// and writes them as SVG. No network, no keys. Usage: node scripts/screens.mjs [folder]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';

const outDir = path.resolve(process.argv[2] || 'docs/images');
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'conduit-shots-'));
const proj = path.join(base, 'shop');
fs.mkdirSync(proj);
fs.writeFileSync(path.join(proj, 'cart.js'), 'export function total(items) {\n  return items.reduce((sum, i) => sum + i.price, 0);\n}\n');
fs.writeFileSync(path.join(proj, 'cart.test.js'), "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { total } from './cart.js';\ntest('counts quantity', () => assert.equal(total([{ price: 4, qty: 3 }]), 12));\n");
process.env.CONDUIT_HOME = path.join(base, 'home');
process.env.CONDUIT_NO_BROWSER = '1';
process.env.USERPROFILE = process.env.HOME = base; // so the folder shows as ~/shop
const { fakeProvider } = await import('../test/fake.js');
const { byId } = await import('../src/providers.js');
const { saveConfig } = await import('../src/config.js');
const route = [{ provider: 'nvidia', model: 'qwen/qwen4-35b-a3b' }, { provider: 'groq', model: 'openai/gpt-oss-120b' }, { provider: 'gemini', model: 'gemini-3-flash-preview' }, { provider: 'openrouter', model: 'openrouter/free' }];
saveConfig({ route });
const script = {
  nvidia: [{ text: 'I will read the cart code and its test first.', tool: { name: 'read_file', args: { path: 'cart.js' } } }, { status: 429 }],
  groq: [
    { tool: { name: 'edit_file', args: { path: 'cart.js', old_string: 'sum + i.price, 0', new_string: 'sum + i.price * (i.qty ?? 1), 0' } } },
    { tool: { name: 'shell', args: { command: 'node --test --test-reporter=dot' } } },
    { text: '`total` added each price once and ignored the quantity. It now multiplies by `qty`, and counts 1 when there is none.\n\nThe test passes.' },
  ],
};
for (const { provider } of route) { const f = await fakeProvider(script[provider] || []); Object.assign(byId(provider), { baseURL: f.url, keyless: true }); }

const COLS = 128, ROWS = 36;
/** A grid of cells with colours: enough of a terminal to read what the app paints. */
const grid = Array.from({ length: ROWS }, () => Array.from({ length: COLS }, () => ({ ch: ' ', fg: '#EEEEEE', bg: '#0A0A0A', bold: false })));
let y = 0, x = 0, pen = { fg: '#EEEEEE', bg: '#0A0A0A', bold: false };
const hex = (p) => '#' + p.map((n) => Number(n).toString(16).padStart(2, '0')).join('');
function paint(s) {
  for (const m of s.matchAll(/\x1b\[([0-9;?]*)([A-Za-z])|([^\x1b])/gsu)) {
    if (m[3] !== undefined) {
      if (m[3] === '\r') x = 0; else if (m[3] === '\n') y = Math.min(ROWS - 1, y + 1);
      else { if (y < ROWS && x < COLS) grid[y][x] = { ch: m[3], ...pen }; x++; }
    } else if (m[2] === 'H') { const [a, b] = m[1].split(';').map(Number); y = (a || 1) - 1; x = (b || 1) - 1; }
    else if (m[2] === 'm') {
      const p = m[1].split(';');
      if (p[0] === '38') pen = { ...pen, fg: hex(p.slice(2, 5)) }; else if (p[0] === '48') pen = { ...pen, bg: hex(p.slice(2, 5)) };
      else if (p[0] === '39') pen = { ...pen, fg: '#EEEEEE' }; else if (p[0] === '49') pen = { ...pen, bg: '#0A0A0A' };
      else if (p[0] === '1') pen = { ...pen, bold: true }; else if (p[0] === '22') pen = { ...pen, bold: false };
      else if (p[0] === '0' || p[0] === '') pen = { fg: '#EEEEEE', bg: '#0A0A0A', bold: false };
    }
  }
}
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function shoot(name) {
  const W = 8.4, H = 18, P = 18, out = [];
  grid.forEach((row, r) => {
    for (let i = 0; i < COLS;) { // backgrounds, then text, in runs of the same style
      let j = i; while (j < COLS && row[j].bg === row[i].bg) j++;
      if (row[i].bg !== '#0A0A0A') out.push(`<rect x="${(P + i * W).toFixed(1)}" y="${P + r * H}" width="${((j - i) * W + 0.4).toFixed(1)}" height="${H + 0.4}" fill="${row[i].bg}"/>`);
      i = j;
    }
    for (let i = 0; i < COLS;) {
      if (row[i].ch === ' ') { i++; continue; }
      let j = i; while (j < COLS && row[j].fg === row[i].fg && row[j].bold === row[i].bold && !(row[j].ch === ' ' && row[j + 1]?.ch === ' ')) j++;
      const text = row.slice(i, j).map((c) => c.ch).join('').trimEnd(); // SVG drops a space at the end
      out.push(`<text x="${(P + i * W).toFixed(1)}" y="${P + r * H + 13.5}" fill="${row[i].fg}"${row[i].bold ? ' font-weight="700"' : ''} textLength="${(text.length * W).toFixed(1)}" lengthAdjust="spacingAndGlyphs">${esc(text)}</text>`);
      i = j;
    }
  });
  const w = Math.round(COLS * W + P * 2), h = ROWS * H + P * 2;
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, name + '.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="'Cascadia Mono','Cascadia Code','SF Mono',Menlo,Consolas,'DejaVu Sans Mono',monospace" font-size="14" xml:space="preserve"><rect width="${w}" height="${h}" rx="8" fill="#0A0A0A"/>${out.join('')}</svg>\n`);
  console.log(name + '\n' + grid.map((r) => r.map((c) => c.ch).join('').trimEnd()).join('\n'));
}

const { tui } = await import('../src/tui/app.js');
const stdin = new PassThrough(), stdout = new PassThrough();
stdout.columns = COLS; stdout.rows = ROWS; stdout.on('data', (d) => paint(d.toString()));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
tui({ cwd: proj, stdin, stdout });
const screen = () => grid.map((r) => r.map((c) => c.ch).join('')).join('\n');
const until = async (re) => { for (let i = 0; i < 150 && !re.test(screen()); i++) await wait(100); await wait(200); };
await until(/commands/); shoot('home');
stdin.write('the cart total is wrong, fix it'); await wait(100); stdin.write('\r');
await until(/Permission required/); shoot('permission');
stdin.write('1'); await until(/Run command/); stdin.write('1');
await until(/ for [\d.]+s/); shoot('chat');
process.exit(0);
