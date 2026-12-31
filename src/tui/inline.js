// Inline terminal app: stays in the normal terminal scrollback (no alternate screen),
// streams answers and tool activity, and keeps an editable prompt at the bottom.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { Agent, defaultRoute } from '../agent.js';
import { checkModels, healthOf, healthWord, needsCheck, offered, sortByHealth } from '../health.js';
import { PROVIDERS, keyNames, byId, ready, listModels, localUp, useCustom, verifyProvider, modelAllowed, keySource, pruneRoute } from '../providers.js';
import { loadConfig, update, configPath, listSessions, loadSession, HOME } from '../config.js';
import { detect } from '../crew.js';
import { linkMember, memberList, memberModel, unlinkMember } from '../engines/members.js';
import { checkFor, setCheck, suggestChecks } from '../check.js';
import { APP, VERSION } from '../meta.js';
import { TOOLS } from '../tools.js';
import { c, T, fg, width, cut, pad, wrap, diffLines, hunks } from './text.js';
import { wordmark, wiring, setLive } from './brand.js';
import { openUrl, copyText, plain, childEnv } from '../safe.js';

const MODES = {
  ask: { label: 'Build', hex: '#EEEEEE', note: 'asks before edits and commands' },
  auto: { label: 'Auto', hex: T.warn, note: 'works without asking, except for risky steps' },
  plan: { label: 'Plan', hex: T.teal, note: 'only reads, answers with a plan' },
};
const MODE_ORDER = ['ask', 'auto', 'plan'];
const modeOf = (m) => MODES[m] || MODES.ask;

const COMMANDS = [
  ['/model', 'switch model (or /model provider/model)'],
  ['/fallback', 'add a backup model for limits'],
  ['/route', 'show, remove or reorder models on the route'],
  ['/helper', 'model for helper agents'],
  ['/setup', 'set up free models and keys'],
  ['/key', 'save one API key'],
  ['/link', 'use a membership: ChatGPT, Copilot, Google, Kimi'],
  ['/unlink', 'stop using a membership'],
  ['/providers', 'every free provider and its status'],
  ['/mode', 'switch between Build, Auto and Plan'],
  ['/new', 'start a new session'],
  ['/sessions', 'open a past session'],
  ['/rename', 'rename this session'],
  ['/undo', 'undo the last file change'],
  ['/diff', 'files changed in this session'],
  ['/copy', 'copy the last answer'],
  ['/export', 'save this session as Markdown'],
  ['/compact', 'turn the earlier part into short notes'],
  ['/check', 'command that checks this project after edits'],
  ['/init', 'write an AGENTS.md for this project'],
  ['/review', 'review uncommitted changes'],
  ['/status', 'version, folder, models and keys'],
  ['/doctor', 'check keys, timeouts and the route'],
  ['/agents', 'other coding agents on this computer'],
  ['/app', 'open the desktop app'],
  ['/help', 'keys and commands'],
  ['/exit', 'quit'],
];

const short = (m) => String(m || '').replace(/^.*\//, '').replace(/:free$/, '');
const home = (p) => (p.toLowerCase().startsWith(os.homedir().toLowerCase()) ? '~' + p.slice(os.homedir().length) : p);
const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 3600 ? `${Math.max(1, Math.round(s / 60))}m ago` : s < 86400 ? `${Math.round(s / 3600)}h ago` : `${Math.round(s / 86400)}d ago`; };
const fmtK = (n) => (n >= 1e6 ? (n / 1e6).toFixed(n % 1e6 ? 1 : 0) + 'M' : n >= 1000 ? (n / 1000).toFixed(n >= 10_000 ? 0 : 1) + 'k' : String(n || 0));
const ctxOf = (a) => a.context || (a.messages.length ? Math.round(JSON.stringify(a.messages).length / 4) : 0);


const INLINE = {
  read_file: ['→', 'Read'], list_dir: ['→', 'List'], glob: ['✱', 'Glob'], grep: ['✱', 'Grep'],
  outline: ['→', 'Outline'], check: ['✱', 'Check'], web_fetch: ['%', 'WebFetch'], task: ['◉', 'Task'], todo: ['⚙', 'Todos'],
};

