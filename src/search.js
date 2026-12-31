import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { isSecret } from './safe.js';
import { canOutline, nameIn, outlineText } from './outline.js';

export const SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.venv', 'venv', '__pycache__', '.cache', 'target']);
export const isBinary = (buf) => buf.subarray(0, 8000).includes(0);

export function globToRegex(glob) {
  const lit = (s) => s.replace(/[.+^$()|[\]\\{}]/g, '\\$&');
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i], end = c === '{' ? glob.indexOf('}', i) : -1;
    if (c === '*') {
      if (glob[i + 1] === '*') { while (glob[i + 1] === '*') i++; if (glob[i + 1] === '/') { re += '(?:.*/)?'; i++; } else re += '.*'; }
      else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (end > 0) { re += '(?:' + glob.slice(i + 1, end).split(',').map((s) => lit(s).replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]')).join('|') + ')'; i = end; }
    else re += lit(c);
  }
  return new RegExp('^' + re + '$', 'i');
}

function* walk(dir, root = dir, depth = 0, open = false) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (SKIP.has(e.name) || (open && e.isDirectory() && e.name[0] === '.' && e.name !== '.github')) continue;
    const full = path.join(dir, e.name);
    // Links report themselves as links here, so a search never leaves the folder through one.
    if (e.isDirectory()) { if (depth < 40) yield* walk(full, root, depth + 1, open); }
    else if (e.isFile()) yield path.relative(root, full).split(path.sep).join('/');
  }
}

