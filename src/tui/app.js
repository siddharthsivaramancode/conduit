// The terminal app, laid out like OpenCode: full screen, a transcript with inline tool rows and diff panels,
// a prompt with a colored left bar at the bottom, a sidebar with context, models and changed files,
// and centered dialogs for models, commands, sessions and keys.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { PassThrough } from 'node:stream';
import { Agent, defaultRoute, bestRoute, BEST } from '../agent.js';
import { checkModels, healthOf, healthWord, needsCheck, offered, sortByHealth } from '../health.js';
import { PROVIDERS, keyNames, byId, ready, listModels, localUp, useCustom, verifyProvider, modelAllowed } from '../providers.js';
import { claudeName } from '../engines/claude.js';
import { loadConfig, update, configPath, listSessions, loadSession } from '../config.js';
import { detect, runHeadless, openWindow } from '../crew.js';
import { linkMember, memberList, memberModel, unlinkMember } from '../engines/members.js';
import { checkFor, setCheck, suggestChecks } from '../check.js';
import { APP, VERSION } from '../meta.js';
import { Screen } from './screen.js';
import { c, b, T, fg, strip, width, cut, pad, wrap, diffLines, hunks, MdLines } from './text.js';
import { wordmark, wiring, setLive } from './brand.js';
import { openUrl, copyText, plain, childEnv } from '../safe.js';

const MODES = {
  ask: { label: 'Build', hex: '#EEEEEE', note: 'asks before edits and commands' },
  auto: { label: 'Auto', hex: T.warn, note: 'works without asking, except for risky steps' },
  plan: { label: 'Plan', hex: T.teal, note: 'only reads, answers with a plan' },
};
const MODE_ORDER = ['ask', 'auto', 'plan'];

const COMMANDS = [
  ['Session', '/new', 'Start a new session', 'ctrl+n'],
  ['Session', '/sessions', 'Open a past session', ''],
  ['Session', '/rename', 'Rename this session', ''],
  ['Session', '/undo', 'Undo the last file change', ''],
  ['Session', '/diff', 'Files changed in this session', ''],
  ['Session', '/copy', 'Copy the last answer', ''],
  ['Session', '/export', 'Save this session as Markdown', ''],
  ['Session', '/compact', 'Turn the earlier part into short notes', ''],
  ['Agent', '/check', 'Command that checks this project after edits', ''],
  ['Models', '/model', 'Switch model', 'ctrl+k'],
  ['Models', '/fallback', 'Add a backup model for limits', ''],
  ['Models', '/route', 'Reorder or remove models', ''],
  ['Models', '/helper', 'Model for helper agents', ''],
  ['Models', '/setup', 'Set up free model keys', ''],
  ['Models', '/key', 'Save one API key', ''],
  ['Models', '/link', 'Use a membership: ChatGPT, Copilot, Google, Kimi', ''],
  ['Models', '/unlink', 'Stop using a membership', ''],
  ['Models', '/providers', 'Every free provider and its status', ''],
  ['Agent', '/mode', 'Build, Auto or Plan', 'tab'],
  ['Agent', '/init', 'Write an AGENTS.md for this project', ''],
  ['Agent', '/review', 'Review the uncommitted changes', ''],
  ['Agent', '/agents', 'OpenCode, Freebuff and other agents', ''],
  ['App', '/status', 'Version, folder, models and keys', ''],
  ['App', '/doctor', 'Check that everything works', ''],
  ['App', '/sidebar', 'Show or hide the sidebar', 'ctrl+b'],
  ['App', '/app', 'Open the desktop app', ''],
  ['App', '/help', 'Keys and commands', ''],
  ['App', '/exit', 'Quit', 'ctrl+c ×2'],
];

