import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

export const HOME = process.env.CONDUIT_HOME || path.join(os.homedir(), '.conduit');
// Carry settings over from the app's earlier name, once.
{
  const old = path.join(os.homedir(), '.switchyard', 'config.json');
  if (!process.env.CONDUIT_HOME && !fs.existsSync(path.join(HOME, 'config.json')) && fs.existsSync(old)) {
    try { fs.mkdirSync(HOME, { recursive: true, mode: 0o700 }); fs.copyFileSync(old, path.join(HOME, 'config.json')); } catch {}
  }
}
const FILE = path.join(HOME, 'config.json');

/**
 * Settings live in ~/.conduit/config.json, outside any project, so keys never end up in a repo.
 * {
 *   keys:  { nvidia: '...', groq: '...' },        // API keys (environment variables win)
 *   extra: { CLOUDFLARE_ACCOUNT_ID: '...' },
 *   route: [ { provider: 'nvidia', model: '...' } ], // tried in order; the next takes over on limits/errors
 *   mode:  'ask' | 'auto' | 'plan'
 * }
 */
const same = (a, b) => (process.platform === 'win32' ? String(a).toLowerCase() === String(b).toLowerCase() : a === b);

/** Write a private file in one step, so a crash or a second window never leaves half a file. */
function writePrivate(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, text, { mode: 0o600, flag: 'wx' });
  try { fs.renameSync(tmp, file); } catch {
    // Windows refuses the swap while another program has the file open.
    try { fs.copyFileSync(tmp, file); } finally { fs.rmSync(tmp, { force: true }); }
  }
}

export function loadConfig() {
  if (!fs.existsSync(FILE)) return {};
  try { const j = JSON.parse(fs.readFileSync(FILE, 'utf8')); return j && typeof j === 'object' && !Array.isArray(j) ? j : {}; }
  catch {
    // Keep a copy of a broken file so saving again never wipes the keys in it.
    try { fs.copyFileSync(FILE, FILE + '.broken-' + Date.now()); } catch {}
    return {};
  }
}

export function saveConfig(cfg) {
  writePrivate(FILE, JSON.stringify(cfg, null, 2));
}

export function update(fn) {
  const cfg = loadConfig();
  fn(cfg);
  saveConfig(cfg);
  return cfg;
}

export const configPath = FILE;

// ---- sessions ------------------------------------------------------------------------------

const SESS = path.join(HOME, 'sessions');

/** Session ids become file names, so only letters, digits, - and _ are accepted. */
const goodId = (id) => typeof id === 'string' && /^[\w-]{1,64}$/.test(id);

export function saveSession(s) {
  if (!goodId(s.id)) throw new Error('Bad session id');
  writePrivate(path.join(SESS, s.id + '.json'), JSON.stringify(s));
}

export function listSessions(cwd) {
  try {
    return fs.readdirSync(SESS).filter((f) => f.endsWith('.json'))
      .map((f) => { try { return JSON.parse(fs.readFileSync(path.join(SESS, f), 'utf8')); } catch { return null; } })
      // Titles come from messages, so drop control characters before they reach a terminal.
      .map((s) => s && { ...s, title: String(s.title || '').replace(/[\x00-\x1f\x7f-\x9f]/g, ' ') })
      .filter((s) => s && Array.isArray(s.messages) && (!cwd || same(s.cwd, cwd)))
      .sort((a, b) => b.updated - a.updated);
  } catch { return []; }
}

export function loadSession(id) {
  if (!goodId(id)) return null;
  try { return JSON.parse(fs.readFileSync(path.join(SESS, id + '.json'), 'utf8')); } catch { return null; }
}

export function deleteSession(id) {
  if (!goodId(id)) return false;
  try { fs.unlinkSync(path.join(SESS, id + '.json')); return true; } catch { return false; }
}
