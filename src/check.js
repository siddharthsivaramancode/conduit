// Two checks on what a model just wrote: does the file still parse, and does the project's own test command pass.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { childEnv, isInside, realPath, which } from './safe.js';
import { killTree } from './tools.js';

const MAX = 1_000_000;
const PY = 'import ast,sys\ntry:\n    ast.parse(sys.stdin.buffer.read())\nexcept SyntaxError as e:\n    print("%s|%s" % (e.lineno or 0, e.msg))\n    sys.exit(3)';

/** Give a program some text and read what it says. Anything unusual, such as a missing program, comes back as null. */
function feed(cmd, args, text, timeout) {
  return new Promise((ok) => {
    let out = '', child;
    // It starts in a neutral folder, so nothing in the project can change how it behaves.
    const env = Object.fromEntries(Object.entries(childEnv()).filter(([k]) => !/^(NODE_OPTIONS|NODE_PATH|PYTHON\w*)$/i.test(k)));
    try { child = spawn(cmd, args, { cwd: os.tmpdir(), env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); } catch { return ok(null); }
    const timer = setTimeout(() => { killTree(child); ok(null); }, timeout);
    const add = (d) => { if (out.length < 20_000) out += d; };
    child.stdout.on('data', add); child.stderr.on('data', add);
    child.stdin.on('error', () => {});
    child.on('error', () => { clearTimeout(timer); ok(null); });
    child.on('close', (code) => { clearTimeout(timer); ok({ code, out }); });
    child.stdin.end(text);
  });
}

function json(text) {
  try { JSON.parse(text.replace(/^\uFEFF/, '')); return null; } catch (e) {
    const at = e.message.match(/position (\d+)/), line = e.message.match(/line (\d+)/);
    return { line: line ? +line[1] : at ? text.slice(0, +at[1]).split('\n').length : text.split('\n').length, message: e.message.replace(/ in JSON at position.*$| \(line .*$/, '') };
  }
}

async function js(text, ext, node, timeout) {
  const run = async (type) => {
    const r = await feed(node, ['--check', `--input-type=${type}`, '-'], text, timeout);
    const m = r?.code === 1 && r.out.match(/SyntaxError: (.+)/), at = m && r.out.match(/\[stdin\]:(\d+)\r?\n(.*)\r?\n( *)\^/);
    return m ? { line: at ? +at[1] : 0, message: m[1].trim(), jsx: at?.[2]?.[at[3].length] === '<' } : null;
  };
  if (ext === '.mjs') return run('module');
  if (ext === '.cjs') return run('commonjs');
  const [a, b] = await Promise.all([run('module'), run('commonjs')]);
  if (!a || !b) return null; // it is fine as one of the two
  // Many .js files hold JSX, which a build step turns into plain code later.
  if (a.jsx || b.jsx) return null;
  return /^\s*(import|export)\b/m.test(text) ? a : b;
}

/** A program from the user's own computer. One that lies inside the project could be planted there, so it is never used. */
function program(names, root) {
  for (const n of names) { const f = which(n, process.platform === 'win32' ? ['.exe'] : ['']); if (f && !isInside(root, f)) return f; }
  return null;
}

/** Find a syntax mistake that this change brought in: { line, message }, or null when it is fine or cannot be told. */
export async function syntax(file, before, after, { root = path.dirname(file), timeout = 3000 } = {}) {
  const ext = path.extname(file).toLowerCase(), name = path.basename(file).toLowerCase();
  if (typeof after !== 'string' || !after.trim() || after.length > MAX) return null;
  let test;
  if (ext === '.json') {
    // Some settings files use comments, although their name ends in .json.
    if (/^(ts|js)config|^devcontainer/.test(name) || /[\\/]\.vscode[\\/]/i.test(file) || /^\s*(\/\/|\/\*)/m.test(after)) return null;
    test = async (t) => json(t);
  } else if (/^\.[cm]?js$/.test(ext)) {
    const node = process.versions.electron || !/node(\.exe)?$/i.test(process.execPath) ? program(['node'], root) : process.execPath;
    if (!node) return null;
    test = (t) => js(t, ext, node, timeout);
  } else if (ext === '.py') {
    const py = program(['python3', 'python'], root); if (!py) return null;
    test = async (t) => { const r = await feed(py, ['-I', '-c', PY], t, timeout), m = r?.code === 3 && r.out.match(/^(\d+)\|(.*)/); return m ? { line: +m[1], message: m[2].trim() } : null; };
  } else return null;
  const bad = await test(after);
  if (!bad || (before && await test(before))) return null; // it was already broken, so this change is not to blame
  return { line: bad.line, message: bad.message.slice(0, 200) };
}

// ---- the project's own check -----------------------------------------------------------------

const keyOf = (cwd) => { const p = realPath(cwd); return process.platform === 'win32' ? p.toLowerCase() : p; };
function scripts(cwd) {
  try { const f = path.join(cwd, 'package.json'); if (fs.statSync(f).size > MAX || !isInside(cwd, f)) return {}; const s = JSON.parse(fs.readFileSync(f, 'utf8')).scripts; return s && typeof s === 'object' ? s : {}; } catch { return {}; }
}
/** Changes when the scripts in package.json change, since those decide what "npm test" really runs. */
export const scriptsHash = (cwd) => createHash('sha256').update(JSON.stringify(scripts(cwd))).digest('hex').slice(0, 16);

/** The command the user saved for this folder. It lives in their own settings, never in the project, so a download cannot bring one. */
export function checkFor(cfg, cwd) {
  const all = cfg?.checks, k = keyOf(cwd), c = all && Object.hasOwn(all, k) ? all[k] : null;
  return typeof c?.command === 'string' && c.command.trim() ? { command: c.command, scripts: c.scripts || '' } : null;
}
/** Save or remove it. Works on the settings object handed to config's update(). */
export function setCheck(cfg, cwd, command) {
  const text = String(command || '').trim();
  if (text.length > 500 || /[\r\n]/.test(text)) throw new Error('Use one line, up to 500 characters');
  const all = { ...(cfg.checks || {}) }, k = keyOf(cwd);
  if (text) all[k] = { command: text, scripts: scriptsHash(cwd) }; else delete all[k];
  cfg.checks = all;
  return text;
}
/** Commands worth offering, from the project's package.json. Nothing runs until the user saves one. */
export function suggestChecks(cwd) {
  const s = scripts(cwd);
  return ['test', 'check', 'typecheck', 'lint', 'build'].filter((n) => typeof s[n] === 'string' && !/no test specified/.test(s[n])).map((n) => (n === 'test' ? 'npm test' : `npm run ${n}`));
}
