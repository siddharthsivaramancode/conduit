import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { isSecret } from './safe.js';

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

function* walk(dir, root = dir, depth = 0) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (SKIP.has(e.name)) continue;
    const full = path.join(dir, e.name);
    // Links report themselves as links here, so a search never leaves the folder through one.
    if (e.isDirectory()) { if (depth < 40) yield* walk(full, root, depth + 1); }
    else if (e.isFile()) yield path.relative(root, full).split(path.sep).join('/');
  }
}

export function searchFiles({ kind, root, pattern, glob, ignoreCase }) {
  const match = (g) => globToRegex(g.includes('/') ? g : '**/' + g);
  if (kind === 'glob') {
    const re = match(pattern), hits = [];
    for (const f of walk(root)) { if (re.test(f)) hits.push(f); if (hits.length >= 400) break; }
    return hits.join('\n') || 'No files matched.';
  }
  if (kind === 'list') { const all = []; for (const f of walk(root)) { all.push(f); if (all.length >= 8000) break; } return all; }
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