export async function inline({ cwd = process.cwd(), mode, model, initial, resume, cfg: providedCfg, route: providedRoute, stdin = process.stdin, stdout = process.stdout, input = stdin, output = stdout } = {}) {
  let cfg = providedCfg || loadConfig();
  useCustom(cfg);
  let baseRoute = providedRoute ? pruneRoute(providedRoute, cfg) : await defaultRoute(cfg);
  if (model) baseRoute = pruneRoute([model, ...baseRoute], cfg);
  const session = resume ? (resume === true ? listSessions(cwd)[0] : loadSession(resume)) : null;

  const S = {
    busy: false, closed: false, queue: [], tools: new Map(), changes: new Map(), undo: [], lastAnswer: '',
    expect: null, lastCtrlC: 0, t0: 0, chars: 0, turnTok: 0, turnAnswer: '', streamOpen: false, streamLast: '',
    helpers: 0, resolveExit: null,
  };
  let rl;
  let agent;
  const cols = () => Math.max(20, Math.min(stdout.columns || 100, 140));
  const color = (hex, s) => fg(hex)(s);
  const out = (s = '') => stdout.write(s + '\n');
  const rel = (p) => { if (!p) return ''; const r = path.relative(cwd, path.resolve(cwd, p)); return r && !r.startsWith('..') && !path.isAbsolute(r) ? r.split(path.sep).join('/') : p; };

  function flushStream() {
    if (S.streamOpen && S.streamLast !== '\n') stdout.write('\n');
    S.streamOpen = false;
    S.streamLast = '';
  }
  function note(text, hex = T.dim, icon = '•') {
    flushStream();
    out(`  ${color(hex, icon)} ${c.soft(text)}`);
  }

  function userBlock(text) {
    flushStream();
    const bar = color(modeOf(agent.mode).hex, '┃');
    const rows = text.split('\n');
    out();
    rows.forEach((line, i) => out(`${bar} ${i === 0 ? color(modeOf(agent.mode).hex, '❯') + ' ' : '  '}${c.text(line)}`));
    out();
  }

  // ---------- welcome banner (Claude Code / OpenCode style start panel) ----------
  function welcome(firstRun, modelArg) {
    const w = Math.max(14, Math.min((stdout.columns || 100) - 4, 96));
    const m = modeOf(agent.mode);
    const lines = ['', ...((w >= 46 && wordmark(APP)) || [c.bold(c.text(APP))]), ''];
    if (agent.route.length) lines.push(...wiring(agent.route, { live: agent.route[0], w, max: 5 }));
    else lines.push(c.warn('No model is connected yet.'));
    lines.push('', cut(`${color(m.hex, m.label)} ${c.dim(m.note)}`, w), c.faint(cut(`${home(cwd)}  v${VERSION}  inline`, w)), cut(`${c.text('/help')} ${c.dim('commands')}   ${c.text('@')} ${c.dim('add a file')}   ${c.text('!')} ${c.dim('run a shell command')}`, w));
    if (firstRun && !modelArg) lines.push('', ...wrap(c.dim('/setup adds free keys, or /model picks a model. OpenCode models need no key.'), w));
    lines.push('');
    out('\n  ' + lines.join('\n  '));
  }

  function promptStr() {
    setLive(agent.via || agent.route[0]);
    const m = modeOf(agent.mode);
    const r = agent.via || agent.route[0];
    const modelText = r ? `${short(r.model)} ${c.dim('·')} ${c.dim(byId(r.provider)?.name || r.provider)}${agent.route.length > 1 ? c.faint(` +${agent.route.length - 1}`) : ''}` : c.err('no model');
    return `${color(m.hex, '●')} ${color(m.hex, m.label)}  ${modelText}  ${c.bold(color(m.hex, '❯'))} `;
  }
  function prompt() {
    if (S.closed || S.busy || S.expect) return;
    rl.setPrompt(promptStr());
    rl.prompt();
  }

  function ask(question) {
    flushStream();
    return new Promise((resolve) => {
      S.expect = { resolve };
      rl.setPrompt(question);
      rl.prompt();
    });
  }

  // ---------- agent events ----------
  function newAgent(sess) {
    const pickMode = (m) => (MODES[m] ? m : null);
    const startMode = pickMode(agent?.mode) || pickMode(mode) || pickMode(cfg.mode) || 'ask';
    const a = new Agent({ cwd, cfg, route: pruneRoute(baseRoute, cfg), mode: startMode, session: sess });
    a.on('text', (d) => {
      if (!S.streamOpen) { S.streamOpen = true; S.streamLast = ''; stdout.write(`  ${color(T.accent, '⏺')} `); }
      S.chars += d.length; S.turnAnswer += d;
      stdout.write(c.text(d));
      S.streamLast = d.slice(-1);
    });
    a.on('tool', onTool);
    a.on('tool_output', ({ id, data }) => { const t = S.tools.get(id); if (t) t.out += data; });
    a.on('tool_done', onToolDone);
    a.on('permission', (p) => { S.permChain = (S.permChain || Promise.resolve()).then(() => handlePermission(p)).catch(() => {}); });
    a.on('switch', (s) => {
      flushStream();
      const from = byId(s.from?.provider)?.name || s.from?.provider || 'The model';
      const to = byId(s.to?.provider)?.name || s.to?.provider;
      note(`${from}: ${s.reason}. Switched to ${to} · ${short(s.to?.model)}`, T.warn, '↷');
    });
    a.on('wait', (w) => { flushStream(); note(`Every model is at its limit. Trying ${short(w.via.model)} again in ${w.seconds}s`, T.warn, '△'); });
    a.on('notice', (m) => note(m, T.warn, '△'));
    a.on('usage', () => {});
    a.on('done', onDone);
    a.on('error', onError);
    return a;
  }

  function onTool(t) {
    flushStream();
    const st = { ...t, start: Date.now(), out: '' };
    if (t.name === 'edit_file' || t.name === 'write_file') {
      try {
        const file = path.resolve(cwd, t.target);
        st.before = fs.readFileSync(file, 'utf8');
        st.existed = true;
      } catch { st.before = ''; st.existed = false; }
    }
    S.tools.set(t.id, st);
    if (t.name === 'task') S.helpers++;
    const target = t.name === 'shell' ? t.target : t.name === 'grep' || t.name === 'glob' ? `"${t.target}"` : rel(t.target);
    const label = t.name === 'shell' ? 'Bash' : t.name === 'edit_file' ? 'Update' : t.name === 'write_file' ? 'Write' : (INLINE[t.name]?.[1] || t.name);
    out(`  ${color(T.accent, '⏺')} ${c.soft(label)}${c.faint('(')}${c.soft(cut(String(target || ''), cols() - label.length - 8))}${c.faint(')')}`);
  }

  function recordChange(t, st) {
    const fileRel = rel(t.diff.path);
    const d = diffLines(t.diff.old, t.diff.new);
    const add_ = d.filter((x) => x.t === '+').length, del = d.filter((x) => x.t === '-').length;
    const prev = S.changes.get(fileRel) || { add: 0, del: 0 };
    S.changes.set(fileRel, { add: prev.add + add_, del: prev.del + del });
    if (st && st.before !== undefined) {
      S.undo.push({ file: path.resolve(cwd, t.diff.path), before: st.before, existed: st.existed, path: fileRel });
    }
  }

  function onToolDone(t) {
    let st = S.tools.get(t.id);
    if (!st) { onTool(t); st = S.tools.get(t.id); }
    S.tools.delete(t.id);
    if (t.name === 'task') S.helpers = Math.max(0, S.helpers - 1);
    const res = String(t.result || '');
    const ms = Date.now() - st.start;
    if (t.ok && t.diff) recordChange(t, st);
    const pre = '  ';
    const gap = '     ';
    if (!t.ok) {
      const first = res.split('\n').find((l) => l.trim()) || 'failed';
      out(`${pre}${c.dim('⎿')}  ${c.err('✗ ' + cut(first, cols() - 12))}`);
      return;
    }
    if (t.name === 'shell') {
      const body = res.replace(/\n?\[exit code (\S+)\]$/, '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').split(/\r?\n/).filter((l) => l.trim() !== '');
      const code = res.match(/\[exit code (\S+)\]/)?.[1];
      const status = `${code && code !== '0' ? c.err(`exit ${code}`) : c.dim('exit 0')} ${c.faint('· ' + ms + 'ms')}`;
      if (!body.length) { out(`${pre}${c.dim('⎿')}  ${status}`); return; }
      body.slice(0, 10).forEach((l, i) => out(`${i === 0 ? `${pre}${c.dim('⎿')}  ` : gap}${c.soft(cut(l, cols() - 8))}`));
      if (body.length > 10) out(`${gap}${c.faint(`… ${body.length - 10} more lines`)}`);
      out(`${gap}${status}`);
      return;
    }
    if (INLINE[t.name]) {
      const [icon, label] = INLINE[t.name];
      const lines = res.split('\n').filter((l) => l.trim());
      let extra = '';
      if (t.name === 'read_file') extra = `${lines.length} lines`;
      else if (t.name === 'glob' || t.name === 'grep') extra = lines.length && !/^No (files|matches)/.test(lines[0]) ? `${lines.length} ${lines.length === 1 ? 'match' : 'matches'}` : 'no matches';
      else if (t.name === 'list_dir') extra = `${lines.length} items`;
      else if (t.name === 'check') extra = 'passed';
      else if (t.name === 'web_fetch') extra = res.split('\n')[0] || '';
      else if (t.name === 'task') extra = (res.match(/^Helper \(([^)]*)\)/)?.[1] || '').replace(/^.*\//, '');
      out(`${pre}${c.dim('⎿')}  ${c.dim(extra || label + ' done')} ${c.faint('· ' + ms + 'ms')}`);
      if (t.name === 'task') {
        const ans = res.replace(/^Helper \([^)]*\) answered:\n?/, '').split('\n').filter((l) => l.trim()).slice(0, 3);
        ans.forEach((l) => out(`${gap}${c.faint('↳')} ${c.dim(cut(l, cols() - 10))}`));
      }
      return;
    }
    if (t.diff) {
      const file = rel(t.diff.path);
      const isNew = t.name === 'write_file' && !t.diff.old;
      const d = diffLines(t.diff.old, t.diff.new);
      const adds = d.filter((x) => x.t === '+').length, dels = d.filter((x) => x.t === '-').length;
      const summary = isNew ? `Wrote ${adds} line${adds === 1 ? '' : 's'}` : `Added ${adds} line${adds === 1 ? '' : 's'}, removed ${dels} line${dels === 1 ? '' : 's'}`;
      out(`${pre}${c.dim('⎿')}  ${c.dim(summary)} ${c.faint('· ' + ms + 'ms')}`);
      let shown = 0;
      for (const x of hunks(d, 2)) {
        if (shown >= 18) { out(`${gap}${c.faint('…')}`); break; }
        if (x === null) { out(`${gap}${c.faint('⋯')}`); continue; }
        shown++;
        const colorFn = x.t === '+' ? c.addFg : x.t === '-' ? c.delFg : c.dim;
        out(colorFn(`${gap}${x.t} ${cut(x.s, cols() - 14)}`));
      }
      return;
    }
    out(`${pre}${c.dim('⎿')}  ${c.dim('done')} ${c.faint('· ' + ms + 'ms')}`);
  }

  function handlePermission(p) {
    flushStream();
    const title = p.kind === 'run' ? 'Run command' : p.kind === 'net' ? 'Fetch web page' : p.tool === 'write_file' ? 'Create file' : p.tool === 'read_file' || p.kind === 'read' ? 'Read file outside the project' : 'Edit file';
    out();
    out(`  ${c.warn('△')} ${c.bold(c.text('Permission required'))}  ${c.dim(title)}`);
    if (p.note) out(`    ${c.warn(p.note)}`);
    const pre = '    ';
    if (p.tool === 'edit_file' && p.args) {
      const rows = hunks(diffLines(p.args.old_string, p.args.new_string), 2);
      for (const x of rows.slice(0, 18)) {
        if (x === null) { out(`${pre}${c.faint('⋯')}`); continue; }
        const colorFn = x.t === '+' ? c.addFg : x.t === '-' ? c.delFg : c.dim;
        out(colorFn(`${pre}${x.t} ${cut(x.s, cols() - 10)}`));
      }
      if (rows.length > 18) out(`${pre}${c.warn(`${rows.length - 18} more lines not shown here`)}`);
    } else if (p.tool === 'write_file' && p.args) {
      String(p.args.content).split('\n').slice(0, 10).forEach((l) => out(`${pre}${c.soft(cut(l, cols() - 10))}`));
      const all = String(p.args.content).split('\n').length;
      if (all > 10) out(`${pre}${c.warn(`${all - 10} more lines not shown here`)}`);
    } else wrap(String(p.target || '').replace(/\n/g, ' ⏎ '), Math.max(8, cols() - 10)).forEach((l, i) => out(`${pre}${p.kind === 'run' && !i ? c.dim('$ ') : ''}${c.text(l)}`));
    return ask(`  ${c.warn('?')} Allow? ${c.dim('[y]es / [n]o' + (p.always ? ` / [a]lways for ${p.always}` : ''))}: `).then((raw) => {
      const a = raw === null ? 'n' : raw.trim().toLowerCase();
      const ans = a === 'a' || a === 'always' ? 'always' : a === 'y' || a === 'yes' ? 'yes' : 'no';
      if (ans === 'no') out(`  ${c.err('Rejected')}`);
      agent.answer(p.id, ans);
    });
  }

  function onDone(d) {
    flushStream();
    if (S.turnAnswer.trim()) S.lastAnswer = S.turnAnswer;
    const took = (Date.now() - S.t0) / 1000;
    const via = d.via ? `${short(d.via.model)} ${c.faint('·')} ${c.dim(byId(d.via.provider)?.name || d.via.provider)}` : '';
    const m = modeOf(agent.mode);
    const parts = [`${color(T.accent, '✻')} ${color(T.accent, `Worked for ${took.toFixed(1)}s`)}`, `${color(m.hex, '▣')} ${color(m.hex, m.label)}`, c.dim(via)];
    if (d.aborted) parts.push(c.warn('interrupted'));
    out();
    out(`  ${parts.filter(Boolean).join(` ${c.faint('·')} `)}`);
    S.busy = false;
    S.tools.clear();
    S.helpers = 0;
    if (S.queue.length) {
      const next = S.queue.shift();
      setTimeout(() => handleInput(next), 0);
    } else prompt();
  }

  function onError(e) {
    flushStream();
    S.busy = false; S.tools.clear();
    const msg = (e?.message || String(e)).split('\n')[0];
    let tip = '';
    if (/No model|No provider|route is empty/i.test(msg)) tip = 'Type /model to pick a model, or /setup. OpenCode models need no key.';
    else if (/401|403|key/i.test(msg)) tip = 'Check that key with /setup or /model.';
    else if (/429|limit/i.test(msg)) tip = 'Every model on the route is at its limit. Add a fallback with /fallback.';
    else if (/timed out|timeout/i.test(msg)) tip = 'That model did not answer in time; the next model on the route was tried.';
    out();
    out(`  ${c.err('Error:')} ${c.text(msg)}`);
    if (tip) out(`  ${c.dim(tip)}`);
    if (S.queue.length) setTimeout(() => handleInput(S.queue.shift()), 0);
    else prompt();
  }

  // ---------- sending ----------
  function submit(text) {
    if (S.busy) { S.queue.push(text); return; }
    userBlock(text);
    S.busy = true; S.t0 = Date.now(); S.turnTok = agent.usage.completion; S.chars = 0;
    S.turnAnswer = ''; S.streamOpen = false; S.streamLast = '';
    agent.send(text).catch(onError);
  }

  async function runBang(cmd) {
    flushStream();
    out(`  ${c.dim('$')} ${c.soft(cmd)}`);
    S.busy = true; S.t0 = Date.now();
    try {
      const result = plain(await TOOLS.shell.run({ command: cmd }, { env: childEnv(keyNames()), cwd }));
      const body = result.replace(/\n?\[exit code (\S+)\]$/, '').split(/\r?\n/).filter((l) => l.trim() !== '');
      body.slice(0, 20).forEach((l) => out(`    ${c.dim('│')} ${c.soft(cut(l, cols() - 10))}`));
      if (body.length > 20) out(`    ${c.dim('│')} ${c.faint(`… ${body.length - 20} more lines`)}`);
      agent.messages.push({ role: 'user', content: `I ran \`${cmd}\` myself:\n${result.slice(0, 4000)}` });
    } catch (e) { out(`    ${c.err('✗')} ${c.err(e.message)}`); }
    finally { S.busy = false; }
  }

  function replay(messages) {
    for (const m of messages) {
      if (m.auto) continue;
      if (m.role === 'user' && typeof m.content === 'string' && !m.content.startsWith('(I undid')) {
        userBlock(plain(m.content));
      } else if (m.role === 'assistant' && m.content?.trim()) {
        out(c.text(plain(m.content.trim())));
        out();
        S.lastAnswer = m.content;
      }
    }
  }

  // ---------- interactive commands ----------
  async function pickModel(title = 'Select model') {
    const query = await ask(`  ${c.dim(title)} ${c.dim('— search (name, provider), or enter for all:')} `);
    if (query === null) return null;
    const q = query.trim().toLowerCase();
    const groups = await Promise.all(PROVIDERS.map(async (p) => {
      const ok = p.local || p.engine ? await localUp(p) : ready(p, cfg);
      let models = [];
      if (ok) { try { models = await listModels(p, cfg); } catch { models = p.models.slice(); } }
      if (ok && needsCheck(p, models)) { out(`  ${c.dim(`Checking which ${p.name} models answer. This takes up to a minute.`)}`); try { await checkModels(p, cfg); } catch {} }
      return { p, ok, models: sortByHealth(p.id, offered(p, models)) };
    }));
    const items = [];
    for (const g of groups.filter((x) => x.ok)) {
      const visible = q ? g.models.filter((m) => `${g.p.name} ${g.p.id} ${m}`.toLowerCase().includes(q)) : g.models;
      for (const m of visible.slice(0, 40)) items.push({ provider: g.p.id, model: m, name: g.p.name });
    }
    if (!items.length) { out(c.warn('  No matching models for providers that are ready.')); return null; }
    const best = items.slice(0, 80);
    best.forEach((it, i) => out(`  ${c.primary(String(i + 1).padStart(3))}  ${pad(short(it.model), 34)} ${c.dim(it.name)}${healthWord(it) ? c.warn(`  ${healthWord(it)}`) : healthOf(it) ? c.dim('  answers') : ''}`));
    if (items.length > best.length) out(`  ${c.faint(`… ${items.length - best.length} more; type a provider/model or search more`)}`);
    const ans = await ask(`  ${c.primary('›')} Pick a number or provider/model: `);
    if (ans === null) return null;
    const v = ans.trim();
    if (!v) return null;
    const n = Number(v);
    if (Number.isInteger(n) && n >= 1 && n <= best.length) return best[n - 1];
    if (v.includes('/') && byId(v.split('/')[0])) {
      const p = byId(v.split('/')[0]), m = v.split('/').slice(1).join('/');
      if (!modelAllowed(p, m)) { out(c.err(`  ${p.name} does not offer that model on its free plan.`)); return null; }
      return { provider: p.id, model: m };
    }
    const hit = best.find((it) => it.model === v || it.model.endsWith('/' + v));
    if (hit) return hit;
    out(c.err('  No model matched that.'));
    return null;
  }

  function setFirst(r) {
    agent.route = pruneRoute([r, ...agent.route.filter((x) => !(x.provider === r.provider && x.model === r.model))], cfg);
    agent.via = null;
    cfg = update((x) => { x.route = agent.route; }); agent.cfg = cfg;
    note(`Model: ${short(r.model)} · ${byId(r.provider)?.name || r.provider}`, T.ok, '✓');
  }
  function addFallback(r) {
    agent.route = pruneRoute([...agent.route.filter((x) => !(x.provider === r.provider && x.model === r.model)), r], cfg);
    cfg = update((x) => { x.route = agent.route; }); agent.cfg = cfg;
    note(`Fallback added: ${short(r.model)}. Order: ${agent.route.map((x) => short(x.model)).join(' → ')}`, T.ok, '✓');
  }
  function saveRoute() {
    cfg = update((x) => { x.route = agent.route; }); agent.cfg = cfg; agent.via = null;
  }
  function setMode(m) {
    agent.mode = m;
    cfg = update((x) => { x.mode = m; }); agent.cfg = cfg;
  }

  async function saveKeyInteractive(p) {
    if (!p || p.keyless || p.local) { out(c.err('  Unknown provider.')); return; }
    if (p.signup) openUrl(p.signup);
    const key = await ask(`  ${p.name} API key${p.signup ? c.dim(` (sign-up page: ${p.signup})`) : ''}: `);
    if (key === null) return;
    const v = key.trim();
    if (!v) { out(c.dim('  Cancelled.')); return; }
    cfg = update((x) => { (x.keys ||= {})[p.id] = v; }); agent.cfg = cfg;
    for (const ev of p.extraEnv || []) {
      if (process.env[ev] || cfg.extra?.[ev]) continue;
      const extra = await ask(`  ${p.name} ${ev}: `);
      if (extra === null) return;
      if (extra.trim()) { cfg = update((x) => { (x.extra ||= {})[ev] = extra.trim(); }); agent.cfg = cfg; }
    }
    out(`  ${c.dim(`Checking ${p.name}…`)}`);
    const res = await verifyProvider(p, cfg, { timeout: 12_000 });
    if (!res.ok) { cfg = update((x) => { delete x.keys?.[p.id]; }); agent.cfg = cfg; }
    note(`${p.name}: ${res.note}`, res.ok ? T.ok : T.err, res.ok ? '✓' : '✗');
  }

  /** /link shows the memberships, /link chatgpt starts using one, /unlink chatgpt stops. */
  async function linkCommand(arg, off) {
    const list = memberList(), q = arg.trim().toLowerCase(), m = q && list.find((x) => x.id === q || x.name.toLowerCase().includes(q) || x.program.toLowerCase() === q);
    if (!q) { for (const x of list) note(`${x.name}: ${x.linked ? `linked${x.plan ? `, ${x.plan} plan` : ''}` : !x.installed ? `install ${x.program} first: ${x.install || x.site}` : `run "${x.login}" in another terminal, then /link ${x.id}`}`, x.linked ? T.ok : T.dim, x.linked ? '✓' : '○'); return; }
    if (!m) return note(`No membership called "${q}". Try ${list.map((x) => x.id).join(', ')}`, T.err, '✗');
    if (off) { unlinkMember(m.id); return note(`Conduit no longer uses ${m.name}. You are still signed in to ${m.program}.`); }
    note(`Asking ${m.program} who is signed in…`);
    try { const r = await linkMember(m.id, { secretNames: keyNames() }); note(`${r.name} is linked${r.plan ? ` (${r.plan} plan)` : ''}. Pick it with /model`, T.ok, '✓'); } catch (e) { note(e.message, T.err, '✗'); }
  }

  /** /check shows it, /check npm test saves it, /check off removes it. */
  function checkCommand(arg) {
    const now = checkFor(cfg, cwd)?.command, found = suggestChecks(cwd);
    if (!arg) return note(now ? `After edits, Conduit runs: ${now}. Use /check off to stop.` : `No check yet. After edits, Conduit can run a command and fix what fails. Try /check ${found[0] || 'npm test'}`);
    try { cfg = update((x) => { setCheck(x, cwd, arg === 'off' ? '' : arg); }); agent.cfg = cfg; note(arg === 'off' ? 'Turned off for this project' : `Saved. Conduit runs "${arg}" after edits here`, T.ok, '✓'); } catch (e) { note(e.message, T.err, '✗'); }
  }

  async function command(line) {
    const [cmd, ...rest] = line.trim().split(/\s+/);
    const arg = rest.join(' ');
    switch (cmd) {
      case '/model': case '/models': {
        if (arg) {
          if (!arg.includes('/') || !byId(arg.split('/')[0])) { out(c.err('  Use /model provider/model, e.g. groq/openai/gpt-oss-120b')); break; }
          const p = byId(arg.split('/')[0]), m = arg.split('/').slice(1).join('/');
          if (!modelAllowed(p, m)) { out(c.err(`  ${p.name} does not offer ${short(m)} on its free plan.`)); break; }
          setFirst({ provider: p.id, model: m });
        } else {
          const picked = await pickModel('Select model');
          if (picked) setFirst(picked);
        }
        break;
      }
      case '/fallback': {
        if (arg && arg.includes('/') && byId(arg.split('/')[0])) {
          const p = byId(arg.split('/')[0]), m = arg.split('/').slice(1).join('/');
          if (modelAllowed(p, m)) addFallback({ provider: p.id, model: m }); else out(c.err('  That model is not on its free plan.'));
        } else {
          const picked = await pickModel('Add a fallback model');
          if (picked) addFallback(picked);
        }
        break;
      }
      case '/route': {
        const R = agent.route;
        if (!arg) {
          out(`  ${c.bold(c.text('Model order'))} ${c.dim('(first answers, then fallbacks)')}`);
          R.forEach((r, i) => {
            const p = byId(r.provider);
            const okP = p && (p.local || p.engine ? true : ready(p, cfg));
            out(`  ${c.primary(String(i + 1) + '.')} ${okP ? c.ok('●') : c.err('○')} ${pad(short(r.model), 34)} ${c.dim(p?.name || r.provider)}${okP ? '' : c.faint(' (not ready)')}`);
          });
          out(c.dim('  /route up N · /route down N · /route rm N · /route set provider/model [pos]'));
        } else {
          const [action, a1, a2] = arg.split(/\s+/);
          const i = Number(a1) - 1;
          if (action === 'rm' && i >= 0 && i < R.length) { const [r] = R.splice(i, 1); saveRoute(); note(`Removed ${short(r.model)}`, T.ok, '✓'); }
          else if (action === 'up' && i > 0 && i < R.length) { [R[i - 1], R[i]] = [R[i], R[i - 1]]; saveRoute(); note('Moved up', T.ok, '✓'); }
          else if (action === 'down' && i >= 0 && i < R.length - 1) { [R[i + 1], R[i]] = [R[i], R[i + 1]]; saveRoute(); note('Moved down', T.ok, '✓'); }
          else if (action === 'set' && a1?.includes('/') && byId(a1.split('/')[0])) {
            const p = byId(a1.split('/')[0]), m = a1.split('/').slice(1).join('/');
            if (!modelAllowed(p, m)) { out(c.err('  That model is not on its free plan.')); break; }
            const pos = a2 ? Math.max(0, Math.min(R.length, Number(a2) - 1)) : 0;
            const rest2 = R.filter((r) => !(r.provider === p.id && r.model === m));
            rest2.splice(Math.min(pos, rest2.length), 0, { provider: p.id, model: m });
            agent.route = pruneRoute(rest2, cfg); saveRoute(); note(`Model order updated`, T.ok, '✓');
          } else out(c.err('  Use /route up|down|rm N or /route set provider/model [pos]'));
        }
        break;
      }
      case '/helper': {
        const picked = arg && arg.includes('/') && byId(arg.split('/')[0])
          ? { provider: arg.split('/')[0], model: arg.split('/').slice(1).join('/') }
          : await pickModel('Model for helper agents');
        if (picked && modelAllowed(byId(picked.provider), picked.model)) {
          cfg = update((x) => { x.helper = [picked]; }); agent.cfg = cfg;
          note(`Helpers run on ${short(picked.model)}`, T.ok, '✓');
        }
        break;
      }
      case '/setup': {
        out(`  ${c.bold(c.text('Set up free models'))}`);
        const oc = byId('opencode');
        const ocUp = await localUp(oc);
        out(`  ${ocUp ? c.ok('✓') : c.dim('○')} OpenCode ${ocUp ? 'installed, free models ready' : 'not installed (npm i -g opencode-ai)'}`);
        const list = PROVIDERS.filter((p) => !p.keyless && !p.local && !p.engine);
        list.forEach((p, i) => {
          const src = keySource(p, cfg);
          out(`  ${c.primary(String(i + 1).padStart(2) + '.')} ${pad(p.name, 24)} ${ready(p, cfg) ? c.ok('✓ key saved') + c.faint(src === 'env' ? ' (env)' : src === 'config' ? ' (config)' : '') : c.dim('○ no key')}  ${c.dim(cut(p.free, 42))}`);
        });
        const ans = await ask(`  ${c.primary('›')} Add a key? provider number or id (enter to skip): `);
        if (ans !== null && ans.trim()) {
          const v = ans.trim().toLowerCase(), n = Number(v);
          const p = n >= 1 && n <= list.length ? list[n - 1] : list.find((x) => x.id === v || x.name.toLowerCase() === v);
          if (p) await saveKeyInteractive(p); else out(c.err('  Unknown provider.'));
        }
        break;
      }
      case '/key': {
        let p = byId(arg.split(/\s+/)[0]);
        if (!p) {
          const list = PROVIDERS.filter((x) => !x.keyless && !x.local && !x.engine);
          list.forEach((x, i) => out(`  ${c.primary(String(i + 1).padStart(2) + '.')} ${pad(x.name, 24)} ${ready(x, cfg) ? c.ok('✓ key saved') : c.dim('○ no key')}  ${c.dim(cut(x.free, 42))}`));
          const ans = await ask(`  ${c.primary('›')} Provider (number or id, enter to cancel): `);
          if (ans === null || !ans.trim()) break;
          const v = ans.trim().toLowerCase(), n = Number(v);
          p = n >= 1 && n <= list.length ? list[n - 1] : list.find((x) => x.id === v || x.name.toLowerCase() === v);
        }
        await saveKeyInteractive(p);
        break;
      }
      case '/providers': {
        out(`  ${c.bold(c.text('Providers'))}`);
        for (const p of PROVIDERS) {
          const st = p.local || p.engine ? ((await localUp(p)) ? c.ok(p.engine === 'member' ? 'linked' : p.engine ? 'installed' : 'running') : c.faint(p.engine === 'member' ? 'not linked' : p.engine ? 'not installed' : 'not running')) : ready(p, cfg) ? c.ok('key saved') : c.faint('no key');
          const src = keySource(p, cfg);
          out(`  ${pad(c.text(p.name), 26)}${pad(st, 16)}${c.faint(src ? `(${src === 'env' ? 'env' : 'config'}) ` : '')}${c.dim(cut(p.free, 44))}`);
        }
        out(c.faint(`  Keys live in ${home(configPath)}`));
        break;
      }
      case '/mode': {
        let m = arg.toLowerCase();
        if (m === 'build') m = 'ask';
        if (!m) {
          const ans = await ask(`  Current mode: ${c.text(modeOf(agent.mode).label)}. New mode ${c.dim('[build/auto/plan]')}: `);
          m = ans === null ? '' : ans.trim().toLowerCase();
          if (m === 'build') m = 'ask';
        }
        if (MODES[m]) { setMode(m); note(`Mode: ${MODES[m].label} (${MODES[m].note})`, T.ok, '✓'); }
        else out(c.err('  Use /mode build, /mode auto or /mode plan.'));
        break;
      }
      case '/new': case '/clear': {
        agent.removeAllListeners(); agent.abort(); agent.save();
        S.busy = false; S.queue = []; S.tools.clear(); S.changes.clear(); S.undo = []; S.lastAnswer = ''; S.turnAnswer = '';
        if (S.expect) { const e = S.expect; S.expect = null; e.resolve(null); }
        agent = newAgent(null);
        note('New session', T.ok, '✓');
        break;
      }
      case '/sessions': case '/resume': {
        const list = listSessions(cwd).slice(0, 50);
        if (!list.length) { note('No past sessions in this folder.'); break; }
        let sess = arg && loadSession(arg) ? loadSession(arg) : null;
        if (!sess) {
          list.forEach((s, i) => out(`  ${c.primary(String(i + 1).padStart(3) + '.')} ${pad(cut(s.title || 'Untitled', 44), 46)} ${c.dim(ago(s.updated))}`));
          const ans = await ask(`  ${c.primary('›')} Open session number (enter to cancel): `);
          if (ans === null || !ans.trim()) break;
          const n = Number(ans.trim());
          sess = n >= 1 && n <= list.length ? list[n - 1] : list.find((s) => s.id === ans.trim());
          if (!sess) { out(c.err('  No session with that number or id.')); break; }
        }
        agent.removeAllListeners(); agent.abort(); agent.save();
        S.busy = false; S.queue = []; S.tools.clear(); S.changes.clear(); S.undo = []; S.lastAnswer = ''; S.turnAnswer = '';
        agent = newAgent(sess);
        out();
        replay(sess.messages || []);
        note(`Opened "${sess.title || 'Untitled'}"`, T.ok, '✓');
        break;
      }
      case '/rename': {
        if (arg) { agent.title = arg; agent.save(); note(`Renamed to "${arg}"`, T.ok, '✓'); }
        else note('Type /rename followed by a name.');
        break;
      }
      case '/undo': {
        const u = S.undo.pop();
        if (!u) { note('Nothing to undo in this session.'); break; }
        try {
          if (u.existed) fs.writeFileSync(u.file, u.before); else fs.rmSync(u.file, { force: true });
          agent.messages.push({ role: 'user', auto: true, content: `(I undid your last change to ${u.path}; it is back to how it was before.)` });
          note(`Undid the last change to ${u.path}`, T.ok, '↶');
        } catch (e) { note(`Could not undo: ${e.message}`, T.err, '✗'); }
        break;
      }
      case '/diff': {
        if (!S.changes.size) { note('No files changed in this session yet.'); break; }
        out(`  ${c.bold(c.text('Changed in this session'))}`);
        for (const [f, n] of S.changes) out(`  ${c.text(f)}  ${c.addFg('+' + n.add)} ${c.delFg('-' + n.del)}`);
        break;
      }
      case '/copy': note(S.lastAnswer && copyText(S.lastAnswer) ? 'Copied the last answer' : 'Nothing to copy yet', T.ok, '✓'); break;
      case '/export': {
        const file = path.join(cwd, `conduit-session-${agent.id}.md`);
        const md = agent.messages.filter((m) => m.role === 'user' || (m.role === 'assistant' && m.content)).map((m) => `## ${m.role === 'user' ? 'You' : APP}\n\n${m.content}\n`).join('\n');
        fs.writeFileSync(file, `# ${agent.title || 'Session'}\n\n${md}`);
        note(`Saved ${rel(file)}`, T.ok, '✓');
        break;
      }
      case '/compact': {
        out(`  ${c.dim('Writing notes on the earlier messages…')}`);
        S.busy = true;
        try { const r = await agent.compact(); note(`Shortened ${r.before} messages to ${r.after}. The full chat is kept in /sessions`, T.ok, '✓'); } catch (e) { note(e.message, T.err, '✗'); } finally { S.busy = false; }
        break;
      }
      case '/link': await linkCommand(arg); break;
      case '/unlink': await linkCommand(arg, true); break;
      case '/check': checkCommand(arg.trim()); break;
      case '/init': submit('Look through this project and write an AGENTS.md at its root for coding agents: what the project is, how to install, build, run and test it, the code layout, and conventions to follow. Keep it short and factual. If AGENTS.md exists, improve it.'); break;
      case '/review': submit('Review the uncommitted changes in this project (run git diff and git status). List real bugs and risks first, with file and line, then smaller issues. Do not change any files.'); break;
      case '/status': {
        const r = agent.via || agent.route[0];
        const keys = PROVIDERS.filter((p) => !p.keyless && !p.local && ready(p, cfg)).map((p) => `${p.name} (${keySource(p, cfg)})`);
        out(`  ${c.bold(c.text(`${APP} ${VERSION}`))}`);
        out(`  ${c.dim(pad('Folder', 12))}${c.text(home(cwd))}`);
        out(`  ${c.dim(pad('Mode', 12))}${c.text(modeOf(agent.mode).label)} ${c.dim('· ' + modeOf(agent.mode).note)}`);
        out(`  ${c.dim(pad('Model', 12))}${r ? c.text(short(r.model)) + c.dim(' · ' + (byId(r.provider)?.name || r.provider)) : c.err('none')}`);
        out(`  ${c.dim(pad('Fallbacks', 12))}${c.text(String(Math.max(0, agent.route.length - 1)))}`);
        out(`  ${c.dim(pad('Context', 12))}${c.text(fmtK(ctxOf(agent)) + ' tokens')}`);
        out(`  ${c.dim(pad('Keys', 12))}${keys.length ? c.text(keys.join(', ')) : c.dim('none yet, /setup')}`);
        out(`  ${c.dim(pad('Settings', 12))}${c.text(home(configPath))}`);
        break;
      }
      case '/doctor': {
        out(`  ${c.dim('Checking providers (this can take a few seconds)…')}`);
        out(`  ${c.ok('✓')} Node ${process.version}`);
        const oc = byId('opencode');
        out(`  ${(await localUp(oc)) ? c.ok('✓') + ' OpenCode installed, free models ready' : c.warn('○') + ' OpenCode not installed (npm i -g opencode-ai)'}`);
        const ol = byId('ollama');
        out(`  ${(await localUp(ol)) ? c.ok('✓') + ' Ollama running' : c.dim('○') + ' Ollama not running (optional)'}`);
        const keyed = PROVIDERS.filter((x) => !x.keyless && !x.local && ready(x, cfg));
        if (!keyed.length) out(`  ${c.dim('○')} No cloud keys yet. /setup adds free ones.`);
        const checks = await Promise.all(keyed.map(async (p) => ({ p, v: await verifyProvider(p, cfg, { timeout: 12_000 }) })));
        for (const { p, v } of checks) out(`  ${v.ok ? c.ok('✓') : c.err('✗')} ${p.name}: ${v.note}`);
        const ms = (name, d) => Math.round(Number(process.env[name]) || d) / 1000;
        out(`  ${c.dim('·')} Timeouts: headers ${ms('CONDUIT_HEADERS_TIMEOUT_MS', 15000)}s, first token ${ms('CONDUIT_FIRST_TOKEN_TIMEOUT_MS', 30000)}s, idle ${ms('CONDUIT_IDLE_TIMEOUT_MS', 30000)}s`);
        if (agent.route.length) {
          out(`  ${c.ok('✓')} Route: ${agent.route.map((r) => short(r.model)).join(' → ')}`);
          for (const r of agent.route) {
            const p = byId(r.provider);
            if (!p) out(`  ${c.err('✗')} ${r.provider}/${r.model}: unknown provider, will be skipped`);
            else if (!p.local && !p.engine && !ready(p, cfg)) out(`  ${c.warn('○')} ${p.name} · ${short(r.model)}: no key, will be skipped`);
            else if (!modelAllowed(p, r.model)) out(`  ${c.warn('○')} ${p.name} · ${short(r.model)}: not free, will be skipped`);
          }
        } else out(`  ${c.err('✗')} No models on the route. Type /model.`);
        break;
      }
      case '/agents': case '/crew': {
        const crew = detect();
        out(`  ${c.bold(c.text('Other coding agents'))}`);
        for (const a of crew) out(`  ${a.installed ? c.ok('●') : c.dim('○')} ${pad(a.name, 16)} ${a.installed ? c.dim(a.headless ? 'installed · can take a headless task' : 'installed · opens in its own window') : c.faint('not installed · ' + a.site)}`);
        break;
      }
      case '/app': {
        const { startApp } = await import('../server.js');
        await startApp({ cwd, open: true, quiet: true });
        note('Opened the desktop app.', T.ok, '✓');
        break;
      }
      case '/help': case '/?': {
        out(`  ${c.bold(c.text(`${APP} ${VERSION}`))} ${c.dim('an open-source coding agent on free models')}`);
        out('');
        out(`  ${c.text('enter')} ${c.dim('send · ')}${c.text('ctrl+c')} ${c.dim('interrupt the current task (twice to quit) · ')}${c.text('up/down')} ${c.dim('history · ')}${c.text('tab')} ${c.dim('complete /commands')}`);
        out(`  ${c.text('!cmd')} ${c.dim('run a shell command yourself · ')}${c.text('/model provider/model')} ${c.dim('switch directly · ')}${c.text('@file')} ${c.dim('mention a file')}`);
        out(`  ${c.dim('Full-screen TUI:')} ${c.text('conduit --fullscreen')} ${c.dim('(or')} ${c.text('conduit tui')}${c.dim(')')}`);
        out('');
        for (const [k, v] of COMMANDS) out(`  ${c.primary(pad(k, 12))}${c.dim(v)}`);
        break;
      }
      case '/exit': case '/quit': case '/q': quit(); return;
      default: note(`Unknown command ${cmd}. Type /help to see them all.`, T.err, '✗');
    }
  }

  async function runCommand(line) {
    try { await command(line); }
    catch (e) { out(`  ${c.err('Error:')} ${c.text(e.message || String(e))}`); }
    if (!S.busy && !S.closed && !S.expect) prompt();
  }

  function handleInput(raw) {
    const text = String(raw || '').trim();
    if (!text) { if (!S.busy) prompt(); return; }
    if (S.busy) { S.queue.push(text); out(`  ${c.faint(`queued: ${cut(text, cols() - 16)}`)}`); return; }
    if (text.startsWith('/') && !text.includes('\n')) { runCommand(text); return; }
    if (text.startsWith('!')) { runBang(text.slice(1)).then(() => { if (!S.closed) prompt(); }); return; }
    submit(text);
  }

  function completer(line) {
    if (line.startsWith('/') && !line.includes(' ')) {
      const names = COMMANDS.map(([k]) => k);
      const hits = names.filter((k) => k.startsWith(line));
      return [hits.length ? hits : names, line];
    }
    return [[], line];
  }

  function quit(code = 0) {
    if (S.closed) return;
    S.closed = true;
    try { if (S.expect) { const e = S.expect; S.expect = null; e.resolve(null); } } catch {}
    agent.abort(); agent.save();
    try { rl.close(); } catch {}
    stdout.write(`${c.dim(`${APP}: session "${agent.title || 'New session'}" saved. Continue with`)} ${c.text(APP.toLowerCase() + ' -c')}\n`);
    S.resolveExit?.();
  }

  // ---------- start ----------
  const terminal = !!(input.isTTY && output.isTTY);
  rl = readline.createInterface({ input, output, terminal, historySize: 200, completer });
  try {
    const hist = path.join(HOME, 'inline_history');
    if (fs.existsSync(hist) && Array.isArray(rl.history)) {
      const lines = fs.readFileSync(hist, 'utf8').split(/\r?\n/).filter(Boolean).slice(-200);
      rl.history.push(...lines);
    }
  } catch {}
  rl.on('line', (line) => {
    if (S.expect) {
      // Permission answers and API keys are never written to shell history.
      const e = S.expect; S.expect = null;
      rl.setPrompt('');
      e.resolve(line);
      return;
    }
    const trimmed = line.trim();
    if (trimmed && !/^\/(?:key|setup)\b/.test(trimmed)) {
      try {
        const hist = path.join(HOME, 'inline_history');
        fs.mkdirSync(HOME, { recursive: true });
        fs.appendFileSync(hist, line.replace(/\r?\n/g, ' ') + '\n', { mode: 0o600 });
      } catch {}
    }
    handleInput(line);
  });
  rl.on('SIGINT', () => {
    if (S.busy) {
      if (S.expect) { const e = S.expect; S.expect = null; e.resolve(null); }
      agent.abort();
      S.queue = [];
      note('Interrupted', T.warn, '■');
      return;
    }
    if (S.expect) { const e = S.expect; S.expect = null; e.resolve(null); return; }
    if (Date.now() - S.lastCtrlC < 1500) { quit(); return; }
    S.lastCtrlC = Date.now();
    out(`  ${c.dim('Press Ctrl+C again to quit')}`);
    prompt();
  });
  rl.on('close', () => {
    if (!S.closed) { S.closed = true; agent.abort(); agent.save(); S.resolveExit?.(); }
  });

  agent = newAgent(session);
  const firstRun = !cfg.route?.length;
  welcome(firstRun, model);
  if (session?.messages?.length) replay(session.messages);

  const finished = new Promise((resolve) => { S.resolveExit = resolve; });
  prompt();
  if (initial) setTimeout(() => { if (!S.closed) handleInput(initial); }, 0);
  return finished;
}