const short = (m) => String(m || '').replace(/^.*\//, '').replace(/:free$/, '');
const home = (p) => (p.toLowerCase().startsWith(os.homedir().toLowerCase()) ? '~' + p.slice(os.homedir().length) : p);
const fmtK = (n) => (n >= 1e6 ? (n / 1e6).toFixed(n % 1e6 ? 1 : 0) + 'M' : n >= 1000 ? (n / 1000).toFixed(n >= 10_000 ? 0 : 1) + 'k' : String(n || 0));
const ctxOf = (a) => a.context || (a.messages.length ? Math.round(JSON.stringify(a.messages).length / 4) : 0);
const ctxWindow = (m = '') => (/kimi-k3|glm-5|gemini|deepseek-v4|minimax-m3|nemotron-3-ultra/i.test(m) ? 1_000_000 : /gpt-oss|qwen|nemotron|gemma|glm-4|kilo|solar/i.test(m) ? 131_072 : /:\d+b|:latest/i.test(m) ? 32_768 : 128_000);
// Claude Code style sparkle spinner and playful working words, in the colour of the live wire.
const SPIN = ['·', '✢', '✳', '✶', '✻', '✽'];
const VERBS = ['Pondering', 'Conjuring', 'Routing', 'Weaving', 'Noodling', 'Percolating', 'Brewing', 'Musing', 'Tinkering', 'Channeling'];
const DONE_VERBS = ['Pondered', 'Conjured', 'Routed', 'Wove', 'Noodled', 'Percolated', 'Brewed', 'Mused', 'Tinkered', 'Channeled'];
const verbIndex = (t0) => Math.floor(Math.max(0, Date.now() - t0) / 3800) % VERBS.length;

/** How long the keyboard must rest before a key can answer a permission request. */
const PERM_PAUSE = 600;

export async function tui({ cwd = process.cwd(), mode, model, initial, resume, stdin = process.stdin, stdout = process.stdout } = {}) {
  let cfg = loadConfig();
  useCustom(cfg);
  const firstRun = !cfg.route?.length;
  let route = await defaultRoute(cfg);
  if (model) route = [model, ...route.filter((r) => !(r.provider === model.provider && r.model === model.model))];
  const session = resume ? (resume === true ? listSessions(cwd)[0] : loadSession(resume)) : null;

  const scr = new Screen(stdout);
  const S = {
    agent: null, input: '', cur: 0, history: [], hIndex: -1, dialog: null, menu: null, perm: null, queue: [],
    t0: 0, spin: 0, lastCtrlC: 0, pasting: false, status: '', files: null, closed: false, busy: false,
    tps: 0, turnTok: 0, chars: 0, cur_md: null, changes: new Map(), down: new Map(), undo: [], lastAnswer: '', helpers: 0,
  };
  const W = () => scr.w;
  const mc = () => fg(MODES[S.agent.mode].hex);

  function newAgent(sess) {
    const a = new Agent({ cwd, cfg, route: (S.agent?.route || route).map((r) => ({ ...r })), mode: S.agent?.mode || mode || cfg.mode || 'ask', session: sess });
    a.on('text', onText); a.on('tool', onTool); a.on('tool_output', onToolOut); a.on('tool_done', onToolDone);
    a.on('permission', onPermission); a.on('switch', onSwitch); a.on('done', onDone); a.on('error', onError);
    a.on('usage', () => draw());
    a.on('wait', (w) => { S.cur_md = null; note(`Every model is at its limit. Trying ${short(w.via.model)} again in ${w.seconds}s`, T.warn, '△'); });
    a.on('notice', (m) => { S.cur_md = null; note(m, T.warn, '△'); });
    return a;
  }
  S.agent = newAgent(session);

  // ---------- transcript blocks ----------
  const add = (blk) => { scr.add(blk); if (scr.scroll) scr.scroll = scr.scroll; return blk; };
  const block = (fn) => add({ render: fn });
  const note = (text, hex = T.dim, icon = '•') => { block((w) => [...wrap(`${fg(hex)(icon)} ${c.soft(text)}`, w, '  '), '']); draw(); };

  function userBlock(text) {
    const bar = mc()('┃');
    block((w) => {
      const rows = text.split('\n').flatMap((l) => wrap(c.text(l), w - 8));
      const line = (s) => bar + b.element(pad('  ' + s, w - 1));
      return [line(''), ...rows.map((r, i) => line((i === 0 ? mc()('❯') + ' ' : '  ') + r)), line(''), ''];
    });
  }

  function mdBlock() {
    const m = { text: '', cache: null, key: '' };
    m.render = (w) => {
      const k = w + ':' + m.text.length;
      if (m.key === k) return m.cache;
      const md = new MdLines();
      const iw = Math.max(24, w - 2);
      const lines = m.text.replace(/^\n+/, '').split('\n').flatMap((l) => md.line(l, iw));
      while (lines.length && !strip(lines.at(-1)).trim()) lines.pop();
      // The little coral dot and hanging indent are the Claude Code signature; the rest is Conduit.
      m.cache = lines.length ? [`${fg(T.accent)('⏺')} ${lines[0] || ''}`, ...lines.slice(1).map((l) => (l ? '  ' + l : '')), ''] : []; m.key = k;
      return m.cache;
    };
    return add(m);
  }

  function onText(d) {
    S.chars += d.length;
    if (!S.cur_md) S.cur_md = mdBlock();
    S.cur_md.text += d;
    S.lastAnswer = S.cur_md.text;
    draw();
  }

  const INLINE = { read_file: ['→', 'Read'], list_dir: ['→', 'List'], glob: ['✱', 'Glob'], grep: ['✱', 'Grep'], outline: ['→', 'Outline'], check: ['✱', 'Check'], web_fetch: ['%', 'WebFetch'], task: ['◉', 'Task'], todo: ['⚙', 'Todos'] };
  const tools = new Map();
  function onTool(t) {
    S.cur_md = null;
    const st = { ...t, hex: T.accent, status: 'run', out: '', result: '', start: Date.now() };
    tools.set(t.id, st);
    if (t.name === 'task') S.helpers++;
    st.render = (w) => toolLines(st, w);
    add(st);
    draw();
  }
  function onToolOut({ id, data }) { const t = tools.get(id); if (t) { t.out += data; draw(); } }
  function onToolDone(t) {
    let st = tools.get(t.id);
    if (!st) { onTool(t); st = tools.get(t.id); }
    tools.delete(t.id);
    if (t.name === 'task') S.helpers = Math.max(0, S.helpers - 1);
    Object.assign(st, { status: t.ok ? 'ok' : 'err', result: String(t.result || ''), diff: t.diff, ms: Date.now() - st.start });
    if (t.ok && t.diff) recordChange(t);
    draw();
  }

  function recordChange(t) {
    const rel_ = rel(t.diff.path);
    const d = diffLines(t.diff.old, t.diff.new);
    const add_ = d.filter((x) => x.t === '+').length, del = d.filter((x) => x.t === '-').length;
    const prev = S.changes.get(rel_) || { add: 0, del: 0 };
    S.changes.set(rel_, { add: prev.add + add_, del: prev.del + del });
    try {
      const b = S.agent.lastBefore; // the real earlier content, not a guess made from the diff
      if (b?.id === t.id) S.undo.push({ file: b.file, before: b.before ?? '', existed: b.before !== null, path: rel_ });
    } catch {}
  }

  const TOOL_CALL = { read_file: 'Read', list_dir: 'List', glob: 'Glob', grep: 'Grep', outline: 'Outline', check: 'Check', web_fetch: 'WebFetch', task: 'Task', todo: 'Todos' };
  const callHead = (t, w, kind, target, spinning) => {
    const inside = c.soft(cut(String(target || ''), Math.max(8, w - kind.length - 7)));
    const k = t.status === 'err' ? c.err(kind) : spinning ? c.text(kind) : c.soft(kind);
    return `${t.status === 'err' ? c.err('⏺') : fg(t.hex || T.accent)('⏺')} ${k}${c.faint('(')}${inside}${c.faint(')')}`;
  };
  const resultLine = (text) => `  ${c.dim('⎿')}  ${text}`;

  function toolLines(t, w) {
    const spinning = t.status === 'run';
    const target = t.name === 'shell' ? t.target : t.name === 'grep' || t.name === 'glob' ? `"${t.target}"` : rel(t.target);
    const res = t.result;
    const ms = t.ms || 0;
    if (INLINE[t.name] || (!['shell', 'edit_file', 'write_file'].includes(t.name))) {
      const [icon, label] = INLINE[t.name] || ['⚙', TOOL_CALL[t.name] || t.name];
      const call = TOOL_CALL[t.name] || label;
      const out = [callHead(t, w, call, target, spinning)];
      if (spinning) {
        if (t.name === 'task' && t.out) out.push(`     ${c.faint('↳ ' + cut(t.out.split('\n').filter(Boolean).at(-1) || '', w - 7))}`);
        return [...out, ''];
      }
      if (t.status === 'err') {
        out.push(resultLine(c.err(cut(res.split('\n').find((l) => l.trim()) || 'failed', w - 8))));
        return [...out, ''];
      }
      const lines = res.split('\n').filter((l) => l.trim());
      let extra = '';
      if (t.name === 'read_file') extra = `${lines.length} line${lines.length === 1 ? '' : 's'}`;
      else if (t.name === 'glob' || t.name === 'grep') extra = lines.length && !/^No (files|matches)/.test(lines[0]) ? `${lines.length} ${lines.length === 1 ? 'match' : 'matches'}` : 'no matches';
      else if (t.name === 'list_dir') extra = `${lines.length} item${lines.length === 1 ? '' : 's'}`;
      else if (t.name === 'check') extra = 'passed';
      else if (t.name === 'web_fetch') extra = res.split('\n')[0] || '';
      else if (t.name === 'task') extra = (res.match(/^Helper \(([^)]*)\)/)?.[1] || '').replace(/^.*\//, '');
      out.push(resultLine(`${c.dim(extra || label + ' done')} ${c.faint('· ' + ms + 'ms')}`));
      if (t.name === 'task') {
        const ans = res.replace(/^Helper \([^)]*\) answered:\n?/, '').split('\n').filter((l) => l.trim()).slice(0, 3);
        ans.forEach((l) => out.push(`     ${c.faint('↳')} ${c.dim(cut(l, w - 8))}`));
      }
      return [...out, ''];
    }
    // Shell and file edits read like Claude Code: a call row, then a compact result and output.
    const out = [];
    if (t.name === 'shell') {
      out.push(callHead(t, w, 'Bash', target, spinning));
      const body = (spinning ? t.out : res.replace(/\n?\[exit code (\S+)\]$/, '')).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').split(/\r?\n/).filter((l) => l.trim() !== '');
      const code = res.match(/\[exit code (\S+)\]/)?.[1];
      if (spinning) {
        body.slice(-5).forEach((l, i) => out.push(`${i === 0 ? `  ${c.dim('⎿')}  ` : '     '}${c.soft(cut(l, w - 7))}`));
        return [...out, ''];
      }
      if (body.length) {
        body.slice(0, 10).forEach((l, i) => out.push(`${i === 0 ? `  ${c.dim('⎿')}  ` : '     '}${c.soft(cut(l, w - 7))}`));
        if (body.length > 10) out.push(`     ${c.faint(`… ${body.length - 10} more lines`)}`);
        out.push(`     ${code && code !== '0' ? c.err(`exit ${code}`) : c.dim('exit 0')} ${c.faint('· ' + ms + 'ms')}`);
      } else {
        out.push(resultLine(`${t.status === 'err' ? c.err(cut(res.split('\n')[0] || 'failed', w - 12)) : `${code && code !== '0' ? c.err(`exit ${code}`) : c.dim('exit 0')} ${c.faint('· ' + ms + 'ms')}`}`));
      }
      return [...out, ''];
    }
    const file = rel(t.diff?.path || t.target);
    const isNew = t.name === 'write_file' && !t.diff?.old;
    const kind = isNew ? 'Write' : 'Update';
    if (spinning) return [callHead(t, w, kind, file, true), `  ${c.dim('⎿')}  ${c.dim(isNew ? 'Writing…' : 'Applying changes…')}`, ''];
    if (t.status === 'err') return [callHead(t, w, kind, file, false), resultLine(c.err(cut(res.split('\n')[0] || 'failed', w - 8))), ''];
    const d = t.diff ? diffLines(t.diff.old, t.diff.new) : [];
    const adds = d.filter((x) => x.t === '+').length, dels = d.filter((x) => x.t === '-').length;
    out.push(callHead(t, w, kind, file, false));
    const summary = isNew ? `Wrote ${adds} line${adds === 1 ? '' : 's'}` : `Added ${adds} line${adds === 1 ? '' : 's'}, removed ${dels} line${dels === 1 ? '' : 's'}`;
    out.push(resultLine(`${c.dim(summary)} ${c.faint('· ' + ms + 'ms')}`));
    if (t.diff) out.push(...diffRows(t.diff, Math.max(24, w - 5), isNew ? 14 : 40).map((l) => '     ' + l));
    return [...out, ''];
  }

  function diffRows(diff, w, max) {
    let startLine = 1;
    try {
      const now = fs.readFileSync(path.resolve(cwd, diff.path), 'utf8').replace(/\r\n/g, '\n');
      let idx = diff.new ? now.indexOf(String(diff.new).replace(/\r\n/g, '\n')) : -1;
      if (idx < 0 && diff.old) idx = now.indexOf(String(diff.old).replace(/\r\n/g, '\n'));
      if (idx >= 0) startLine = now.slice(0, idx).split('\n').length;
    } catch {}
    const d = hunks(diffLines(diff.old, diff.new), 3);
    const nw = Math.max(3, String(startLine + d.length).length);
    const out = [];
    for (const x of d.slice(0, max)) {
      if (x === null) { out.push(b.panel(pad(c.ctx('   ⋯'), w))); continue; }
      const num = x.t === '-' ? startLine + (x.a || 1) - 1 : startLine + (x.b || 1) - 1;
      const gutter = ` ${String(num).padStart(nw)} `;
      const sign = x.t === ' ' ? '  ' : x.t + ' ';
      if (x.t === '+') out.push(b.lnAdd(c.addFg(gutter)) + b.addBg(pad(c.addFg(sign) + c.text(cut(x.s, w - nw - 6)), w - nw - 2)));
      else if (x.t === '-') out.push(b.lnDel(c.delFg(gutter)) + b.delBg(pad(c.delFg(sign) + c.text(cut(x.s, w - nw - 6)), w - nw - 2)));
      else out.push(b.panel(c.lineNo(gutter)) + b.panel(pad('  ' + c.ctx(cut(x.s, w - nw - 6)), w - nw - 2)));
    }
    if (d.length > max) out.push(b.panel(pad(c.faint(`   … ${d.length - max} more lines`), w)));
    return out;
  }

  function onSwitch(s) {
    S.cur_md = null;
    const from = byId(s.from?.provider)?.name || s.from?.provider || 'The model';
    const to = byId(s.to?.provider)?.name || s.to?.provider;
    if (s.from) S.down.set(`${s.from.provider}/${s.from.model}`, s.reason);
    S.agent.via = s.to;
    note(`${from}: ${s.reason}. Switched to ${to} · ${short(s.to?.model)}`, T.warn, '↷');
  }

  function onPermission(p) {
    S.cur_md = null;
    const title = p.kind === 'run' ? 'Run command' : p.kind === 'net' ? 'Fetch web page' : p.tool === 'write_file' ? 'Create file' : p.tool === 'read_file' || p.kind === 'read' ? 'Read file outside the project' : 'Edit file';
    S.perm = { p, title, sel: 0, at: Date.now() };
    draw();
  }

  function onDone(d) {
    if (d.via) S.down.delete(`${d.via.provider}/${d.via.model}`);
    S.cur_md = null;
    for (const t of tools.values()) Object.assign(t, { status: 'err', result: 'stopped' });
    tools.clear();
    const took = (Date.now() - S.t0) / 1000;
    const outTok = (S.agent.usage.completion - S.turnTok) || Math.round(S.chars / 4);
    S.tps = took > 0 ? Math.round(outTok / took) : 0;
    const via = d.via ? `${short(d.via.model)} ${c.faint('·')} ${c.dim(byId(d.via.provider)?.name || d.via.provider)}` : '';
    const doneVerb = DONE_VERBS[Math.floor(took / 3.8) % DONE_VERBS.length];
    const parts = [`${fg(T.accent)('✻')} ${fg(T.accent)(`${doneVerb} for ${took.toFixed(1)}s`)}`, c.dim(via), S.tps ? c.dim(S.tps + ' tok/s') : '', d.aborted ? c.warn('interrupted') : ''];
    block(() => [parts.filter(Boolean).join(` ${c.faint('·')} `), '']);
    S.busy = false; S.status = ''; S.helpers = 0;
    if (S.queue.length) setTimeout(() => submit(S.queue.shift()), 0);
    draw();
  }
  function onError(e) {
    S.cur_md = null; S.busy = false; tools.clear(); S.helpers = 0;
    const msg = (e.message || String(e)).split('\n')[0];
    let tip = '';
    if (/No model|No provider/.test(msg)) tip = 'Press ctrl+k to pick a model, or type /setup. OpenCode models need no key.';
    else if (/401|403|key/i.test(msg)) tip = 'Check that key with /setup.';
    else if (/429|limit/i.test(msg)) tip = 'Every model on the route is at its limit. Add a fallback with /fallback.';
    block((w) => [...wrap(`${c.err('Error:')} ${c.text(msg)}`, w, '  '), ...(tip ? wrap(c.dim(tip), w) : []), '']);
    if (S.queue.length) setTimeout(() => submit(S.queue.shift()), 0);
    draw();
  }

  const rel = (p) => { if (!p) return ''; const r = path.relative(cwd, path.resolve(cwd, p)); return r && !r.startsWith('..') && !path.isAbsolute(r) ? r.split(path.sep).join('/') : p; };

  // ---------- home screen and sidebar ----------
  scr.home = (w, h) => {
    const r = S.agent.route[0];
    const m = MODES[S.agent.mode];
    const bw = Math.max(20, Math.min(w, 96));
    const mark = h >= 16 && bw >= 46 ? wordmark(APP) : null;
    const route = S.agent.route;
    const lines = [...(mark || [c.bold(c.text(APP))]), ''];
    if (r) lines.push(...wiring(route, { live: S.agent.via || r, down: S.down, w: bw, max: h >= 24 ? 6 : h >= 18 ? 4 : 2 }));
    else lines.push(c.warn('No model is connected yet.'), c.dim(cut('Type /setup to add a free key, or install OpenCode to start without one.', bw)));
    lines.push('');
    if (h >= 20) {
      const keys = [['/', 'commands'], ['@', 'add a file'], ['!', 'run a shell command'], ['tab', 'Build, Auto, Plan'], ['ctrl+k', 'models'], ['ctrl+p', 'everything else']];
      const cell = ([k, v]) => pad(`${c.text(pad(k, 8))}${c.dim(v)}`, 32);
      if (bw >= 64) for (let i = 0; i < 3; i++) lines.push((cell(keys[i]) + cell(keys[i + 3])).trimEnd());
      else for (const k of keys) lines.push(cell(k).trimEnd());
      lines.push('');
    }
    lines.push(cut(`${fg(m.hex)(m.label)} ${c.dim(m.note)}`, bw), c.faint(cut(`${home(cwd)}  v${VERSION}`, bw)));
    const mw = Math.max(...lines.map(width));
    const left = ' '.repeat(Math.max(0, Math.floor((w - mw) / 2)));
    const top = Math.max(0, Math.floor((h - lines.length) / 2) - 1);
    const shown = lines.slice(0, Math.max(0, h));
    return [...Array(top).fill(''), ...shown.map((l) => left + cut(l, Math.max(4, w), ''))];
  };

  scr.side = () => {
    const a = S.agent;
    const r = a.via || a.route[0];
    const ctx = ctxOf(a), win = ctxWindow(r?.model);
    const pct = ctx ? Math.min(100, Math.max(1, Math.round((ctx / win) * 100))) : 0;
    const blocks = Math.round(pct / 10);
    const out = [c.bold(c.text(cut(a.title || 'New session', 34))), ''];
    out.push(c.bold(c.text('Context')));
    out.push(c.dim(`${ctx.toLocaleString('en-US')} tokens`));
    out.push(fg(pct > 80 ? T.warn : T.accent)('━'.repeat(blocks)) + c.border('━'.repeat(10 - blocks)) + c.faint(` ${pct}% of ${fmtK(win)}`));
    out.push(c.dim('$0.00 spent'), '');
    out.push(c.bold(c.text('Route')), ...wiring(a.route, { live: r, down: S.down, w: 36, max: 6, names: false, lead: '' }), c.faint(`via ${byId(r?.provider)?.name || r?.provider || 'nothing yet'}`));
    out.push('');
    if (S.changes.size) {
      out.push(c.bold(c.text('Modified files')));
      for (const [f, n] of [...S.changes].slice(-8)) out.push(`${c.dim(cut(f, 22))} ${c.addFg('+' + n.add)} ${c.delFg('-' + n.del)}`);
      out.push('');
    }
    if (S.helpers) out.push(c.bold(c.text('Helpers')), c.dim(`${S.helpers} running`), '');
    const rows = scr.rows;
    const foot = [c.faint(cut(home(cwd), 34)), `${c.dim('●')} ${c.dim(APP)} ${c.faint(VERSION)}`];
    while (out.length < rows - foot.length - 1) out.push('');
    return [...out.slice(0, rows - foot.length - 1), ...foot];
  };

  // ---------- bottom area ----------
  function inputLines(inner) {
    const rows = [''];
    let caret = { row: 0, col: 0 }, col = 0, idx = 0;
    const chars = [...S.input];
    for (let i = 0; i <= chars.length; i++) {
      if (idx === S.cur) caret = { row: rows.length - 1, col };
      if (i === chars.length) break;
      const ch = chars[i]; idx += ch.length;
      if (ch === '\n') { rows.push(''); col = 0; continue; }
      const cw = width(ch);
      if (col + cw > inner) { rows.push(''); col = 0; }
      rows[rows.length - 1] += ch; col += cw;
    }
    return { rows, caret };
  }

  const PLACEHOLDERS = ['explain this codebase', 'find and fix a bug', 'add tests for the main module', 'review my last changes', 'refactor a messy file'];

  function draw() {
    if (S.closed) return;
    setLive(S.agent.via || S.agent.route[0]);
    const w = W();
    const L = [];
    let cursor = null;
    const bar = mc();
    const box = (s = '') => bar('│') + b.element(pad('  ' + s, w - 2)) + bar('│');
    const frameTop = bar('╭') + fg(T.border)('─'.repeat(w - 2)) + bar('╮');
    const frameBot = bar('╰') + fg(T.border)('─'.repeat(w - 2)) + bar('╯');

    if (S.perm) {
      const { p, title, sel } = S.perm;
      const wbar = c.warn('┃');
      const pl = (s = '') => wbar + b.element(pad('  ' + s, w - 1));
      L.push(pl(), pl(`${c.warn('△')} ${c.bold(c.text('Permission required'))}  ${c.dim(title)}`), pl());
      if (p.tool === 'edit_file' && p.args) diffRows({ path: p.args.path, old: p.args.old_string, new: p.args.new_string }, w - 3, 12).forEach((l) => L.push(wbar + '  ' + l));
      else {
        const write = p.tool === 'write_file' && p.args;
        const all = write ? String(p.args.content).split('\n') : wrap(String(p.target || '').replace(/\n/g, ' ⏎ '), Math.max(8, w - 8));
        const max = write ? 8 : 16;
        all.slice(0, max).forEach((l, i) => L.push(pl(write ? c.soft(cut(l, w - 6)) : `${p.kind === 'run' && !i ? c.dim('$ ') : ''}${c.text(l)}`)));
        if (all.length > max) L.push(pl(c.warn(`${all.length - max} more lines not shown here`)));
      }
      if (p.note) L.push(pl(), pl(c.warn(p.note)));
      L.push(pl());
      const opts = permChoices(p).map((x) => x.label);
      const optW = Math.max(8, w - 6);
      let optLine = '';
      for (let i = 0; i < opts.length; i++) {
        const seg = i === sel ? b.sel(c.dark(` ${opts[i]} `)) : c.soft(` ${opts[i]} `);
        const next = optLine ? optLine + '  ' + seg : seg;
        if (optLine && width(next) > optW) { L.push(pl(optLine)); optLine = seg; } else optLine = next;
      }
      if (optLine) L.push(pl(optLine));
      L.push(pl());
      L.push(c.faint(cut('  ←→ select · enter confirm · 1 2 3 · esc reject', Math.max(8, w - 5))));
    } else {
      // Inline menu (slash commands, @files) above the prompt.
      if (S.menu) {
        const M = S.menu;
        const shown = M.items.slice(0, Math.max(1, Math.min(8, scr.rows - 11)));
        shown.forEach((it, i) => L.push(b.element(pad(` ${i === M.sel ? c.primary(pad(it.label, 14)) : c.text(pad(it.label, 14))} ${c.dim(it.desc || '')}`, w))));
      }
      const inner = Math.max(8, w - 6);
      const { rows, caret } = inputLines(inner);
      L.push(frameTop);
      L.push(box());
      const top = L.length;
      rows.forEach((r, i) => {
        const shell = S.input.startsWith('!');
        const lead = i === 0 ? `${bar('❯')} ` : '  ';
        const body = i === 0 && !S.input
          ? c.faint(S.handTo ? `Task for ${S.handTo.name}…` : S.busy ? 'Type to queue a message…' : `Try "${PLACEHOLDERS[S.history.length % PLACEHOLDERS.length]}"`)
          : (shell && i === 0 ? c.err(r) : c.text(r));
        L.push(box(lead + body));
      });
      cursor = { row: top + caret.row, col: 5 + caret.col };
      const m = MODES[S.agent.mode];
      const r = S.agent.via || S.agent.route[0];
      const innerW = Math.max(8, w - 6);
      const leftFull = `${bar(m.label)} ${c.faint('·')} ${r ? c.text(short(r.model)) + c.dim(' · ' + (byId(r.provider)?.name || r.provider)) : c.err('no model, press ctrl+k')}${S.agent.route.length > 1 ? c.faint(`  +${S.agent.route.length - 1}`) : ''}`;
      let right = '';
      if (S.busy) {
        const secs = Math.floor((Date.now() - S.t0) / 1000);
        right = `${fg(T.accent)(SPIN[S.spin % SPIN.length])} ${c.soft(`${VERBS[verbIndex(S.t0)]}…`)} ${c.faint('·')} ${c.dim(secs + 's')} ${c.faint('esc')}`;
      } else if (S.status) right = c.warn(S.status);
      right = cut(right, Math.max(0, innerW - 8));
      const left = cut(leftFull, Math.max(4, innerW - width(right) - 1));
      L.push(box());
      L.push(box(left + ' '.repeat(Math.max(1, innerW - width(left) - width(right))) + right));
      L.push(box());
      L.push(frameBot);
      // Footer: stats on the left, key hints on the right when there is room.
      const a = S.agent;
      const ctx = ctxOf(a), win = ctxWindow(r?.model);
      const stats = [`${fmtK(ctx)}${ctx ? ` (${Math.max(1, Math.round((ctx / win) * 100))}%)` : ''}`, '$0.00'];
      if (S.tps) stats.push(`${S.tps} tok/s`);
      if (S.queue.length) stats.push(`${S.queue.length} queued`);
      let fl = c.dim(stats.join('  ·  '));
      let fr = w >= 78
        ? `${c.accent('?')} ${c.dim('help')}  ${c.text('tab')} ${c.dim('mode')}  ${c.text('ctrl+k')} ${c.dim('models')}  ${c.text('ctrl+p')} ${c.dim('commands')}`
        : w >= 54 ? `${c.accent('?')} ${c.dim('help')}  ${c.text('tab')} ${c.dim('mode')}` : '';
      if (!fr) { L.push(cut(fl, w, '')); }
      else {
        fr = cut(fr, Math.max(0, w - 18));
        fl = cut(fl, Math.max(0, w - width(fr) - 1), '');
        L.push(fl + ' '.repeat(Math.max(1, w - width(fl) - width(fr))) + fr);
      }
    }
    scr.set(L, S.dialog || S.perm ? null : cursor);
    scr.dialog = S.dialog ? renderDialog(S.dialog) : null;
    scr.draw();
  }

  // ---------- dialogs ----------
  function renderDialog(D) {
    const dw = Math.max(12, Math.min(D.width || 72, W() - 2));
    const row = (s = '') => b.panel(pad('  ' + s, dw));
    const title = cut(D.title, Math.max(4, dw - 10), '…');
    const out = [row(), row(`${c.bold(c.text(title))}${' '.repeat(Math.max(1, dw - 8 - width(title)))}${c.dim('esc')}`)];
    if (D.kind === 'key') {
      out.push(row());
      (D.lines || []).forEach((l) => wrap(l, dw - 4).forEach((x) => out.push(row(x))));
      out.push(row(), row(`${c.primary('›')} ${D.value ? c.text('•'.repeat(Math.min(D.value.length, dw - 8))) : c.faint('paste the key here')}${c.inverse(' ')}`), row());
      out.push(row(c.faint(`enter save · esc cancel · stored in ${home(configPath)}`)), row());
      return { width: dw, lines: out };
    }
    if (D.search !== undefined) out.push(row(), row(`${D.search ? c.text(D.search) : c.faint(D.hint || 'Search')}${c.inverse(' ')}`));
    out.push(row());
    const items = visible(D);
    const maxRows = Math.max(1, Math.min(18, scr.rows - 16));
    const selIdx = items.indexOf(items.filter((x) => !x.header)[D.sel]);
    const start = Math.max(0, Math.min(selIdx - Math.floor(maxRows / 2), items.length - maxRows));
    const shown = items.slice(start, start + maxRows);
    if (!items.length) out.push(row(c.dim(D.empty || 'No matches')));
    for (const it of shown) {
      if (it.header) { out.push(row(), row(c.bold(c.purple(it.label)) + (it.note ? '  ' + c.faint(it.note) : ''))); continue; }
      const on = it === items[selIdx];
      const right = it.right || '';
      const label = cut(it.label, dw - 6 - width(strip(right)) - 2);
      const gap = Math.max(1, dw - 4 - width(label) - width(strip(right)));
      if (on) out.push(b.panel('  ') + b.sel(c.dark(pad(label + ' '.repeat(gap) + strip(right), dw - 4))) + b.panel('  '));
      else out.push(row((it.dimmed ? c.dim(label) : c.text(label)) + ' '.repeat(gap) + c.dim(right)));
    }
    out.push(row());
    if (D.footer) out.push(row(c.faint(D.footer)), row());
    return { width: dw, lines: out };
  }
  function visible(D) {
    if (D.search === undefined || !D.search) return D.items.filter((x) => !x.searchOnly);
    const q = D.search.toLowerCase().split(/\s+/).filter(Boolean);
    const res = [];
    let lastHeader = null;
    for (const it of D.items) {
      if (it.header) { lastHeader = it; continue; }
      if (it.browseOnly) continue;
      const hay = (it.label + ' ' + (it.right || '') + ' ' + (it.group || '')).toLowerCase();
      if (q.every((x) => hay.includes(x))) { if (lastHeader && !res.includes(lastHeader)) res.push(lastHeader); res.push(it); }
    }
    return res;
  }
  const pickable = (D) => visible(D).filter((x) => !x.header);
  function openDialog(D) { S.dialog = { sel: 0, ...D }; S.menu = null; draw(); }
  function closeDialog() { S.dialog = null; draw(); }

  function palette() {
    const items = [];
    let group = '';
    for (const [g, cmd, desc, keys] of COMMANDS) {
      if (g !== group) { items.push({ header: true, label: g }); group = g; }
      items.push({ label: `${desc}`, right: keys || cmd, group: cmd, value: cmd });
    }
    openDialog({ title: 'Commands', items, search: '', hint: 'Search commands', footer: '↑↓ move · enter run', onPick: (it) => { closeDialog(); command(it.value); } });
  }

  async function modelDialog({ title = 'Select model', onPick } = {}) {
    openDialog({ title, items: [{ header: true, label: 'Finding models…' }], search: '', hint: 'Search models: kimi, glm, deepseek, qwen…', width: 84 });
    const groups = await Promise.all(PROVIDERS.map(async (p) => {
      const ok = p.local || p.engine ? await localUp(p) : ready(p, cfg);
      let models = p.models.slice();
      if (ok || p.publicList) { try { models = await listModels(p, cfg); } catch {} }
      models = offered(p, models);
      if (ok && needsCheck(p, models)) checkModels(p, cfg).then(() => { if (S.dialog?.title === title && !S.dialog.search) modelDialog({ title, onPick }); }).catch(() => {});
      return { p, ok, models };
    }));
    if (S.dialog?.title !== title) return;
    const items = [];
    const tag = (p, m) => [/kimi|glm-5|deepseek-v4|minimax-m3/.test(m) ? '1M' : '', p.engine === 'claude' || p.engine === 'member' || /^opencode-go\//.test(m) ? 'your plan' : p.engine ? 'free · no key' : p.local ? 'this PC' : 'free'].filter(Boolean).join(' · ');
    const route = S.agent.route;
    const best = BEST.filter(([pid]) => groups.find((g) => g.p.id === pid)?.ok);
    if (best.length) {
      items.push({ header: true, label: 'Recommended', note: 'best free coding models you can use now' });
      for (const [pid, m] of best.slice(0, 6)) { const p = byId(pid); items.push({ label: `★ ${short(m)}`, right: `${p.name} · ${tag(p, m)}`, group: p.name + ' ' + m, value: { provider: pid, model: m }, browseOnly: false }); }
    }
    if (route.length) {
      items.push({ header: true, label: 'Your route', note: 'first answers, the rest take over on limits' });
      route.forEach((r, i) => { const p = byId(r.provider); items.push({ label: `${i + 1}. ${short(r.model)}`, right: p?.name || r.provider, group: (p?.name || '') + ' ' + r.model, value: r, browseOnly: true }); });
    }
    for (const g of groups.filter((x) => x.ok)) {
      items.push({ header: true, label: g.p.name, note: g.p.free });
      for (const m of sortByHealth(g.p.id, g.models).slice(0, 80)) items.push({ label: g.p.engine === 'claude' ? claudeName(m) : g.p.engine === 'member' ? memberModel(g.p.id, m) : m, dimmed: !!healthWord({ provider: g.p.id, model: m }), right: healthWord({ provider: g.p.id, model: m }) || (healthOf({ provider: g.p.id, model: m }) ? '✓ answers' : tag(g.p, m)), group: g.p.name, value: { provider: g.p.id, model: m } });
    }
    const locked = groups.filter((x) => !x.ok && !x.p.local && !x.p.engine);
    if (locked.length) {
      items.push({ header: true, label: 'Add a free key to unlock', note: 'enter opens the sign-up page' });
      for (const g of locked) {
        items.push({ label: `${g.p.name}`, right: cut(g.models.slice(0, 3).map(short).join(', '), 40), group: g.p.name + ' ' + g.models.join(' '), value: { provider: g.p.id, model: g.models[0] }, needsKey: true, dimmed: true, browseOnly: true });
        for (const m of g.models) items.push({ label: m, right: `${g.p.name} · needs key`, group: g.p.name, value: { provider: g.p.id, model: m }, needsKey: true, dimmed: true, searchOnly: true });
      }
    }
    const offline = groups.filter((x) => !x.ok && (x.p.local || x.p.engine));
    if (offline.length) { items.push({ header: true, label: 'Not set up' }); offline.forEach((g) => items.push({ label: g.p.name, right: g.p.engine === 'member' ? `/link ${g.p.id}` : g.p.engine === 'claude' ? 'claude.com/claude-code' : g.p.engine ? 'npm i -g opencode-ai' : 'start it to use local models', dimmed: true, value: null, browseOnly: true })); }
    S.dialog.items = items;
    S.dialog.footer = '↑↓ move · enter choose · type to search';
    S.dialog.onPick = (it) => {
      if (!it.value) return;
      if (it.needsKey) { const p = byId(it.value.provider); keyDialog(p, () => { if (ready(p, cfg)) onPick(it.value); }); return; }
      closeDialog(); onPick(it.value);
    };
    draw();
  }

  function keyDialog(p, then, field = 'key') {
    if (field === 'key' && p.signup) openUrl(p.signup);
    const label = field === 'key' ? `${p.name} API key` : `${p.name} ${field.replace(/_/g, ' ').toLowerCase()}`;
    openDialog({ kind: 'key', title: label, provider: p, field, value: '', then, width: 76,
      lines: [c.soft(`Free: ${p.free}.`), c.soft(`Get one at ${c.primary(p.signup)}${process.env.CONDUIT_NO_BROWSER ? '' : ' (opened in your browser)'}. Copy the key and paste it here.`)] });
  }

  async function saveKey(D) {
    const v = D.value.trim();
    closeDialog();
    if (!v) return;
    const p = D.provider;
    if (D.field === 'key') cfg = update((x) => { (x.keys ||= {})[p.id] = v; }); else cfg = update((x) => { (x.extra ||= {})[D.field] = v; });
    S.agent.cfg = cfg;
    const next = (p.extraEnv || [])[D.field === 'key' ? 0 : (p.extraEnv || []).indexOf(D.field) + 1];
    if (next && !cfg.extra?.[next]) { keyDialog(p, D.then, next); return; }
    S.status = `checking ${p.name} key…`; draw();
    const res = await verify(p);
    S.status = '';
    if (!res.ok) { cfg = update((x) => { delete x.keys[p.id]; }); S.agent.cfg = cfg; }
    note(`${p.name}: ${res.note}`, res.ok ? T.ok : T.err, res.ok ? '✓' : '✗');
    D.then?.();
  }

  async function verify(p) {
    return verifyProvider(p, cfg, { timeout: 12_000 });
  }

  async function setupDialog(sel = 0) {
    const order = ['nvidia', 'openrouter', 'gemini', 'kilo', 'groq', 'cloudflare', 'zai', 'pollinations'];
    const list = [...order.map(byId).filter(Boolean), ...PROVIDERS.filter((p) => !order.includes(p.id) && !p.keyless && !p.local && !p.engine)];
    const oc = byId('opencode');
    const ocUp = oc && await localUp(oc);
    const items = [
      { header: true, label: 'Free, no key' },
      { label: 'OpenCode', right: ocUp ? '✓ ready' : 'not installed', value: { info: true } },
      { header: true, label: 'Free with a key', note: 'enter opens the sign-up page, then paste the key' },
      ...list.map((p) => ({ label: `${ready(p, cfg) ? '✓' : '○'} ${p.name}`, right: cut(p.free, 46), value: { provider: p } })),
      { header: true, label: 'Then' },
      { label: 'Use the recommended model order', right: 'best free models that answer now', value: { best: true } },
    ];
    openDialog({ title: 'Set up free models', items, sel, width: 90, footer: '↑↓ move · enter choose · esc close',
      onPick: async (it) => {
        const v = it.value, at = S.dialog.sel;
        if (v.info) { if (!ocUp) openUrl('https://opencode.ai'); return; }
        if (v.best) { closeDialog(); await useBest(); return; }
        keyDialog(v.provider, () => setupDialog(at));
      } });
  }

  async function useBest() {
    const r = await bestRoute(cfg);
    if (!r.length) { note('No models are ready yet. Add a key in /setup or install OpenCode.', T.err, '✗'); return; }
    S.agent.route = r; S.agent.via = null;
    cfg = update((x) => { x.route = r; }); S.agent.cfg = cfg;
    note(`Model order: ${r.map((x) => short(x.model)).join(' → ')}`, T.ok, '✓');
  }

  function setFirst(r) {
    S.agent.route = [r, ...S.agent.route.filter((x) => !(x.provider === r.provider && x.model === r.model))];
    S.agent.via = null;
    cfg = update((x) => { x.route = S.agent.route; }); S.agent.cfg = cfg;
    if (scr.blocks.length) note(`Model: ${short(r.model)} · ${byId(r.provider)?.name || r.provider}`, T.ok, '✓'); else draw();
  }
  function addFallback(r) {
    S.agent.route = [...S.agent.route.filter((x) => !(x.provider === r.provider && x.model === r.model)), r];
    cfg = update((x) => { x.route = S.agent.route; }); S.agent.cfg = cfg;
    note(`Fallback added: ${short(r.model)}. Order: ${S.agent.route.map((x) => short(x.model)).join(' → ')}`, T.ok, '✓');
  }

  function routeDialog(sel = 0) {
    const save = () => { cfg = update((x) => { x.route = S.agent.route; }); S.agent.cfg = cfg; S.agent.via = null; };
    const items = S.agent.route.map((r, i) => ({ label: `${i + 1}. ${short(r.model)}`, right: `${byId(r.provider)?.name || r.provider}${byId(r.provider) && !ready(byId(r.provider), cfg) ? ' · needs key' : ''}`, value: i }));
    openDialog({ title: 'Model order', items, sel, footer: 'enter move to top · u up · d down · x remove · esc done', empty: 'No models. Press ctrl+k.',
      onPick: (it) => { const r = S.agent.route.splice(it.value, 1)[0]; S.agent.route.unshift(r); save(); routeDialog(0); },
      onKey: (k) => {
        const i = pickable(S.dialog)[S.dialog.sel]?.value; if (i === undefined) return false;
        const R = S.agent.route;
        if (k === 'x') { R.splice(i, 1); save(); routeDialog(Math.min(i, R.length - 1)); return true; }
        if (k === 'u' && i > 0) { [R[i - 1], R[i]] = [R[i], R[i - 1]]; save(); routeDialog(i - 1); return true; }
        if (k === 'd' && i < R.length - 1) { [R[i + 1], R[i]] = [R[i], R[i + 1]]; save(); routeDialog(i + 1); return true; }
        return false;
      } });
  }

  // ---------- commands ----------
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
    try { cfg = update((x) => { setCheck(x, cwd, arg === 'off' ? '' : arg); }); S.agent.cfg = cfg; note(arg === 'off' ? 'Turned off for this project' : `Saved. Conduit runs "${arg}" after edits here`, T.ok, '✓'); } catch (e) { note(e.message, T.err, '✗'); }
  }

  async function command(line) {
    const [cmd, ...rest] = line.trim().split(/\s+/);
    const arg = rest.join(' ');
    switch (cmd) {
      case '/model': case '/models': {
        if (arg.includes('/') && byId(arg.split('/')[0])) {
          const p = byId(arg.split('/')[0]), m = arg.split('/').slice(1).join('/');
          if (!modelAllowed(p, m)) note(`${p.name} does not offer ${short(m)} on its free plan. Pick a free model with ctrl+k.`, T.err, '✗');
          else setFirst({ provider: p.id, model: m });
        } else modelDialog({ title: 'Select model', onPick: setFirst });
        break;
      }
      case '/fallback': modelDialog({ title: 'Add a fallback model', onPick: addFallback }); break;
      case '/route': routeDialog(); break;
      case '/helper': modelDialog({ title: 'Model for helper agents', onPick: (r) => { cfg = update((x) => { x.helper = [r]; }); S.agent.cfg = cfg; note(`Helpers run on ${short(r.model)}`, T.ok, '✓'); } }); break;
      case '/setup': setupDialog(); break;
      case '/key': {
        const p = byId(arg);
        if (p && !p.keyless) { keyDialog(p, () => {}); break; }
        openDialog({ title: 'Save an API key', items: PROVIDERS.filter((x) => !x.keyless && !x.local && !x.engine).map((x) => ({ label: `${ready(x, cfg) ? '✓' : '○'} ${x.name}`, right: cut(x.free, 44), value: x })), width: 84, footer: 'enter choose · esc close', onPick: (it) => keyDialog(it.value, () => {}) });
        break;
      }
      case '/providers': {
        const rows = [];
        for (const p of PROVIDERS) {
          const st = p.local || p.engine ? ((await localUp(p)) ? c.ok(p.engine === 'member' ? 'linked' : p.engine ? 'installed' : 'running') : c.faint(p.engine === 'member' ? 'not linked' : p.engine ? 'not installed' : 'not running')) : ready(p, cfg) ? c.ok('key saved') : c.faint('no key');
          rows.push(`${pad(c.text(p.name), 24)}${pad(st, 16)}${c.dim(p.free)}`);
        }
        block((w) => [c.bold(c.text('Providers')), ...rows.map((r) => cut(r, w)), c.faint('/setup adds keys · keys live in ' + home(configPath)), '']);
        break;
      }
      case '/mode': {
        if (MODES[arg]) { setMode(arg); break; }
        openDialog({ title: 'Mode', items: MODE_ORDER.map((m) => ({ label: MODES[m].label, right: MODES[m].note, value: m })), sel: MODE_ORDER.indexOf(S.agent.mode), footer: 'tab also switches', onPick: (it) => { closeDialog(); setMode(it.value); } });
        break;
      }
      case '/agents': case '/crew': {
        const crew = detect();
        openDialog({ title: 'Other coding agents', width: 84, items: crew.map((a) => ({ label: `${a.installed ? '●' : '○'} ${a.name}`, right: a.installed ? (a.headless ? 'enter: give it a task · o: open window' : 'enter: open in its own window') : `not installed · ${a.site}`, dimmed: !a.installed, value: a })),
          footer: 'Freebuff has no headless mode, so it opens in its own window',
          onPick: (it) => { const a = it.value; if (!a.installed) return; closeDialog(); if (a.headless) { S.handTo = a; draw(); } else openAgent(a); },
          onKey: (k) => { const a = pickable(S.dialog)[S.dialog.sel]?.value; if (k === 'o' && a?.installed) { closeDialog(); openAgent(a); return true; } return false; } });
        break;
      }
      case '/new': case '/clear': retire(); S.agent = newAgent(null); scr.clear(); S.changes.clear(); S.undo = []; S.tps = 0; draw(); break;
      case '/sessions': case '/resume': {
        const list = listSessions(cwd).slice(0, 50);
        if (!list.length) { note('No past sessions in this folder.'); break; }
        openDialog({ title: 'Sessions', items: list.map((s) => ({ label: s.title || 'Untitled', right: ago(s.updated), value: s })), search: '', hint: 'Search sessions', width: 84,
          onPick: (it) => { closeDialog(); retire(); S.agent = newAgent(it.value); scr.clear(); replay(it.value.messages); draw(); } });
        break;
      }
      case '/rename': if (arg) { S.agent.title = arg; S.agent.save(); note(`Renamed to "${arg}"`, T.ok, '✓'); } else note('Type /rename followed by a name.'); break;
      case '/undo': {
        if (S.agent.busy) { note('Stop the answer first.'); break; }
        const u = S.undo.pop();
        if (!u) { note('Nothing to undo in this session.'); break; }
        try {
          if (u.existed) fs.writeFileSync(u.file, u.before); else fs.rmSync(u.file, { force: true });
          S.agent.messages.push({ role: 'user', auto: true, content: `(I undid your last change to ${u.path}; it is back to how it was before.)` });
          note(`Undid the last change to ${u.path}`, T.ok, '↶');
        } catch (e) { note(`Could not undo: ${e.message}`, T.err, '✗'); }
        break;
      }
      case '/diff': {
        if (!S.changes.size) { note('No files changed in this session yet.'); break; }
        block(() => [c.bold(c.text('Changed in this session')), ...[...S.changes].map(([f, n]) => `${c.text(f)}  ${c.addFg('+' + n.add)} ${c.delFg('-' + n.del)}`), '']);
        break;
      }
      case '/copy': note(S.lastAnswer && copyText(S.lastAnswer) ? 'Copied the last answer' : 'Nothing to copy yet', T.ok, '✓'); break;
      case '/export': {
        const file = path.join(cwd, `conduit-session-${S.agent.id}.md`);
        const md = S.agent.messages.filter((m) => m.role === 'user' || (m.role === 'assistant' && m.content)).map((m) => `## ${m.role === 'user' ? 'You' : APP}\n\n${m.content}\n`).join('\n');
        fs.writeFileSync(file, `# ${S.agent.title || 'Session'}\n\n${md}`);
        note(`Saved ${rel(file)}`, T.ok, '✓');
        break;
      }
      case '/compact': {
        if (S.busy) { note('Stop the answer first.'); break; }
        note('Writing notes on the earlier messages…'); S.busy = true; S.t0 = Date.now(); draw();
        S.agent.compact().then((r) => note(`Shortened ${r.before} messages to ${r.after}. The full chat is kept in /sessions`, T.ok, '✓'), (e) => note(e.message, T.err, '✗'))
          .finally(() => { S.busy = false; draw(); if (S.queue.length) setTimeout(() => submit(S.queue.shift()), 0); });
        break;
      }
      case '/link': await linkCommand(arg); break;
      case '/unlink': await linkCommand(arg, true); break;
      case '/check': checkCommand(arg.trim()); break;
      case '/init': submit('Look through this project and write an AGENTS.md at its root for coding agents: what the project is, how to install, build, run and test it, the code layout, and conventions to follow. Keep it short and factual. If AGENTS.md exists, improve it.'); break;
      case '/review': submit('Review the uncommitted changes in this project (run git diff and git status). List real bugs and risks first, with file and line, then smaller issues. Do not change any files.'); break;
      case '/status': {
        const r = S.agent.route[0];
        const keys = PROVIDERS.filter((p) => !p.keyless && !p.local && ready(p, cfg)).map((p) => p.name);
        block(() => [c.bold(c.text(`${APP} ${VERSION}`)), `${c.dim(pad('Folder', 10))}${c.text(home(cwd))}`, `${c.dim(pad('Mode', 10))}${c.text(MODES[S.agent.mode].label)} ${c.dim('· ' + MODES[S.agent.mode].note)}`,
          `${c.dim(pad('Model', 10))}${r ? c.text(short(r.model)) + c.dim(' · ' + (byId(r.provider)?.name || r.provider)) : c.err('none')}`, `${c.dim(pad('Fallbacks', 10))}${c.text(String(Math.max(0, S.agent.route.length - 1)))}`,
          `${c.dim(pad('Keys', 10))}${keys.length ? c.text(keys.join(', ')) : c.dim('none yet, /setup')}`, `${c.dim(pad('Settings', 10))}${c.text(home(configPath))}`, '']);
        break;
      }
      case '/doctor': {
        note('Checking providers (this can take a few seconds)…');
        const rows = [];
        rows.push(`${c.ok('✓')} Node ${process.version}`);
        const oc = byId('opencode');
        rows.push((await localUp(oc)) ? `${c.ok('✓')} OpenCode installed, free models ready` : `${c.warn('○')} OpenCode not installed (npm i -g opencode-ai) for free models with no key`);
        const ol = byId('ollama');
        rows.push((await localUp(ol)) ? `${c.ok('✓')} Ollama running` : `${c.dim('○')} Ollama not running (optional)`);
        const keyed = PROVIDERS.filter((x) => !x.keyless && !x.local && ready(x, cfg));
        if (!keyed.length) rows.push(`${c.dim('○')} No cloud keys yet. /setup adds free ones.`);
        const checks = await Promise.all(keyed.map(async (p) => ({ p, v: await verify(p) })));
        for (const { p, v } of checks) rows.push(`${v.ok ? c.ok('✓') : c.err('✗')} ${p.name}: ${v.note}`);
        const timers = `headers ${Math.round(Number(process.env.CONDUIT_HEADERS_TIMEOUT_MS) || 15000) / 1000}s, first token ${Math.round(Number(process.env.CONDUIT_FIRST_TOKEN_TIMEOUT_MS) || 30000) / 1000}s`;
        rows.push(`${c.dim('·')} Timeouts: ${timers}`);
        if (S.agent.route.length) {
          rows.push(`${c.ok('✓')} Route: ${S.agent.route.map((r) => short(r.model)).join(' → ')}`);
          for (const r of S.agent.route) {
            const p = byId(r.provider);
            if (!p) rows.push(`${c.err('✗')} ${r.provider}/${r.model}: unknown provider, will be skipped`);
            else if (!ready(p, cfg) && !p.local) rows.push(`${c.warn('○')} ${p.name} · ${short(r.model)}: no key, will be skipped`);
            else if (!modelAllowed(p, r.model)) rows.push(`${c.warn('○')} ${p.name} · ${short(r.model)}: not free, will be skipped`);
          }
        } else rows.push(`${c.err('✗')} No models on the route. Press ctrl+k.`);
        block(() => [c.bold(c.text('Doctor')), ...rows, '']); draw();
        break;
      }
      case '/sidebar': scr.sideOn = !scr.sideOn; draw(); break;
      case '/cost': note(`${fmtK(S.agent.usage.prompt)} tokens in, ${fmtK(S.agent.usage.completion)} out. Free models cost $0.00.`); break;
      case '/app': { const { startApp } = await import('../server.js'); await startApp({ cwd, open: true, quiet: true }); note('Opened the desktop app. It runs while this terminal is open.', T.ok, '✓'); break; }
      case '/help': case '/?': helpBlock(); break;
      case '/exit': case '/quit': case '/q': quit(); return;
      default: note(`Unknown command ${cmd}. Press ctrl+p to see them all.`, T.err, '✗');
    }
    draw();
  }

  function openAgent(a) { try { openWindow(a.id, cwd); note(`Opened ${a.name} in its own window`, T.ok, '✓'); } catch (e) { note(e.message, T.err, '✗'); } }

  function helpBlock() {
    const keys = [['enter', 'send'], ['alt+enter / ctrl+j', 'new line'], ['tab', 'switch mode (Build, Auto, Plan)'], ['esc', 'stop the current task'], ['ctrl+k', 'switch model'], ['ctrl+p', 'all commands'], ['ctrl+b', 'sidebar'], ['pgup / pgdn / wheel', 'scroll'], ['@file', 'mention a file'], ['!cmd', 'run a shell command yourself'], ['ctrl+c twice', 'quit']];
    block((w) => [c.bold(c.text(`${APP} ${VERSION}`)) + c.dim('  an open-source coding agent on free models'), '',
      ...keys.map(([k, v]) => `${c.text(pad(k, 22))}${c.dim(v)}`), '',
      ...COMMANDS.map(([, k, v]) => `${c.primary(pad(k, 12))}${c.dim(v)}`), '']);
  }

  function setMode(m) { S.agent.mode = m; cfg = update((x) => { x.mode = m; }); S.agent.cfg = cfg; draw(); }
  const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 3600 ? `${Math.max(1, Math.round(s / 60))}m ago` : s < 86400 ? `${Math.round(s / 3600)}h ago` : `${Math.round(s / 86400)}d ago`; };

  function replay(messages) {
    for (const m of messages) {
      if (m.auto) continue;
      if (m.role === 'user' && typeof m.content === 'string' && !m.content.startsWith('(I undid')) userBlock(plain(m.content));
      else if (m.role === 'assistant' && m.content?.trim()) { const blk = mdBlock(); blk.text = plain(m.content); S.lastAnswer = m.content; }
    }
  }

  // ---------- sending ----------
  async function submit(text) {
    if (S.busy) { S.queue.push(text); draw(); return; }
    scr.scroll = 0;
    if (S.handTo) return handOff(text);
    if (text.startsWith('!')) { userBlock(text); return runBang(text.slice(1)); }
    userBlock(text);
    S.busy = true; S.t0 = Date.now(); S.cur_md = null; S.turnTok = S.agent.usage.completion; S.chars = 0;
    draw();
    S.agent.send(text).catch(onError);
  }

  async function handOff(text) {
    const a = S.handTo; S.handTo = null;
    userBlock(`${a.name}: ${text}`);
    S.busy = true; S.t0 = Date.now();
    const out = { text: '', render: (w) => [...out.text.split('\n').filter((l) => l.trim()).slice(-200).flatMap((l) => wrap(c.soft(l), w)), ''] };
    add(out);
    const ctl = new AbortController(); S.crewCtl = ctl;
    try {
      const code = await runHeadless(a.id, text, { cwd, signal: ctl.signal, onData: (d) => { out.text += plain(d); draw(); } });
      block(() => [`${c.dim('▣')} ${c.dim(a.name)} ${c.faint('·')} ${c.dim(`exit ${code}`)}`, '']);
    } catch (e) { note(e.message, T.err, '✗'); }
    S.busy = false; S.crewCtl = null; draw();
  }

  async function runBang(cmd) {
    const { TOOLS } = await import('../tools.js');
    S.busy = true; S.t0 = Date.now();
    const id = 'bang' + Date.now();
    onTool({ id, name: 'shell', target: cmd });
    try {
      const result = plain(await TOOLS.shell.run({ command: cmd }, { env: childEnv(keyNames()), cwd, onOutput: (d) => onToolOut({ id, data: plain(d) }) }));
      onToolDone({ id, name: 'shell', target: cmd, ok: true, result });
      S.agent.messages.push({ role: 'user', content: `I ran \`${cmd}\` myself:\n${result.slice(0, 4000)}` });
    } catch (e) { onToolDone({ id, name: 'shell', target: cmd, ok: false, result: e.message }); }
    finally { S.busy = false; draw(); }
  }

  // ---------- keys ----------
  function fileList() {
    if (S.files) return S.files;
    const out = [];
    const skip = new Set(['node_modules', '.git', 'dist', 'build', '.next', '__pycache__', '.venv']);
    (function walk(d, depth) {
      if (depth > 6 || out.length > 3000) return;
      let es; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of es) { if (skip.has(e.name)) continue; const f = path.join(d, e.name); if (e.isDirectory()) walk(f, depth + 1); else out.push(path.relative(cwd, f).split(path.sep).join('/')); }
    })(cwd, 0);
    return (S.files = out);
  }

  function updateMenu() {
    const before = S.input.slice(0, S.cur);
    const slash = /^\/(\S*)$/.exec(S.input) && S.cur === S.input.length;
    const at = /(^|\s)@([^\s]*)$/.exec(before);
    if (slash) {
      const q = S.input.slice(1).toLowerCase();
      const items = COMMANDS.filter(([, k]) => k.slice(1).startsWith(q)).sort((x, y) => (y[1] === '/' + q) - (x[1] === '/' + q)).map(([, k, v]) => ({ label: k, desc: v, value: k }));
      S.menu = items.length ? { kind: 'slash', items, sel: Math.min(S.menu?.kind === 'slash' ? S.menu.sel : 0, items.length - 1) } : null;
    } else if (at) {
      const q = at[2].toLowerCase();
      const items = fileList().filter((f) => f.toLowerCase().includes(q)).sort((a, b2) => a.length - b2.length).slice(0, 8).map((f) => ({ label: f, value: f }));
      S.menu = items.length ? { kind: 'files', items, sel: 0, start: before.length - at[2].length - 1 } : null;
    } else S.menu = null;
  }

  function insert(s) { S.input = S.input.slice(0, S.cur) + s + S.input.slice(S.cur); S.cur += s.length; }

  function onKey(ch, key = {}) {
    if (S.closed) return;
    const name = key.name;
    if (name === 'paste-start') { S.pasting = true; return; }
    if (name === 'paste-end') { S.pasting = false; updateMenu(); return draw(); }
    if (S.pasting) {
      if (S.dialog?.kind === 'key') S.dialog.value += (ch || '').replace(/[\r\n]/g, '');
      else if (S.dialog?.search !== undefined) S.dialog.search += (ch || '').replace(/[\r\n]/g, '');
      else if (ch === '\r') { S.pastedCR = true; insert('\n'); }
      else if (ch === '\n' && S.pastedCR) S.pastedCR = false;
      else { S.pastedCR = false; insert(ch || ''); }
      return;
    }

    if (key.ctrl && name === 'c') {
      if (S.dialog) { closeDialog(); return; }
      if (S.perm) return answerPerm(2);
      if (S.busy) { stop(); return; }
      if (S.input) { S.input = ''; S.cur = 0; S.menu = null; return draw(); }
      if (Date.now() - S.lastCtrlC < 1500) return quit();
      S.lastCtrlC = Date.now(); S.status = 'press ctrl+c again to quit'; draw(); setTimeout(() => { S.status = ''; draw(); }, 1500); return;
    }

    if (name === 'pageup') return scr.scrollBy(Math.floor(scr.rows / 2));
    if (name === 'pagedown') return scr.scrollBy(-Math.floor(scr.rows / 2));
    if (key.ctrl && name === 'end') return scr.scrollBy(-1e9);

    const D = S.dialog;
    if (D?.kind === 'key') {
      if (name === 'escape') return closeDialog();
      if (name === 'return') return void saveKey(D);
      if (name === 'backspace') { D.value = D.value.slice(0, -1); return draw(); }
      if (ch && !key.ctrl && !key.meta && ch >= ' ') { D.value += ch; return draw(); }
      return;
    }
    if (D) {
      const items = pickable(D);
      if (name === 'escape') return closeDialog();
      if (name === 'up' || (key.ctrl && name === 'p' && false)) { D.sel = (D.sel - 1 + items.length) % Math.max(1, items.length); return draw(); }
      if (name === 'down' || name === 'tab') { D.sel = (D.sel + 1) % Math.max(1, items.length); return draw(); }
      if (name === 'pageup' || name === 'pagedown') return;
      if (name === 'return') { const it = items[D.sel]; if (it) D.onPick?.(it); return draw(); }
      if (D.onKey && ch && !key.ctrl && (D.search === undefined) && D.onKey(ch)) return;
      if (D.search !== undefined) {
        if (name === 'backspace') { D.search = D.search.slice(0, -1); D.sel = 0; return draw(); }
        if (ch && !key.ctrl && !key.meta && ch >= ' ') { D.search += ch; D.sel = 0; return draw(); }
      }
      return;
    }
    if (S.perm) {
      // Keys from a sentence you were still typing must not answer: wait for a short pause first.
      const now = Date.now(), early = !S.perm.ready && now - S.perm.at < PERM_PAUSE;
      S.perm.at = now;
      if (early && name !== 'escape') return;
      S.perm.ready = true;
      if (name === 'left' || name === 'up') { S.perm.sel = (S.perm.sel + permChoices(S.perm.p).length - 1) % permChoices(S.perm.p).length; return draw(); }
      if (name === 'right' || name === 'down' || name === 'tab') { S.perm.sel = (S.perm.sel + 1) % permChoices(S.perm.p).length; return draw(); }
      if (name === 'return') return answerPerm(S.perm.sel);
      if (name === 'escape' || ch === 'n') return answerPerm(2);
      if (['1', '2', '3'].includes(ch) && Number(ch) <= permChoices(S.perm.p).length) return answerPerm(Number(ch) - 1);
      if (ch === 'y') return answerPerm(0);
      if (ch === 'a' && S.perm.p.always) return answerPerm(1);
      if (ch === 'a') return;
      return;
    }
    const M = S.menu;
    if (M) {
      if (name === 'up') { M.sel = (M.sel - 1 + M.items.length) % M.items.length; return draw(); }
      if (name === 'down') { M.sel = (M.sel + 1) % M.items.length; return draw(); }
      if (name === 'escape') { S.menu = null; return draw(); }
      if (name === 'tab' || (name === 'return' && M.kind === 'files')) {
        const it = M.items[M.sel];
        if (M.kind === 'slash') { S.input = it.value + ' '; S.cur = S.input.length; S.menu = null; }
        else { S.input = S.input.slice(0, M.start) + '@' + it.value + ' ' + S.input.slice(S.cur); S.cur = M.start + it.value.length + 2; S.menu = null; }
        return draw();
      }
      if (name === 'return' && M.kind === 'slash') { const it = M.items[M.sel]; S.input = ''; S.cur = 0; S.menu = null; S.history.push(it.value); command(it.value); return; }
    }

    if (name === 'escape') {
      if (S.handTo) { S.handTo = null; return draw(); }
      if (S.busy) { stop(); return; }
      if (scr.scroll) return scr.scrollBy(-1e9);
      if (S.input && Date.now() - (S.lastEsc || 0) < 600) { S.input = ''; S.cur = 0; }
      S.lastEsc = Date.now(); return draw();
    }
    if (name === 'tab' || (key.meta && name === 'm')) { setMode(MODE_ORDER[(MODE_ORDER.indexOf(S.agent.mode) + (key.shift ? 2 : 1)) % 3]); return; }
    if (key.ctrl && name === 'p') return palette();
    if (key.ctrl && name === 'k') return void command('/model');
    if (key.ctrl && name === 'b') return void command('/sidebar');
    if (key.ctrl && name === 'n') return void command('/new');
    if ((name === 'return' && key.meta) || (name === 'enter' && !key.meta) || (key.ctrl && name === 'j')) { insert('\n'); return draw(); }
    if (name === 'return') {
      if (S.input.endsWith('\\') && S.cur === S.input.length) { S.input = S.input.slice(0, -1) + '\n'; S.cur = S.input.length; return draw(); }
      const text = S.input.trim();
      if (!text) return;
      S.history.push(S.input); S.hIndex = -1;
      S.input = ''; S.cur = 0; S.menu = null;
      if (text.startsWith('/') && !text.includes('\n')) command(text); else submit(text);
      return draw();
    }
    if (name === 'backspace') { if (S.cur > 0) { const before = [...S.input.slice(0, S.cur)]; const last = before.pop(); S.input = before.join('') + S.input.slice(S.cur); S.cur -= last.length; } }
    else if (name === 'delete') { const after = [...S.input.slice(S.cur)]; after.shift(); S.input = S.input.slice(0, S.cur) + after.join(''); }
    else if (name === 'left') { if (S.cur > 0) S.cur -= [...S.input.slice(0, S.cur)].pop().length; }
    else if (name === 'right') { if (S.cur < S.input.length) S.cur += [...S.input.slice(S.cur)][0].length; }
    else if (name === 'home' || (key.ctrl && name === 'a')) S.cur = S.input.lastIndexOf('\n', S.cur - 1) + 1;
    else if (name === 'end' || (key.ctrl && name === 'e')) { const n = S.input.indexOf('\n', S.cur); S.cur = n < 0 ? S.input.length : n; }
    else if (key.ctrl && name === 'u') { S.input = S.input.slice(S.cur); S.cur = 0; }
    else if (key.ctrl && name === 'w') { const before = S.input.slice(0, S.cur).replace(/\S+\s*$/, ''); S.input = before + S.input.slice(S.cur); S.cur = before.length; }
    else if (name === 'up' || name === 'down') {
      const multi = S.input.includes('\n');
      if (!multi && S.history.length) {
        if (name === 'up') S.hIndex = S.hIndex < 0 ? S.history.length - 1 : Math.max(0, S.hIndex - 1);
        else S.hIndex = S.hIndex < 0 ? -1 : S.hIndex + 1 >= S.history.length ? -1 : S.hIndex + 1;
        S.input = S.hIndex < 0 ? '' : S.history[S.hIndex]; S.cur = S.input.length;
      } else if (multi) {
        const lineStart = S.input.lastIndexOf('\n', S.cur - 1) + 1, col = S.cur - lineStart;
        if (name === 'up' && lineStart > 0) { const prevStart = S.input.lastIndexOf('\n', lineStart - 2) + 1; S.cur = Math.min(prevStart + col, lineStart - 1); }
        if (name === 'down') { const next = S.input.indexOf('\n', S.cur); if (next >= 0) { const nextEnd = S.input.indexOf('\n', next + 1); S.cur = Math.min(next + 1 + col, nextEnd < 0 ? S.input.length : nextEnd); } }
      }
    } else if (ch && !key.ctrl && !key.meta && ch >= ' ') insert(ch);
    else return;
    updateMenu();
    draw();
  }

  /** Buttons for a request. "Always" is offered only when the agent allows it, and says exactly what it covers. */
  function permChoices(p) {
    return [{ label: 'Allow once', answer: 'yes' }, ...(p.always ? [{ label: `Always allow ${p.always}`, answer: 'always' }] : []), { label: 'Reject', answer: 'no' }];
  }

  function answerPerm(i) {
    const P = S.perm; if (!P) return;
    S.perm = null;
    const pick = permChoices(P.p)[i]?.answer || 'no';
    S.agent.answer(P.p.id, pick);
    if (pick === 'no') note('Rejected', T.err, '✗');
    draw();
  }

  function retire() { S.agent.abort(); S.agent.removeAllListeners(); S.agent.save(); S.busy = false; tools.clear(); S.queue = []; S.perm = null; }
  function stop() { S.agent.abort(); S.crewCtl?.abort(); S.queue = []; if (S.perm) answerPerm(2); }

  function quit() {
    if (S.closed) return;
    S.closed = true;
    clearInterval(timer);
    S.agent.abort(); S.agent.save();
    scr.stop();
    if (stdin.isTTY) stdin.setRawMode(false);
    stdin.pause();
    stdout.write(`${c.dim(`${APP}: session "${S.agent.title || 'New session'}" saved. Continue with`)} ${c.text(APP.toLowerCase() + ' -c')}\n`);
    S.resolve?.();
  }

  // ---------- start ----------
  // Mouse wheel arrives as SGR mouse reports; take those out before the keyboard parser sees them.
  const keys = new PassThrough();
  readline.emitKeypressEvents(keys);
  keys.on('keypress', onKey);
  stdin.on('data', (d) => {
    const s = d.toString('utf8').replace(/\x1b\[<(\d+);(\d+);(\d+)([Mm])/g, (_, btn) => {
      if (btn === '64') scr.scrollBy(3); else if (btn === '65') scr.scrollBy(-3);
      return '';
    });
    if (s) keys.write(s);
  });
  if (stdin.isTTY) stdin.setRawMode(true);
  stdin.resume();
  scr.start();
  stdout.on('resize', () => { scr.flush(); draw(); });
  const timer = setInterval(() => { if (S.busy) { S.spin++; draw(); } }, 90);
  timer.unref?.();
  const exitClean = () => scr.stop();
  process.once('exit', exitClean);

  if (session) { replay(session.messages); }
  draw();
  if (firstRun && !model) setupDialog();
  if (initial) submit(initial);

  return new Promise((res) => { S.resolve = res; });
}
