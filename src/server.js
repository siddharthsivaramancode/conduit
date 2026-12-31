// The desktop app: a local server on 127.0.0.1 that runs any number of chats at once and serves the window's page.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { checkFor, scriptsHash, setCheck, suggestChecks } from './check.js';
import { Agent, defaultRoute } from './agent.js';
import { PROVIDERS, byId, isCommunity, ready, listModels, localUp, useCustom, pruneRoute, modelAllowed, verifyProvider, keySource, keyNames } from './providers.js';
import { wireOf } from './tui/brand.js';
import { loadConfig, update, listSessions, loadSession, saveSession, deleteSession, configPath, HOME } from './config.js';
import { detect, runHeadless, openWindow } from './crew.js';
import { SHELL, killTree } from './tools.js';
import { safePath, isInside, realPath, which, childEnv, plain, openUrl } from './safe.js';
import { search } from './search.js';
import { checkModels, healthOf, isBad, needsCheck, offered, sortByHealth, tryModel, twinOf } from './health.js';
import { trash, restore, emptyOld } from './trash.js';
import { actOf, brain, followClaude, hasClaude, inProject as onMap, recall } from './brain.js';
import { boardFile, brief, clearBoard, post, readBoard, runClaude } from './team.js';
import { claudePath, claudePlan, claudeStatus, linkBoard, runClaudeCode } from './engines/claude.js';
import { runOpenCode } from './engines/opencode.js';
import { linkMember, memberList, memberModel, memberModels, runMember, unlinkMember } from './engines/members.js';
import { VERSION, APP } from './meta.js';