const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|css|scss|less|html?|py|md|json|go|rs|java|rb|php|c|h|cpp|cs|swift|kt|sh|sql|ya?ml|toml)$/i;
const LINKING = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|css|scss|less|html?|py|md)$/i;
const LINK = /(?:\bfrom|\bimport|\brequire\(|\bimport\(|\bsrc=|\bhref=|\burl\(|\]\()\s{0,4}["'`]?((?:\.{1,2}\/|\/)?[\w@.][\w@./-]{0,200})/g;
const TRY = ['', '.js', '.ts', '.tsx', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '.css', '.scss', '.py', '/index.js', '/index.ts', '/index.tsx', '/index.jsx'];

/** The files worth drawing and which of them mention each other: imports, styles, pages and links in notes. */
export function projectMap(root, list = null, max = 420) {
  // Hidden folders hold tools' own data, not the project. Git's list, when there is one, also leaves out what it ignores.
  const hidden = (f) => /(^|\/)\.(?!github\/)[^/]+\//.test(f), all = [];
  if (list) for (const f of list) { if (all.length >= 8000) break; try { if (f && !hidden(f) && fs.lstatSync(path.join(root, f)).isFile()) all.push(f); } catch {} }
  else for (const f of walk(root, root, 0, true)) { all.push(f); if (all.length >= 8000) break; }
  const files = all.map((f) => [f, (CODE.test(f) ? 0 : 4) + (/(^|\/)(package-lock|yarn\.lock|pnpm-lock)/.test(f) ? 9 : 0) + f.split('/').length]).sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1)).slice(0, max).map((x) => x[0]);
  const has = new Set(files), links = [];
  for (const f of files) {
    const full = path.join(root, f);
    if (!LINKING.test(f) || isSecret(full)) continue;
    let text; try { if (fs.statSync(full).size > 200_000) continue; text = fs.readFileSync(full, 'utf8'); } catch { continue; }
    const seen = new Set(), here = path.posix.dirname(f);
    for (const m of text.matchAll(LINK)) {
      const spec = f.endsWith('.py') ? m[1].replace(/^\.(?=\w)/, './').replace(/(\w)\.(?=\w)/g, '$1/') : m[1];
      const bases = spec.startsWith('/') ? [spec.slice(1), `public${spec}`] : [path.posix.join(here, spec)];
      const to = bases.flatMap((b) => TRY.map((t) => b + t)).find((x) => has.has(x) && x !== f);
      if (to && !seen.has(to)) { seen.add(to); links.push([f, to]); }
      if (seen.size >= 40 || links.length >= 3000) break;
    }
  }
  return { files, links, more: all.length - files.length };
}

const OUTLINE_MAX = 6000;
/** One file: its definitions with line numbers. A folder: each file with the names it defines. */
function outline(root) {
  const read = (f) => { if (fs.statSync(f).size > 2_000_000) return null; const b = fs.readFileSync(f); return isBinary(b) ? null : b.toString('utf8'); };
  const fit = (lines, more) => { let size = 0, n = 0; while (n < lines.length && size + lines[n].length + 1 <= OUTLINE_MAX - 120) size += lines[n++].length + 1; return lines.slice(0, n).join('\n') + (n < lines.length ? `\n(${more(lines.length - n)})` : ''); };
  if (fs.statSync(root).isFile()) {
    if (isSecret(root)) return 'This file may hold secrets, so it is not outlined.';
    if (!canOutline(root)) return 'Outlines are not available for this kind of file. Use read_file or grep.';
    const text = read(root); if (text === null) return 'This file is too big or not text.';
    const found = outlineText(root, text);
    return found.length ? fit(found.map(([n, l]) => `${n}: ${l}`), (n) => `${n} more; use grep to find them`) : 'Nothing is defined here that an outline can show. Use read_file.';
  }
  const out = [];
  for (const f of walk(root, root, 0, true)) {
    const full = path.join(root, f); if (!canOutline(f) || /\.min\./.test(f) || isSecret(full)) continue;
    let text; try { text = read(full); } catch { continue; }
    if (text === null) continue;
    const names = [...new Set(outlineText(f, text).filter(([, l]) => !/^\s/.test(l)).map(([, l]) => (/\.mdx?$/i.test(f) ? l.replace(/^#+\s*/, '').slice(0, 40) : nameIn(l))).filter(Boolean))];
    if (names.length) out.push(`${f}: ${names.slice(0, 12).join(', ')}${names.length > 12 ? `, ${names.length - 12} more` : ''}`);
    if (out.length >= 400) break;
  }
  return out.length ? fit(out, (n) => `${n} more files; outline a smaller folder`) : 'No files here that an outline can show.';
}

export function searchFiles({ kind, root, pattern, glob, ignoreCase, list }) {
  const match = (g) => globToRegex(g.includes('/') ? g : '**/' + g);
  if (kind === 'glob') {
    const re = match(pattern), hits = [];
    for (const f of walk(root)) { if (re.test(f)) hits.push(f); if (hits.length >= 400) break; }
    return hits.join('\n') || 'No files matched.';
  }
  if (kind === 'list') { const all = []; for (const f of walk(root)) { all.push(f); if (all.length >= 8000) break; } return all; }
  if (kind === 'map') return projectMap(root, list);
  if (kind === 'outline') return outline(root);
  const re = new RegExp(pattern, ignoreCase ? 'i' : '');
  const only = glob ? match(glob) : null;
  const one = fs.statSync(root).isFile();
  const base = one ? path.dirname(root) : root;
  const out = [];
  let hidden = 0;
  for (const f of one ? [path.basename(root)] : walk(root)) {
    if (only && !only.test(f)) continue;
    const full = path.join(base, f);
    if (!one && isSecret(full)) { hidden++; continue; }
    let buf;
    try { if (fs.statSync(full).size > 2_000_000) continue; buf = fs.readFileSync(full); } catch { continue; }
    if (isBinary(buf)) continue;
    const lines = buf.toString('utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (re.test(lines[i])) out.push(`${f}:${i + 1}: ${lines[i].trim().slice(0, 240)}`);
      if (out.length >= 250) return out.join('\n') + '\n(stopped at 250 matches)';
    }
  }
  return (out.join('\n') || 'No matches.') + (hidden ? `\n(${hidden} file${hidden > 1 ? 's' : ''} that may hold secrets not searched)` : '');
}

export function search(data, { timeout = 15_000, signal } = {}) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./search-worker.js', import.meta.url), { workerData: data, resourceLimits: { maxOldGenerationSizeMb: 512 } });
    const end = (fn, v) => { clearTimeout(timer); signal?.removeEventListener('abort', stop); w.terminate(); fn(v); };
    const stop = () => end(reject, new Error('Stopped.'));
    const timer = setTimeout(() => end(reject, new Error('The search took too long. Use a simpler pattern or a smaller folder.')), timeout);
    signal?.addEventListener('abort', stop, { once: true });
    w.on('message', (m) => (m.error ? end(reject, new Error(m.error)) : end(resolve, m.ok)));
    w.on('error', (e) => end(reject, e));
  });
}
