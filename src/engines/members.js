// Memberships people already pay for, or have for free, each through the company's own program on this computer.
// Conduit never reads, copies or stores a sign-in. Only services whose rules allow this are here; docs/memberships.md says why.
import fs from 'node:fs';
import path from 'node:path';
import { which, direct, childEnv } from '../safe.js';
import { HOME } from '../config.js';
import { runCodex, checkCodex } from './codex.js';
import { runAcp, checkAcp } from './acp.js';
import { failed } from './rpc.js';

const WIN = process.platform === 'win32';
/** Every dir/<any folder>/file, the most recently changed one first. */
function newest(dir, file) {
  if (!WIN || !dir) return [];
  let names = []; try { names = fs.readdirSync(dir); } catch {}
  return names.flatMap((n) => { const f = path.join(dir, n, file); try { return [{ f, at: fs.statSync(f).mtimeMs }]; } catch { return []; } }).sort((a, b) => b.at - a.at).map((x) => x.f);
}
export const MEMBERS = [
  { id: 'chatgpt', name: 'ChatGPT', program: 'Codex', bin: 'codex', plan: 'Your ChatGPT plan, through Codex', install: 'npm install -g @openai/codex', login: 'codex login', site: 'https://github.com/openai/codex',
    // The Codex desktop app for Windows keeps its own copy of the program, in a folder named after the build. Newest first.
    also: () => newest(process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'OpenAI', 'Codex', 'bin'), 'codex.exe'),
    // With a key in reach, Codex could bill that instead of using the plan.
    drop: ['OPENAI_API_KEY', 'CODEX_API_KEY'], check: checkCodex, run: runCodex },
  { id: 'copilot', name: 'GitHub Copilot', program: 'Copilot', bin: 'copilot', args: ['--acp'], plan: 'Your Copilot plan, free or paid', install: 'npm install -g @github/copilot', login: 'copilot login', site: 'https://github.com/github/copilot-cli',
    drop: ['COPILOT_GITHUB_TOKEN', 'GH_TOKEN', 'GITHUB_TOKEN', 'COPILOT_ALLOW_ALL'], check: checkAcp, run: runAcp },
  { id: 'antigravity', name: 'Google Antigravity', program: 'Antigravity', bin: 'agy', args: ['acp'], plan: 'Your Google account or Google AI plan', install: WIN ? 'irm https://antigravity.google/cli/install.ps1 | iex' : '', login: 'agy login', site: 'https://antigravity.google',
    also: () => (process.env.LOCALAPPDATA ? [path.join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe')] : []), check: checkAcp, run: runAcp },
  { id: 'kimi', name: 'Kimi', program: 'Kimi Code', bin: 'kimi', args: ['acp'], plan: 'Your Kimi membership', install: 'npm install -g @moonshot-ai/kimi-code', login: 'kimi', then: '/login', site: 'https://www.kimi.com/code', check: checkAcp, run: runAcp },
];
export const member = (id) => MEMBERS.find((m) => m.id === id);

// ---------- what is known about each one ----------
const FILE = path.join(HOME, 'members.json');
let known = null, readAt = 0;
function all() {
  // The terminal and the desktop app share this file, so look again now and then.
  if (known && Date.now() - readAt < 2000) return known;
  readAt = Date.now(); try { const j = JSON.parse(fs.readFileSync(FILE, 'utf8')); known = j && typeof j === 'object' && !Array.isArray(j) ? j : {}; } catch { known = {}; }
  return known;
}
function remember(id, change) {
  readAt = 0; const now = all();
  if (change) now[id] = { ...now[id], ...change }; else delete now[id];
  try { fs.mkdirSync(HOME, { recursive: true, mode: 0o700 }); fs.writeFileSync(FILE, JSON.stringify(now), { mode: 0o600 }); } catch {}
}

const found = new Map();
/** How to start its program, or null. Never one that lies inside a project. */
function programOf(m) {
  const hit = found.get(m.id); if (hit && Date.now() - hit.at < 5000) return hit.prog;
  const prog = direct(which(m.bin) || (m.also?.() || []).find((f) => fs.existsSync(f)));
  found.set(m.id, { prog, at: Date.now() }); return prog;
}
const envFor = (m, secretNames = []) => childEnv([...secretNames, ...(m.drop || [])]);
/** Linked by the user, installed, and signed in the last time it was asked. */
export const memberUp = (id) => { const m = member(id), k = all()[id]; return !!(m && k?.on && k.signedIn && programOf(m)); };

const clean = (list) => (Array.isArray(list) ? list : []).filter((x) => x?.id && String(x.id).length < 120 && /^[^\s\x00-\x1f\x7f]+$/.test(x.id)).slice(0, 60).map(({ id, name, note, efforts }) => ({ id, name: name || id, note: note || '', efforts: efforts || [] }));
/** Its models, with "whatever you normally use" first. */
export function memberModels(id) { const m = member(id); return [{ id, name: m.name, note: 'Your usual model', efforts: [] }, ...clean(all()[id]?.models).filter((x) => x.id !== id && x.id !== 'default')]; }
export const memberModel = (id, model) => memberModels(id).find((m) => m.id === model)?.name || String(model);

/** For the settings page and /link. */
export const memberList = () => MEMBERS.map((m) => {
  const k = all()[m.id] || {}, installed = !!programOf(m);
  return { id: m.id, name: m.name, program: m.program, about: m.plan, install: m.install, login: m.login, then: m.then || '', site: m.site, installed, linked: memberUp(m.id), asked: !!k.on, signedIn: !!k.signedIn, plan: k.plan || '', limit: k.limit?.resets > Date.now() ? k.limit : null, models: memberModels(m.id).length - 1 };
});

/** Ask the program whether someone is signed in, and use it from now on if so. Sends no message, so it uses none of the plan. */
export async function linkMember(id, { secretNames = [] } = {}) {
  const m = member(id); if (!m) throw new Error('Unknown membership');
  found.delete(id); const prog = programOf(m);
  if (!prog) throw new Error(`${m.program} is not installed on this computer yet. ${m.install ? `Run "${m.install}" in a terminal` : `Get it at ${m.site}`}, then try again.`);
  let r; try { r = await m.check({ member: m, prog, env: envFor(m, secretNames) }); } catch (e) { throw failed(m, e.message, false); }
  remember(id, { on: true, signedIn: !!r.signedIn, plan: r.plan || '', limit: r.limit || null, models: clean(r.models), at: Date.now() });
  if (!r.signedIn) throw new Error(`${r.note ? r.note + ' ' : ''}${failed(m, '', false, 401).message}`);
  return memberList().find((x) => x.id === id);
}
/** Conduit stops using it. The program and its sign-in stay as they are. */
export const unlinkMember = (id) => { if (!member(id)) throw new Error('Unknown membership'); remember(id, null); };

export async function runMember(id, { secretNames = [], ...o }) {
  const m = member(id), prog = m && programOf(m);
  if (!prog) throw Object.assign(new Error(`${m?.program || id} is not installed`), { beforeOutput: true });
  try { return await m.run({ ...o, member: m, prog, env: envFor(m, secretNames), onModels: (l) => { const c = clean(l); if (JSON.stringify(c) !== JSON.stringify(all()[id]?.models)) remember(id, { models: c }); } }); } catch (e) { if (e.status === 401) remember(id, { signedIn: false }); throw e; }
}