const UI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ui');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
const EVENTS = ['text', 'think', 'tool', 'tool_output', 'tool_done', 'permission', 'switch', 'step', 'done', 'error', 'notice', 'usage', 'answered', 'wait'];
const HEADERS = {
  'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY',
  'cross-origin-opener-policy': 'same-origin', 'cross-origin-resource-policy': 'same-origin',
  // Only Conduit's own files can run. Even if a model's answer slipped markup into the page, no script in it would start.
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};
const sameText = (a, b) => { const x = Buffer.from(String(a ?? '')), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
const MODES = ['ask', 'auto', 'plan'];
const SKIP = new Set(['node_modules', '.git', 'dist', '.next', '__pycache__', '.venv', 'build', '.cache']);

export async function startApp({ cwd = process.cwd(), open = true, port = 0, quiet = false } = {}) {
  const token = randomBytes(32).toString('hex');
  // The window opens with a code that works once and is swapped for the token, so the address in a process list or history is useless.
  const codes = new Map();
  const link = () => { const code = randomBytes(24).toString('hex'); codes.set(code, Date.now() + 10 * 60_000); return `http://127.0.0.1:${server.address().port}/#${code}`; };
  const clients = new Set();
  let cfg = loadConfig();
  useCustom(cfg);
  let project = path.resolve(cwd);
  const chats = new Map(); // id -> Agent
  let crewCtl = null;
  let term = null; // the command running in the terminal panel
  const jobs = new Map(); // team job id -> { view, stop }
  const edits = new Map(); // project path -> { who, name, at }, to notice two agents in one file
  let unfollow = null, watched = null;
  const gone = new Map(); // undo id -> chats that were just deleted
  emptyOld();

  const broadcast = (type, data, chat = null) => {
    const line = `data: ${JSON.stringify({ type, chat, data })}\n\n`;
    for (const res of clients) res.write(line);
  };

  // ---------- the team space ----------
  const CLAUDE_WIRE = wireOf('claude');
  const board = () => broadcast('team_board', readBoard(project));
  /** Tell the map what an agent just did. Two agents changing one file is worth a warning on the board. */
  function act(who, a) {
    const file = onMap(project, a.file);
    broadcast('team_act', { ...who, kind: a.kind, file, text: a.text, at: Date.now() });
    if (a.kind !== 'edit' || !file) return;
    const last = edits.get(file);
    if (last && last.id !== who.id && Date.now() - last.at < 10 * 60_000 && last.warned !== who.id) {
      post(project, { from: 'Conduit', kind: 'clash', text: `${who.name} and ${last.name} both changed ${file} in the last 10 minutes. Check that one did not undo the other.` });
      board();
      edits.set(file, { id: who.id, name: who.name, at: Date.now(), warned: last.id });
    } else edits.set(file, { id: who.id, name: who.name, at: Date.now(), warned: last?.id === who.id ? last.warned : undefined });
  }
  const jobList = () => [...jobs.values()].map((j) => j.view);
  function jobChanged(j, change) { Object.assign(j.view, change); broadcast('team_jobs', jobList()); }
  function follow() {
    unfollow?.(); unfollow = null;
    if (watched) fs.unwatchFile(watched, board);
    watched = boardFile(project); fs.watchFile(watched, { interval: 1000, persistent: false }, board);
    if (cfg.brain?.claude) unfollow = followClaude(project, (c, a) => { if (![...jobs.values()].some((j) => j.session && c.id === 'claude-' + j.session) && ![...chats.values()].some((x) => x.busy && byId(x.via?.provider)?.engine === 'claude')) act({ id: c.id, name: 'Claude Code', wire: CLAUDE_WIRE }, a); });
  }
  function agentList() {
    const out = [{ id: 'claude', name: 'Claude Code', note: 'Uses your Claude plan', wire: CLAUDE_WIRE, ready: !!claudePath(), edits: 'files only' }];
    return defaultRoute(cfg).then((route) => {
      for (const r of route.filter((x) => x.provider !== 'claude').slice(0, 8)) { const p = byId(r.provider); out.push({ id: `conduit:${r.provider}/${r.model}`, name: r.model.split('/').pop().replace(/[:-]free$/, ''), note: p?.name || r.provider, wire: wireOf(r.provider), ready: true, edits: 'asks first', slow: isBad(r) }); }
      for (const c of detect()) if (c.installed && c.headless) out.push({ id: 'crew:' + c.id, name: c.name, note: 'Follows its own rules', wire: '#D0D0D0', ready: true, edits: 'own rules' });
      return out;
    });
  }
  async function startJob({ agent: id, task, edit }) {
    if ([...jobs.values()].filter((j) => j.view.state === 'working').length >= 4) throw new Error('Four agents are already working. Wait for one, or stop it.');
    const who = (await agentList()).find((a) => a.id === id && a.ready);
    if (!who) throw new Error('That agent is not ready');
    if (id.startsWith('crew:') && !edit) throw new Error(`${who.name} cannot be held to reading only. Allow edits to use it.`);
    const jid = randomBytes(6).toString('hex'), ctl = new AbortController();
    const me = { id: jid, name: who.name, wire: who.wire }, job = { view: { id: jid, name: who.name, wire: who.wire, task: plain(task).slice(0, 200), edit, state: 'working', at: Date.now(), chat: null, last: '' }, stop: () => ctl.abort() };
    const full = brief(project, task);
    let run;
    if (id === 'claude') run = runClaude(full, { cwd: project, edit, signal: ctl.signal, onAct: (a) => { jobChanged(job, { last: onMap(project, a.file) || (a.file ? 'A file outside the project' : a.text || a.kind) }); act(me, a); }, onText: () => {} }).then((r) => { job.session = r.session; return r.text; });
    else if (id.startsWith('crew:')) { let out = ''; run = runHeadless(id.slice(5), full, { cwd: project, signal: ctl.signal, onData: (d) => { out = (out + plain(d)).slice(-20_000); } }).then((code) => { if (ctl.signal.aborted) throw new Error('Stopped'); if (code) throw new Error(`It stopped with exit code ${code}.`); return out.trim().slice(-2500); }); }
    else {
      const key = id.slice(8), at = key.indexOf('/'), pick = { provider: key.slice(0, at), model: key.slice(at + 1) };
      const rest = (await defaultRoute(cfg)).filter((r) => r.provider !== pick.provider || r.model !== pick.model);
      const a = await newChat({ route: [pick, ...rest], mode: edit ? 'ask' : 'plan' });
      a.title = plain(task).slice(0, 60); a.jobAs = me; job.view.chat = a.id; job.stop = () => a.abort();
      a.on('permission', (p) => jobChanged(job, { state: 'asking', last: `Wants to ${p.kind === 'run' ? 'run' : p.kind === 'write' ? 'change' : 'open'} ${String(p.target).slice(0, 100)}` }));
      a.on('tool_done', () => { if (job.view.state === 'asking') jobChanged(job, { state: 'working' }); });
      a.on('step', (s) => { if (s?.via && s.via.model !== pick.model) { me.wire = wireOf(s.via.provider); me.name = s.via.model.split('/').pop().replace(/[:-]free$/, ''); jobChanged(job, { name: me.name, wire: me.wire }); } });
      run = new Promise((ok, no) => {
        a.once('done', (d) => (d?.aborted ? no(new Error('Stopped')) : ok(String(a.messages.findLast((m) => m.role === 'assistant' && m.content)?.content || ''))));
        a.once('error', (e) => no(new Error(e.message)));
        a.send(full).catch(no);
      });
      setTimeout(() => broadcast('chats', chatList()), 50);
    }
    for (const [k, j] of jobs) if (jobs.size > 12 && j.view.state !== 'working' && j.view.state !== 'asking') jobs.delete(k);
    jobs.set(jid, job); jobChanged(job, {});
    const home = project;
    run.then((text) => { if (text.trim()) post(home, { from: me.name, kind: 'result', text }); jobChanged(job, { state: 'done', last: '' }); }, (e) => jobChanged(job, { state: e.message === 'Stopped' ? 'stopped' : 'failed', last: plain(e.message) }))
      .finally(() => { board(); broadcast('team_act', { ...me, kind: 'gone', at: Date.now() }); });
    return job.view;
  }

  function wire(agent) {
    agent.on('tool', (d) => { if (d.name !== 'task') for (const f of d.files?.length > 1 ? d.files : [d.target]) act(agent.jobAs || { id: agent.id, name: (agent.via || agent.route[0])?.provider === 'claude' ? 'Claude Code' : byId((agent.via || agent.route[0])?.provider)?.engine === 'member' ? memberModel((agent.via || agent.route[0]).provider, (agent.via || agent.route[0]).model) : String(agent.via?.model || agent.route[0]?.model || 'Conduit').split('/').pop().replace(/[:-]free$/, ''), wire: wireOf(agent.via?.provider || agent.route[0]?.provider) }, actOf(String(d.name), { path: f })); });
    for (const e of ['done', 'error']) agent.on(e, () => { if (!agent.jobAs) broadcast('team_act', { id: agent.id, kind: 'gone', at: Date.now() }); });
    for (const e of EVENTS) agent.on(e, (d) => broadcast(e, e === 'error' ? { message: d.message, changed: d.changed, turn: d.turn } : e === 'notice' ? { message: d } : d, agent.id));
    for (const e of ['done', 'error', 'permission', 'answered']) agent.on(e, () => broadcast('chats', chatList()));
    chats.set(agent.id, agent);
    return agent;
  }

  async function newChat({ route, mode } = {}) {
    const picked = pruneRoute(route, cfg);
    const base = picked.length ? picked : await defaultRoute(cfg);
    return wire(new Agent({ cwd: project, cfg, route: base.map((r) => ({ ...r })), mode: MODES.includes(mode) ? mode : MODES.includes(cfg.mode) ? cfg.mode : 'ask' }));
  }

  const routeView = (route) => route.map((r) => {
    const p = byId(r.provider);
    return { ...r, name: p?.name || r.provider, wire: wireOf(r.provider), ready: !!p && ready(p, cfg), health: healthOf(r)?.state || '', twin: isBad(r) ? twinOf(r, cfg) : null };
  });

  function chatList() {
    const open = [...chats.values()].map((a) => ({ id: a.id, title: a.title || 'New chat', busy: a.busy, asking: a.asking.size > 0, open: true, updated: Date.now(), mode: a.mode, route: routeView(a.route), via: a.via || null }));
    const saved = listSessions(project).filter((s) => !chats.has(s.id)).slice(0, 500).map(({ id, title, updated }) => ({ id, title: plain(title), updated, open: false }));
    return [...open.filter((c) => c.title !== 'New chat' || c.busy || chats.get(c.id).messages.length), ...saved];
  }

  async function providerList() {
    const out = [];
    for (const p of PROVIDERS) {
      out.push({ id: p.id, name: p.name, wire: wireOf(p.id), free: p.free, signup: p.signup, local: !!p.local, engine: p.engine || null, keyless: !!p.keyless, custom: !!p.custom, extraEnv: p.extraEnv || [],
        ready: p.local ? await localUp(p) : ready(p, cfg), fromEnv: keySource(p, cfg) === 'env', keySource: keySource(p, cfg) });
    }
    return out;
  }

  async function state() {
    return {
      app: APP, version: VERSION, cwd: project, home: os.homedir(), config: configPath, mode: cfg.mode || 'ask',
      defaults: { route: routeView(cfg.route?.length ? pruneRoute(cfg.route, cfg) : await defaultRoute(cfg)), helper: routeView(pruneRoute(cfg.helper || [], cfg)) },
      providers: await providerList(),
      crew: detect().map(({ id, name, site, installed, headless }) => ({ id, name, site, installed, headless: !!headless })),
      chats: chatList(),
    };
  }

  const chatOf = (id) => { const a = chats.get(id); if (!a) throw new Error('That chat is not open'); return a; };
  const cleanRoute = (route) => pruneRoute(Array.isArray(route) ? route : [], cfg);

  /** Run a program in the project folder and collect its output (capped). */
  function run(cmd, args, { timeout = 0, max = 200_000 } = {}) {
    return new Promise((ok) => {
      let out = '', err = '', done = false, timer = null;
      const finish = (code) => { if (done) return; done = true; clearTimeout(timer); ok({ code, out, err }); };
      let child;
      try { child = spawn(cmd, args, { cwd: project, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: childEnv(keyNames()) }); } catch (e) { return ok({ code: -1, out, err: e.message }); }
      child.stdout.on('data', (d) => { if (out.length < max) out += String(d); });
      child.stderr.on('data', (d) => { if (err.length < max) err += String(d); });
      child.on('error', (e) => { err = err || e.message; finish(-1); });
      child.on('close', (code) => finish(code));
      if (timeout) timer = setTimeout(() => { killTree(child); err += `\n(timed out after ${Math.round(timeout / 1000)}s)`; finish(-1); }, timeout);
    });
  }

  /**
   * Run git in the project. A downloaded folder can carry a .git/config that names programs to run, so those hooks are
   * switched off, and git is refused when the folder sets a content filter, which has no off switch.
   */
  async function git(...args) {
    const bin = which('git', process.platform === 'win32' ? ['.exe'] : ['']);
    if (!bin) return { code: -1, out: '', err: 'Git is not installed' };
    const nul = process.platform === 'win32' ? 'NUL' : '/dev/null';
    const own = await run(bin, ['config', '--show-scope', '--name-only', '--get-regexp', '^(filter\\..*|include.*)\\.(clean|smudge|process|path)$'], { timeout: 8000 });
    // Exit code 1 means there are none. Anything else means git could not say, so do not go on.
    if (own.code !== 0 && own.code !== 1) return { code: -1, out: '', err: own.err };
    // Settings can sit in the folder's own config or in its worktree config. Your own (global) settings are trusted.
    if (own.out.split('\n').map((l) => l.trim().split(/\s+/)).some(([scope, name]) => name && !['global', 'system'].includes(scope) && !/^filter\.lfs\./i.test(name))) return { code: -1, out: '', err: "This repository's git settings start other programs, so Conduit does not run git here." };
    return run(bin, ['--literal-pathspecs', '-c', 'core.fsmonitor=false', '-c', `core.hooksPath=${nul}`, '-c', 'core.sshCommand=', ...args], { timeout: 8000, max: 400_000 });
  }
  /** A path from the page, checked to be inside the project after links are followed. */
  const inProject = (p) => { const full = safePath(project, String(p || '.')); if (!isInside(project, full)) throw new Error('Outside the project'); return full; };

  /** A path the page wants to create, move or delete. The project folder itself and git's own files are off limits. */
  const changeable = (p) => {
    const full = inProject(p), parts = path.relative(project, full).split(path.sep);
    if (!parts[0]) throw new Error('That is the project folder itself');
    const real = path.relative(realPath(project), realPath(path.dirname(full))).split(path.sep);
    if ([...parts, ...real].some((x) => /^\.git$/i.test(x))) throw new Error("Git's own files can't be changed here");
    return full;
  };
  const pathList = (v) => { if (!Array.isArray(v) || !v.length || v.length > 5000) throw new Error('Choose at least one file'); return v.map(changeable); };
  const rel = (full) => path.relative(project, full).split(path.sep).join('/');
  const failures = (list) => list.map((x) => ({ path: rel(x.from), reason: x.reason }));
  /** Changes when a file is written, so the editor can tell that someone else saved it. */
  const revOf = (file) => { const s = fs.statSync(file); return `${s.mtimeMs}-${s.size}`; };

  /** What differs from the last commit, with paths counted from the project folder even when that is inside a bigger repository. */
  async function changed() {
    const [st, pre] = await Promise.all([git('status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignore-submodules=dirty', '--', '.'), git('rev-parse', '--show-prefix')]);
    if (st.code !== 0) throw new Error(st.err.trim() || 'Git is not available here');
    const prefix = pre.out.trim(), local = (p) => (p.startsWith(prefix) ? p.slice(prefix.length) : null);
    const parts = st.out.split('\0'), files = [];
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i]; if (p.length < 4) continue;
      const x = p[0], y = p[1], file = local(p.slice(3)), moved = /[RC]/.test(x + y), from = moved ? local(parts[++i] || '') : null;
      if (!file) continue;
      if (x === '?') files.push({ path: file, status: 'N', staged: false });
      else files.push({ path: file, status: y !== ' ' ? y : x, staged: x !== ' ' && y === ' ', from: x === 'R' ? from : null });
    }
    return files;
  }

  // ---------- testing everything ----------
  const name = (m) => String(m).split('/').pop().replace(/[:-]free$/, '');
  const PLAN = 'one short question, on your plan';
  async function testList() {
    const out = [], route = cfg.route?.length ? pruneRoute(cfg.route, cfg) : await defaultRoute(cfg), had = new Set();
    route.forEach((r) => { const p = byId(r.provider); if (!p) return; had.add(p.id); out.push({ id: `model:${r.provider}/${r.model}`, group: 'Your route', name: r.model === 'default' ? 'Claude Code' : name(r.model), on: p.name, wire: wireOf(p.id), provider: p.id, ...r }); });
    for (const p of PROVIDERS) {
      if (p.engine === 'member') { if (!had.has(p.id) && ready(p, cfg)) out.push({ id: `model:${p.id}/${p.id}`, group: 'Memberships', name: p.name, on: PLAN, wire: wireOf(p.id), provider: p.id, model: p.id }); continue; }
      if (had.has(p.id) || p.engine === 'claude' || !(p.local ? await localUp(p) : ready(p, cfg))) continue;
      const list = sortByHealth(p.id, offered(p, await listModels(p, cfg)));
      if (list[0]) out.push({ id: `model:${p.id}/${list[0]}`, group: 'Other keys', name: p.name, on: name(list[0]), wire: wireOf(p.id), provider: p.id, model: list[0] });
    }
    if (!had.has('claude')) out.push({ id: 'model:claude/haiku', group: 'Claude Code', name: 'Claude Code', on: PLAN, wire: CLAUDE_WIRE, provider: 'claude', model: 'haiku' });
    out.push({ id: 'files', group: 'This project', name: 'Reading files', on: '' }, { id: 'git', group: 'This project', name: 'Git', on: '' }, { id: 'terminal', group: 'This project', name: 'Running a command', on: '' });
    return out;
  }
  async function runTest(t) {
    const WHY = { 401: 'The key was refused', 403: 'The key was refused', 402: 'It costs more than your free balance there', 404: 'Not on your account', 410: 'Not on your account', 408: 'No answer in 20 seconds', 429: 'At its limit right now', 0: 'Could not be reached' };
    if (t.id === 'files') { const m = await search({ kind: 'map', root: project, list: null }); return { ok: true, note: `${m.files.length} files read` }; }
    if (t.id === 'git') { const g = await git('rev-parse', '--abbrev-ref', 'HEAD'); return g.code === 0 ? { ok: true, note: `on ${plain(g.out).trim()}` } : { ok: null, note: 'This folder has no git history' }; }
    if (t.id === 'terminal') { const r = await run(process.execPath, ['--version'], { timeout: 10_000 }); return { ok: r.code === 0, note: r.code === 0 ? 'Works' : 'A command could not be started' }; }
    const p = byId(t.provider);
    if (p.engine) {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 60_000);
      try {
        // An empty folder and no saved session, so a test leaves nothing behind and sees nothing of the project.
        const cwd = path.join(os.tmpdir(), 'conduit-test'); fs.mkdirSync(cwd, { recursive: true });
        const r = await (p.engine === 'claude' ? runClaudeCode : p.engine === 'member' ? (o) => runMember(p.id, o) : runOpenCode)({ cwd, model: p.engine === 'claude' ? 'haiku' : t.model, text: 'Reply with the single word: ready', mode: 'plan', signal: ctl.signal, emit() {}, ask: async () => 'no', keep: false, secretNames: keyNames() });
        return r.aborted ? { ok: false, note: 'No answer in 60 seconds' } : { ok: !!r.text.trim(), note: r.text.trim() ? 'Answers' : 'It gave an empty answer' };
      } catch (e) { return { ok: false, note: plain(e.message).slice(0, 200) }; } finally { clearTimeout(timer); }
    }
    if (p.local && !(await localUp(p))) return { ok: null, note: `${p.name} is not running` };
    const r = await tryModel(p, t.model, cfg, { timeout: 20_000, full: true });
    if (r.state === 'ok') return { ok: true, note: 'Answers' };
    // The same model elsewhere only counts once it has answered too.
    let twin; for (let i = 0; i < 3 && (twin = twinOf(t, cfg)); i++) { const x = await tryModel(byId(twin.provider), twin.model, cfg, { timeout: 20_000, full: true }); if (x.state === 'ok') break; if (!x.state) { twin = null; break; } }
    const refused = r.status === 401 || r.status === 403;
    return { ok: twin ? null : false, note: WHY[r.status] || `The provider answered with error ${r.status}`, refused, twin: twin && `${byId(twin.provider).name} answers with the same model instead` };
  }

  const api = {
    'GET /api/state': async () => state(),
    'GET /api/models': async (q) => { const p = byId(q.get('provider')); if (!p) throw new Error('Unknown provider'); return { models: await listModels(p, cfg) }; },
    /** Every model you can pick right now, grouped by provider, for the model menu. */
    'GET /api/catalog': async () => {
      const groups = await Promise.all(PROVIDERS.map(async (p) => {
        const ok = p.local ? await localUp(p) : ready(p, cfg);
        const models = offered(p, ok ? await listModels(p, cfg) : p.models.slice());
        const health = {}; for (const m of models) { const s = healthOf({ provider: p.id, model: m }); if (s) health[m] = { state: s.state, ms: s.ms }; }
        return { id: p.id, name: p.name, free: p.free, ready: ok, engine: p.engine || null, local: !!p.local, signup: p.signup, models: sortByHealth(p.id, models), community: models.filter(isCommunity), health, ...(p.engine === 'claude' || p.engine === 'member' ? { info: Object.fromEntries((p.engine === 'claude' ? claudePlan() : memberModels(p.id)).map((m) => [m.id, m])) } : {}), probe: ok && !!p.probe, stale: ok && needsCheck(p, models) };
      }));
      return { groups };
    },
    /** Try every model of one provider with a tiny request, to see which ones answer. */
    'POST /api/models/check': async (b) => {
      const p = byId(b.provider);
      if (!p?.probe || !ready(p, cfg)) throw new Error('These models can not be checked');
      const list = await checkModels(p, cfg);
      return { ok: list.filter((m) => m.state === 'ok').length, total: list.length };
    },
    /** Everything worth testing, in the order it is used. The page asks for each one by its id, so results show as they come. */
    'GET /api/test': async () => ({ items: await testList() }),
    'POST /api/test': async (b) => { const t = (await testList()).find((x) => x.id === b.id); if (!t) throw new Error('Unknown test'); const at = Date.now(); const r = await runTest(t); return { ms: Date.now() - at, ...r }; },
    /** Memberships, each through the company's own program. Linking only asks that program who is signed in; signing in stays with the user. */
    'GET /api/members': async () => ({ members: memberList() }),
    'POST /api/members/link': async (b) => { const m = await linkMember(String(b.id || ''), { secretNames: keyNames() }); return { member: m, members: memberList(), state: await state() }; },
    'POST /api/members/unlink': async (b) => { unlinkMember(String(b.id || '')); return { members: memberList(), state: await state() }; },
    'GET /api/claude': async () => ({ ...(await claudeStatus()), chats: !!cfg.brain?.claude, history: hasClaude() }),
    /** One press: show its chats and give it the shared board. Signing in stays with the user. */
    'POST /api/claude/connect': async () => {
      const st = await claudeStatus();
      if (!st.installed) throw new Error('Claude Code is not installed on this computer');
      if (hasClaude()) { cfg = update((x) => { (x.brain ||= {}).claude = true; }); for (const c of chats.values()) c.cfg = cfg; follow(); }
      const board = st.board || (st.signedIn && await linkBoard(path.join(UI, '..', 'bin', 'conduit.js')));
      return { ...st, board, chats: !!cfg.brain?.claude, history: hasClaude() };
    },
    /** Carry on with a Claude Code chat inside Conduit, as a copy, so a window that still has it open is not disturbed. */
    'POST /api/claude/continue': async (b) => {
      const id = String(b.id || ''); if (!/^claude-[\w-]{1,80}$/.test(id) || !cfg.brain?.claude) throw new Error('That chat is gone');
      const c = await recall(project, id, { claude: true });
      if (realPath(c.folder || '').toLowerCase() !== realPath(project).toLowerCase()) throw new Error(`That chat belongs to another folder: ${plain(c.folder)}`);
      const a = await newChat({ route: [{ provider: 'claude', model: 'default' }, ...(await defaultRoute(cfg)).filter((r) => r.provider !== 'claude')] });
      a.title = c.title; if (c.first) a.messages.push({ role: 'user', content: c.first }); if (c.last) a.messages.push({ role: 'assistant', content: c.last, via: { provider: 'claude', model: 'default' } });
      a.engineSession = { claude: id.slice(7) }; a.engineSeen = { claude: a.messages.length }; a.fork = true; a.save(); broadcast('chats', chatList());
      return { id: a.id };
    },
    'GET /api/files': async (q) => {
      const dir = inProject(q.get('dir') || '.');
      const entries = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => !SKIP.has(e.name))
        .map((e) => ({ name: e.name, dir: e.isDirectory(), path: path.relative(project, path.join(dir, e.name)).split(path.sep).join('/') }))
        .sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name));
      return { entries };
    },
    'GET /api/file': async (q) => {
      const file = inProject(q.get('path') || '');
      const { size } = fs.statSync(file);
      if (size > 1_500_000) return { path: q.get('path'), binary: true, size };
      const buf = fs.readFileSync(file);
      if (buf.subarray(0, 8000).includes(0)) return { path: q.get('path'), binary: true, size: buf.length };
      const text = buf.toString('utf8');
      // Saving a file that is not UTF-8 as if it were would damage it, so the editor only shows it.
      return { path: q.get('path'), text, rev: revOf(file), readOnly: !Buffer.from(text, 'utf8').equals(buf) };
    },
    'POST /api/file/save': async (b) => {
      const file = inProject(String(b.path || ''));
      if (!fs.existsSync(file)) throw new Error('That file does not exist');
      if (fs.statSync(file).isDirectory()) throw new Error('That is a folder');
      if (b.rev && b.rev !== revOf(file)) throw new Error('This file changed on disk since you opened it');
      fs.writeFileSync(file, String(b.text ?? ''), 'utf8');
      return { ok: true, rev: revOf(file) };
    },
    'POST /api/file/new': async (b) => {
      const full = changeable(b.path);
      if (fs.existsSync(full)) throw new Error('That name is already taken');
      if (b.dir) fs.mkdirSync(full, { recursive: true });
      else { fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, '', { flag: 'wx' }); }
      return { path: rel(full) };
    },
    'POST /api/file/move': async (b) => {
      const from = changeable(b.from), to = changeable(b.to);
      if (fs.existsSync(to) && from.toLowerCase() !== to.toLowerCase()) throw new Error('That name is already taken');
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.renameSync(from, to);
      return { path: rel(to) };
    },
    'POST /api/file/delete': async (b) => { const r = trash(pathList(b.paths)); return { undo: r.id, count: r.items.length, failed: failures(r.failed) }; },
    'POST /api/undo': async (b) => {
      const back = gone.get(b.id);
      if (back) { gone.delete(b.id); for (const s of back) saveSession(s); broadcast('chats', chatList()); return { count: back.length }; }
      return { count: restore(b.id, (p) => { try { changeable(p); return true; } catch { return false; } }) };
    },
    'GET /api/filelist': async () => ({ files: await search({ kind: 'list', root: project }) }),
    'POST /api/search': async (b) => {
      const q = String(b.q || '');
      if (!q || q.length > 500) throw new Error('Type something to search for');
      const out = await search({ kind: 'grep', root: project, pattern: b.regex ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), ignoreCase: !b.matchCase });
      const hits = [];
      for (const l of out.split('\n')) { const m = l.match(/^(.+?):(\d+): (.*)$/); if (m) hits.push({ path: m[1], line: +m[2], text: m[3] }); }
      return { hits, more: hits.length >= 250 };
    },
    'GET /api/git': async () => {
      const check = await git('rev-parse', '--is-inside-work-tree');
      if (check.code !== 0 || check.out.trim() !== 'true') return { repo: false, files: [], reason: /settings start/.test(check.err) ? check.err : '' };
      const [files, br] = await Promise.all([changed(), git('branch', '--show-current')]);
      return { repo: true, branch: br.out.trim() || 'HEAD', files: files.map(({ path, status, staged }) => ({ path, status, staged })) };
    },
    'POST /api/git/diff': async (b) => {
      const rel = String(b.path || '');
      const full = inProject(rel);
      const d = await git('diff', '--no-color', '--no-ext-diff', '--no-textconv', '--ignore-submodules=dirty', 'HEAD', '--', rel);
      let text = d.out, untracked = false;
      if (d.code !== 0 || !text.trim()) {
        const st = await git('status', '--porcelain=v1', '-z', '--ignore-submodules=dirty', '--', rel);
        if (st.out.startsWith('??')) { untracked = true; try { text = fs.readFileSync(full, 'utf8'); } catch { text = ''; } } else text = d.out;
      }
      return { path: rel, text, untracked };
    },
    /** Put many files back to the last commit. What they held goes to the trash first, so this can be undone. */
    'POST /api/git/discard': async (b) => {
      pathList(b.paths);
      const now = new Map((await changed()).map((f) => [f.path, f]));
      const names = [...new Set(b.paths.map((p) => rel(changeable(p))))].filter((n) => now.has(n));
      if (!names.length) throw new Error('Those files have no changes');
      const saved = trash(names.map(changeable).filter((f) => fs.existsSync(f)));
      // Git knows nothing about a brand-new file, so moving it away is all there is to do.
      const back = names.filter((n) => now.get(n).status !== 'N' && !saved.failed.some((f) => rel(f.from) === n)).flatMap((n) => (now.get(n).from ? [n, now.get(n).from] : [n]));
      for (let i = 0; i < back.length; i += 100) {
        const r = await git('restore', '--staged', '--worktree', '--source=HEAD', '--', ...back.slice(i, i + 100));
        if (r.code !== 0) { if (saved.id) restore(saved.id); throw new Error((r.err || r.out).trim() || 'Could not discard these changes'); }
      }
      return { undo: saved.id, count: names.length - saved.failed.length, failed: failures(saved.failed) };
    },
    /** The terminal panel: one command at a time, shown as it prints, until it ends or is stopped. */
    'POST /api/term/run': async (b) => {
      const command = String(b.command || '').trim();
      if (!command) throw new Error('Type a command');
      if (command.length > 4000) throw new Error('Command is too long');
      if (term) throw new Error('A command is already running. Stop it first.');
      const child = term = spawn(SHELL.cmd, SHELL.args(command), { cwd: project, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: childEnv(keyNames()) });
      let buf = '', sent = 0, timer = null;
      const flush = () => { clearTimeout(timer); timer = null; if (buf) broadcast('term_output', { data: plain(buf) }); buf = ''; };
      const add = (d) => { if (sent > 5_000_000) return; const t = String(d); sent += t.length; buf += t; if (sent > 5_000_000) buf += '\n(too much output, the rest is not shown)\n'; timer ||= setTimeout(flush, 60); };
      child.stdout.on('data', add); child.stderr.on('data', add);
      let ended = false;
      const end = (code, error) => { if (ended) return; ended = true; flush(); if (term === child) term = null; broadcast('term_done', { code, error }); };
      child.since = Date.now(); child.finish = end;
      child.on('error', (e) => end(-1, e.message)); child.on('close', (code) => end(code));
      return { ok: true };
    },
    'POST /api/term/stop': async () => {
      const child = term;
      if (!child) return { ok: true };
      // In its first moment the shell has not started the command yet, and killing it then would leave the command behind.
      const early = child.since + 700 - Date.now();
      if (early > 0) await new Promise((ok) => setTimeout(ok, early));
      killTree(child);
      // Something it left in the background can keep the output open. The panel should not wait for that.
      setTimeout(() => { if (term === child) { child.stdout.destroy(); child.stderr.destroy(); child.finish(-1); } }, 1500);
      return { ok: true };
    },
    'POST /api/chat/new': async (b) => { const a = await newChat({ route: cleanRoute(b.route), mode: b.mode }); broadcast('chats', chatList()); return { id: a.id, route: routeView(a.route), mode: a.mode }; },
    'POST /api/chat/open': async (b) => {
      if (chats.has(b.id)) return { id: b.id };
      const s = loadSession(b.id); if (!s) throw new Error('Conversation not found');
      const base = await defaultRoute(cfg);
      // A chat Claude was answering stays with Claude.
      const own = cleanRoute(s.route);
      const route = own.length ? own : s.via?.provider === 'claude' ? [s.via, ...base.filter((r) => r.provider !== 'claude')] : base;
      wire(new Agent({ cwd: project, cfg, route: route.map((r) => ({ ...r })), mode: MODES.includes(s.mode) ? s.mode : 'ask', session: s }));
      return { id: b.id };
    },
    'POST /api/chat/history': async (b) => { const a = chatOf(b.id); return { messages: a.messages, route: routeView(a.route), mode: a.mode, busy: a.busy, via: a.via || null, title: a.title, usage: a.usage, asks: [...a.asking.values()], turns: a.turns.map((t) => ({ turn: t.id, changed: t.files.map((f) => a.short(f.file)) })) }; },
    /** Put back the files one answer changed. */
    'POST /api/chat/undo': async (b) => chatOf(b.id).undoTurn(b.turn ? String(b.turn) : undefined),
    'POST /api/chat/rename': async (b) => {
      const title = String(b.title || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (!title) throw new Error('Title is empty');
      const a = chats.get(b.id);
      if (a) { a.title = title; a.save(); }
      else {
        const s = loadSession(b.id);
        if (!s) throw new Error('Conversation not found');
        saveSession({ ...s, title, updated: Date.now() });
      }
      broadcast('chats', chatList());
      return { ok: true, title };
    },
    'POST /api/chat/delete': async (b) => {
      const ids = Array.isArray(b.ids) ? b.ids.slice(0, 5000) : [b.id];
      if (ids.length === 1 && chats.get(ids[0])?.busy) throw new Error('Stop the chat first');
      const kept = []; let count = 0, busy = 0;
      for (const id of ids) {
        const a = chats.get(id);
        if (a?.busy) { busy++; continue; }
        if (a) { a.save(); chats.delete(id); for (const [pid] of a.pending) a.answer(pid, 'no'); }
        const s = loadSession(id);
        if (s) kept.push(s);
        if (deleteSession(id) || a) count++;
      }
      // Held in memory only: undo works until the app closes, and then the chats are really gone.
      const undo = kept.length ? 'chats-' + randomBytes(8).toString('hex') : null;
      if (undo) { gone.set(undo, kept); if (gone.size > 5) gone.delete(gone.keys().next().value); }
      broadcast('chats', chatList());
      return { ok: true, undo, count, busy };
    },
    'POST /api/chat/regenerate': async (b) => {
      const a = chatOf(b.id);
      if (a.busy) throw new Error('Still working on the last message.');
      const plan = a.regenPlan();
      // Asked first, so the page can check with the user before anything is thrown away.
      if (b.check) return { touched: plan.touched, lost: plan.lost, ran: plan.ran };
      let first;
      if (b.first) { [first] = cleanRoute([b.first]); if (!first) throw new Error('That model is not ready to use'); }
      a.regen(b.text === undefined ? undefined : String(b.text), { first }).catch((e) => broadcast('error', { message: e.message }, a.id));
      setTimeout(() => broadcast('chats', chatList()), 50);
      return { ok: true };
    },
    'POST /api/chat/send': async (b) => {
      const a = chatOf(b.id);
      if (!String(b.text || '').trim()) throw new Error('Empty message');
      a.send(String(b.text)).catch((e) => broadcast('error', { message: e.message }, a.id));
      setTimeout(() => broadcast('chats', chatList()), 50);
      return { ok: true };
    },
    'POST /api/chat/compact': async (b) => {
      const a = chatOf(b.id), run = a.compact();
      broadcast('chats', chatList());
      try { return await run; } finally { broadcast('chats', chatList()); }
    },
    /** The command that checks this project after edits. It is kept in the user's settings, never read from the project. */
    'GET /api/check': async () => { const c = checkFor(cfg, project); return { command: c?.command || '', changed: !!c && c.scripts !== scriptsHash(project), suggest: suggestChecks(project) }; },
    'POST /api/check': async (b) => {
      cfg = update((x) => { setCheck(x, project, b.command); });
      for (const c of chats.values()) c.cfg = cfg;
      return { command: checkFor(cfg, project)?.command || '' };
    },
    'POST /api/chat/abort': async (b) => { chatOf(b.id).abort(); return { ok: true }; },
    'POST /api/chat/answer': async (b) => { if (!['yes', 'always', 'no'].includes(b.answer)) throw new Error('Unknown answer'); chatOf(b.id).answer(String(b.pid), b.answer); return { ok: true }; },
    'POST /api/chat/route': async (b) => {
      const a = chatOf(b.id); a.route = cleanRoute(b.route); a.via = null;
      if (b.remember) { cfg = update((x) => { x.route = a.route; }); for (const c of chats.values()) c.cfg = cfg; }
      return { route: routeView(a.route) };
    },
    'POST /api/chat/mode': async (b) => {
      if (!MODES.includes(b.mode)) throw new Error('Unknown mode');
      const a = chatOf(b.id); a.mode = b.mode; a.save(); // for this chat only: Auto here must not switch on Auto everywhere
      return { mode: a.mode };
    },
    'POST /api/chat/close': async (b) => { const a = chats.get(b.id); if (a?.busy) throw new Error('Stop it first'); a?.save(); chats.delete(b.id); broadcast('chats', chatList()); return { ok: true }; },
    'POST /api/defaults': async (b) => {
      cfg = update((x) => { if (b.route) x.route = cleanRoute(b.route); if (b.helper) x.helper = cleanRoute(b.helper); if (MODES.includes(b.mode)) x.mode = b.mode; });
      for (const c of chats.values()) c.cfg = cfg;
      return state();
    },
    'POST /api/key': async (b) => {
      const p = byId(b.provider);
      if (!p || p.keyless) throw new Error('Unknown provider');
      let before; // Read from the file, since the terminal app may have changed it.
      cfg = update((x) => {
        x.keys ||= {}; before = x.keys[p.id];
        if (b.key) x.keys[p.id] = String(b.key).trim(); else delete x.keys[p.id];
        for (const [k, v] of Object.entries(b.extra || {})) if ((p.extraEnv || []).includes(k)) (x.extra ||= {})[k] = String(v).trim();
      });
      if (b.key) {
        const v = await verifyProvider(p, cfg, { timeout: 12_000 });
        if (!v.ok) {
          // A key that was refused must not cost the user the one that worked.
          cfg = update((x) => { if (before) x.keys[p.id] = before; else delete x.keys?.[p.id]; });
          throw new Error(`${p.name}: ${v.note}`);
        }
      }
      for (const c of chats.values()) c.cfg = cfg;
      return state();
    },
    /** Folders that already have chats, latest first. */
    'GET /api/projects': async () => {
      const seen = new Map();
      for (const s of listSessions()) if (s.cwd && !seen.has(path.resolve(s.cwd).toLowerCase())) seen.set(path.resolve(s.cwd).toLowerCase(), path.resolve(s.cwd));
      seen.delete(project.toLowerCase());
      return { projects: [...seen.values()].filter((d) => { try { return fs.statSync(d).isDirectory(); } catch { return false; } }).slice(0, 12) };
    },
    'POST /api/cwd': async (b) => {
      if ([...chats.values()].some((a) => a.busy)) throw new Error('Stop the running chats first');
      if (crewCtl) throw new Error('Stop the running hand-off first');
      if (jobList().some((j) => /working|asking/.test(j.state))) throw new Error('Stop the working agents first');
      if (term) throw new Error('Stop the command in the terminal first');
      const dir = path.resolve(String(b.path || '').replace(/^~(?=$|[\\/])/, os.homedir()));
      if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error('That folder does not exist');
      for (const a of chats.values()) a.save();
      chats.clear(); jobs.clear(); edits.clear(); project = dir; follow();
      try { fs.writeFileSync(path.join(HOME, 'last-project.txt'), dir); } catch {} // the desktop app opens here next time
      return state();
    },
    'POST /api/hand': async (b) => {
      if (crewCtl) throw new Error('Another agent is already working');
      crewCtl = new AbortController();
      const id = 'crew-' + Date.now();
      broadcast('crew_start', { id, agent: b.agent, task: b.task });
      runHeadless(b.agent, String(b.task || ''), { cwd: project, signal: crewCtl.signal, onData: (d) => broadcast('crew_output', { id, data: plain(d) }) })
        .then((code) => broadcast('crew_done', { id, code }))
        .catch((e) => broadcast('crew_done', { id, error: e.message }))
        .finally(() => { crewCtl = null; });
      return { ok: true, id };
    },
    'POST /api/hand/stop': async () => { crewCtl?.abort(); return { ok: true }; },
    'GET /api/brain': async (q) => {
      const r = await brain(project, { claude: !!cfg.brain?.claude, q: String(q.get('q') || '').slice(0, 200) });
      // Claude's copy of a chat that is open here is the same chat.
      const own = new Set([...chats.values()].map((a) => 'claude-' + a.engineSession.claude)); r.chats = r.chats.filter((c) => !own.has(c.id));
      return { ...r, claude: { found: hasClaude(), on: !!cfg.brain?.claude } };
    },
    'GET /api/brain/map': async () => { const g = await git('ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '.'); return search({ kind: 'map', root: project, list: g.code === 0 && g.out ? g.out.split('\0').slice(0, -1) : null }); },
    'GET /api/brain/chat': async (q) => recall(project, String(q.get('id')), { claude: !!cfg.brain?.claude }),
    'POST /api/brain/claude': async (b) => { cfg = update((x) => { (x.brain ||= {}).claude = b.on === true; }); for (const c of chats.values()) c.cfg = cfg; follow(); return { on: cfg.brain.claude }; },
    'GET /api/team': async () => ({ agents: await agentList(), jobs: jobList(), board: readBoard(project) }),
    'POST /api/team/run': async (b) => {
      const task = String(b.task || '').trim();
      if (!task) throw new Error('Write the job first');
      if (task.length > 50_000) throw new Error('That job is too long. Point to files instead of pasting them.');
      return startJob({ agent: String(b.agent), task, edit: b.edit === true });
    },
    'POST /api/team/stop': async (b) => { const j = jobs.get(String(b.id)); if (!j) throw new Error('That job is gone'); j.stop(); return { ok: true }; },
    'POST /api/team/post': async (b) => { const n = post(project, { from: 'You', text: String(b.text || '') }); board(); return n; },
    'POST /api/team/clear': async () => { clearBoard(project); board(); return { ok: true }; },
    'POST /api/open': async (b) => { openWindow(b.agent, project); return { ok: true }; },
  };


  const server = http.createServer((req, res) => { handle(req, res).catch(() => { try { res.destroy(); } catch {} }); });
  server.requestTimeout = 60_000;

  async function handle(req, res) {
    const send = (code, body, type = 'application/json') => { res.writeHead(code, { ...HEADERS, 'content-type': type }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
    // The exact address only: this stops another site from pointing its own name at this computer (DNS rebinding).
    const at = server.address().port;
    const host = req.headers.host;
    if (host !== `127.0.0.1:${at}` && host !== `localhost:${at}`) return send(403, { error: 'Wrong address' });
    let url; try { url = new URL(req.url, `http://${host}`); } catch { return send(400, { error: 'Bad address' }); }

    if (url.pathname.startsWith('/api/')) {
      // Requests started by another web page are refused before anything else is looked at.
      const origin = req.headers.origin, site = req.headers['sec-fetch-site'];
      if ((origin && origin !== `http://${host}`) || (site && site !== 'same-origin' && site !== 'none')) return send(403, { error: 'Not from here' });
      const login = req.method === 'POST' && url.pathname === '/api/login';
      if (!login && !sameText(req.headers['x-conduit-token'], token)) return send(401, { error: 'Missing or wrong token' });
      if (req.method === 'GET' && url.pathname === '/api/events') {
        if (clients.size >= 20) return send(429, { error: 'Too many windows' });
        res.writeHead(200, { ...HEADERS, 'content-type': 'text/event-stream', connection: 'keep-alive' });
        res.write(': hi\n\n');
        clients.add(res);
        const ping = setInterval(() => res.write(': ping\n\n'), 20_000);
        res.on('close', () => { clients.delete(res); clearInterval(ping); });
        return;
      }
      const name = `${req.method} ${url.pathname}`;
      const fn = Object.hasOwn(api, name) ? api[name] : null;
      if (!fn && !login) return send(404, { error: 'Not found' });
      let body = {};
      if (req.method === 'POST') {
        if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return send(415, { error: 'Send JSON' });
        const parts = []; let size = 0;
        for await (const chunk of req) { size += chunk.length; if (size > (login ? 1000 : 4_000_000)) return send(413, { error: 'Too large' }); parts.push(chunk); }
        try { body = size ? JSON.parse(Buffer.concat(parts).toString('utf8')) : {}; } catch { return send(400, { error: 'Bad JSON' }); }
        if (!body || typeof body !== 'object' || Array.isArray(body)) return send(400, { error: 'Bad JSON' });
      }
      if (login) {
        const good = codes.get(String(body.code)) > Date.now();
        codes.delete(String(body.code));
        return good ? send(200, { token }) : send(401, { error: 'This link was already used. Run conduit app again.' });
      }
      let out;
      try { out = await fn(req.method === 'GET' ? url.searchParams : body); }
      catch (e) { return send(400, { error: plain(e.message) }); }
      return send(200, out);
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'Not allowed', 'text/plain');
    let file; try { file = path.resolve(UI, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1))); } catch { return send(400, 'Bad address', 'text/plain'); }
    const type = TYPES[path.extname(file)];
    if (!type || !file.startsWith(UI + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(404, 'Not found', 'text/plain');
    send(200, fs.readFileSync(file), type);
  }

  server.keepAliveTimeout = 65_000; // the window keeps its connection between clicks
  await new Promise((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', ok); });
  if (!quiet) console.log(`\n  ${APP} is running in its own window. Keep this terminal open.\n  If no window opened, use this link once: ${link()}\n`);
  if (open) openAppWindow(link());
  follow();
  const close = () => { unfollow?.(); fs.unwatchFile(watched, board); for (const j of jobs.values()) j.stop(); for (const a of chats.values()) { a.abort(); a.save(); } crewCtl?.abort(); killTree(term); server.close(); server.closeAllConnections(); };
  return { get url() { return link(); }, token, server, port: server.address().port, close };
}

/** Open the page as an app window (no tabs or address bar) with Edge or Chrome, else the default browser. */
export function openAppWindow(url) {
  if (process.env.CONDUIT_NO_BROWSER) return;
  const candidates = process.platform === 'win32'
    ? [
      path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft/Edge/Application/msedge.exe'),
      path.join(process.env.ProgramFiles || '', 'Microsoft/Edge/Application/msedge.exe'),
      path.join(process.env.ProgramFiles || '', 'Google/Chrome/Application/chrome.exe'),
      path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
    ]
    : process.platform === 'darwin'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
      : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];
  const browser = candidates.find((p) => path.isAbsolute(p) && fs.existsSync(p));
  const profile = path.join(HOME, 'window');
  if (browser) {
    spawn(browser, [`--app=${url}`, `--user-data-dir=${profile}`, '--window-size=1440,920', '--no-first-run', '--no-default-browser-check'], { detached: true, stdio: 'ignore' }).unref();
  } else openUrl(url);
}
