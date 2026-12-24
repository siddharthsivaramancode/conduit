// Claude Code as an engine: Conduit sends the message to the `claude` program on this computer, shows its work, and
// answers its permission questions with Conduit's own panel. It runs on the user's own Claude plan and sign-in.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { which, direct, childEnv } from '../safe.js';
import { killTree } from '../tools.js';

let found, foundAt = 0;
export function claudePath() {
  if (found === undefined || Date.now() - foundAt > 60_000) { found = which('claude'); foundAt = Date.now(); }
  return found;
}
export const claudeUp = () => !!direct(claudePath());
export const CLAUDE_MODELS = ['default', 'opus', 'sonnet', 'haiku'];
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

/** Claude Code refuses to start inside itself, and must not see provider keys. */
export function claudeEnv(secretNames = []) {
  const env = childEnv(secretNames);
  for (const k of Object.keys(env)) if (/^CLAUDE(CODE$|_CODE_)/.test(k) && !/^CLAUDE_CODE_(OAUTH_TOKEN|USE_|GIT_BASH_PATH)/.test(k)) delete env[k];
  return env;
}

// ---------- the models of the user's own plan ----------
const BASIC = CLAUDE_MODELS.map((id) => ({ id, name: id === 'default' ? 'Claude Code' : id[0].toUpperCase() + id.slice(1), note: id === 'default' ? 'Your usual model' : '', old: false, efforts: [] }));
let plan = null, planAt = 0, asking = null;
/** What is known right now, without asking. */
export const claudePlan = () => plan || BASIC;
export const claudeName = (id) => claudePlan().find((m) => m.id === id)?.name || String(id);
const say = (v, n) => String(v ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, n);
/** Claude Code's own model list. It is told when a session opens, before any message, so asking uses none of the plan. */
export function claudeModels({ timeout = 8000 } = {}) {
  if (plan && Date.now() - planAt < 10 * 60_000) return Promise.resolve(plan);
  if (!plan && planAt && Date.now() - planAt < 60_000) return Promise.resolve(BASIC); // it just failed
  return (asking ||= askModels(timeout).then((l) => { planAt = Date.now(); if (l.length) plan = l; return claudePlan(); }).finally(() => { asking = null; }));
}
function askModels(timeout) {
  const prog = direct(claudePath()); if (!prog) return Promise.resolve([]);
  return new Promise((resolve) => {
    const child = spawn(prog.cmd, [...prog.args, '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--setting-sources', 'user', '--strict-mcp-config', '--settings', '{"disableAllHooks":true}', '--no-session-persistence'],
      { cwd: os.homedir(), windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: claudeEnv() });
    let buf = '', ended = false;
    const end = (list) => { if (ended) return; ended = true; clearTimeout(timer); killTree(child); resolve(list); };
    const timer = setTimeout(() => end([]), timeout);
    child.on('error', () => end([])); child.on('close', () => end([])); child.stdin.on('error', () => {});
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => {
      buf += d; if (buf.length > 5_000_000) return end([]);
      let i; while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1); let j; try { j = JSON.parse(line); } catch { continue; }
        // The same answer also holds the account. Only the models are kept.
        if (j?.type === 'control_response') { const l = j.response?.response?.models; return end((Array.isArray(l) ? l : []).slice(0, 40).map(modelOf).filter(Boolean)); }
      }
    });
    child.stdin.write(JSON.stringify({ type: 'control_request', request_id: 'models', request: { subtype: 'initialize' } }) + '\n');
  });
}
function modelOf(m) {
  const id = String(m?.value || ''); if (!/^[\w.[\]-]{1,80}$/.test(id)) return null;
  const usual = id === 'default', note = say(m.description, 90);
  return { id, name: usual ? 'Claude Code' : say(m.displayName, 40) || id, note: usual ? `Your usual model${/^\w+ [\d.]+/.test(note) ? `, ${note.match(/^\w+ [\d.]+/)[0]}` : ''}` : note, old: !!m.overflow, efforts: EFFORTS.filter((e) => m.supportedEffortLevels?.includes?.(e)) };
}

const NAMES = { Read: 'read_file', Write: 'write_file', Edit: 'edit_file', MultiEdit: 'edit_file', Bash: 'shell', PowerShell: 'shell', Glob: 'glob', Grep: 'grep', WebFetch: 'web_fetch', WebSearch: 'web_search', TodoWrite: 'todo' };
const nameOf = (n) => NAMES[n] || String(n);
const targetOf = (i = {}) => String(i.file_path || i.path || i.command || i.pattern || i.url || i.query || i.description || '');
const diffOf = (name, i = {}) => (name === 'Edit' ? { path: i.file_path, old: i.old_string ?? '', new: i.new_string ?? '' } : name === 'Write' ? { path: i.file_path, old: '', new: i.content ?? '' } : undefined);

/** What a permission question looks like in Conduit's panel. */
export function questionOf(name, i = {}) {
  const file = String(i.file_path || '');
  if (name === 'Edit') return { tool: 'edit_file', kind: 'write', target: file, args: { path: file, old_string: String(i.old_string ?? ''), new_string: String(i.new_string ?? '') } };
  if (name === 'Write') return { tool: 'write_file', kind: 'write', target: file, args: { path: file, content: String(i.content ?? '') } };
  if (name === 'Bash' || name === 'PowerShell') return { tool: 'shell', kind: 'run', target: String(i.command || '') };
  if (name === 'WebFetch' || name === 'WebSearch') return { tool: nameOf(name), kind: 'net', target: String(i.url || i.query || '') };
  if (name === 'Read' || name === 'Grep' || name === 'Glob') { const p = String(i.file_path || i.path || ''); return { tool: nameOf(name), kind: 'read', target: p || String(i.pattern || ''), ...(p ? { args: { path: p } } : { outside: true }) }; }
  return { tool: String(name), kind: 'write', target: JSON.stringify(i).slice(0, 400), outside: true };
}

const READS = ['Read', 'Grep', 'Glob'];
const ACTS = ['Edit', 'Write', 'Bash', 'PowerShell', 'WebFetch', 'WebSearch'];
const SECRETS = ['.env', '.env.*', '*.pem', '*.key', '*.p12', '*.pfx', 'id_rsa*', 'id_ed25519*', '.npmrc', '.netrc', '.git-credentials', '*credentials*'];
/** These always ask, even when the user's own Claude settings allow them, so Conduit's panel is never skipped. */
const RULES = JSON.stringify({ permissions: { ask: [...ACTS, ...SECRETS.map((s) => `Read(**/${s})`)] } });

const LOGIN = /not logged in|\/login|authentication|invalid api key|oauth|401/i, LIMIT = /limit|429|quota|overloaded|credit balance/i;
function failure(text, shown) {
  const login = LOGIN.test(text) && !/limit/i.test(text);
  const e = new Error(login ? 'Claude Code is not signed in. Open a terminal, run "claude", and sign in there once.' : `Claude Code: ${String(text).trim().slice(0, 300) || 'it stopped without an answer'}`);
  e.beforeOutput = !shown; e.status = login ? 401 : /requires usage credits/i.test(text) ? 402 : LIMIT.test(text) ? 429 : 0;
  return e;
}

/**
 * Run one message through Claude Code. Same events as the other engine; ask(req) resolves to 'yes' or 'no'.
 * Resolves to { sessionId, text, usage }.
 */
export function runClaudeCode({ cwd, model = 'default', effort, text, sessionId, fork = false, mode = 'ask', signal, emit = () => {}, ask, keep = true, secretNames = [], onSession = () => {}, bin = claudePath() }) {
  const prog = direct(bin);
  if (!prog) return Promise.reject(Object.assign(new Error('Claude Code is not installed. Get it at https://claude.com/claude-code'), { beforeOutput: true }));
  const args = [...prog.args, '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--permission-prompt-tool', 'stdio', '--permission-mode', 'default', '--tools', (mode === 'plan' ? READS : [...READS, ...ACTS, 'TodoWrite']).join(','),
    // Only the user's own settings: a downloaded project could bring hooks that run commands.
    '--setting-sources', 'user', '--strict-mcp-config', '--settings', RULES];
  if (/^[\w.[\]-]+$/.test(model) && model !== 'default') args.push('--model', model);
  if (EFFORTS.includes(effort)) args.push('--effort', effort);
  if (/^[\w-]{1,80}$/.test(sessionId || '')) args.push('--resume', sessionId, ...(fork ? ['--fork-session'] : []));
  if (!keep) args.push('--no-session-persistence');
  return new Promise((resolve, reject) => {
    const child = spawn(prog.cmd, args, { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: claudeEnv(secretNames) });
    let buf = '', err = '', sid = sessionId || null, out = '', shown = false, open = false, settled = false;
    const names = new Map(), usage = { prompt: 0, completion: 0 };
    const stop = () => killTree(child);
    const finish = (fn, v) => { if (settled) return; settled = true; signal?.removeEventListener('abort', stop); fn(v); };
    const write = (o) => { if (child.stdin.writable) child.stdin.write(JSON.stringify(o) + '\n'); };
    signal?.addEventListener('abort', stop, { once: true });
    if (signal?.aborted) stop();
    child.stdin.on('error', () => {});
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d) => { err = (err + d).slice(-2000); });

    /** A file inside the project is shown by its short path. */
    const short = (i = {}) => { const f = i.file_path && path.relative(cwd, path.resolve(cwd, String(i.file_path))); return f && !f.startsWith('..') && !path.isAbsolute(f) ? { ...i, file_path: f.split(path.sep).join('/') } : i; };
    async function question(j) {
      const r = j.request || {}, reply = (response) => write({ type: 'control_response', response: { subtype: 'success', request_id: j.request_id, response } });
      if (r.subtype !== 'can_use_tool') return write({ type: 'control_response', response: { subtype: 'error', request_id: j.request_id, error: 'Not supported here' } });
      let yes = 'no'; try { if (ask) yes = await ask({ ...questionOf(r.tool_name, short(r.input)), engine: true }); } catch {}
      reply(yes === 'yes' ? { behavior: 'allow', updatedInput: r.input || {} } : { behavior: 'deny', message: 'The user said no. Do not try it another way; ask what they want instead.' });
    }
    function onLine(j) {
      if (!j || typeof j !== 'object') return;
      if (j.session_id && j.session_id !== sid) { sid = String(j.session_id); onSession(sid); }
      if (j.type === 'control_request') return question(j);
      if (j.parent_tool_use_id) return;
      const blocks = Array.isArray(j.message?.content) ? j.message.content : [];
      if (j.type === 'stream_event') {
        const e = j.event || {}, d = e.delta || {};
        if (e.type === 'content_block_start' && e.content_block?.type === 'text') open = false;
        if (d.type === 'text_delta' && d.text) { shown = true; if (!open) { open = true; if (out) { out += '\n\n'; emit('text', '\n\n'); } } out += d.text; emit('text', d.text); }
        else if (d.type === 'thinking_delta' && d.thinking) emit('think', d.thinking);
      } else if (j.type === 'assistant') {
        for (const b of blocks) if (b?.type === 'tool_use') { shown = true; names.set(b.id, b); emit('tool', { id: b.id, name: nameOf(b.name), target: targetOf(b.input || {}), kind: 'engine' }); }
        const u = j.message?.usage; if (u) { usage.context = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.output_tokens || 0); emit('usage', { context: usage.context }); }
      } else if (j.type === 'user') {
        for (const b of blocks) {
          const t = b?.type === 'tool_result' && names.get(b.tool_use_id); if (!t) continue;
          const result = typeof b.content === 'string' ? b.content : Array.isArray(b.content) ? b.content.map((x) => x?.text ?? '').join('') : '';
          emit('tool_done', { id: t.id, name: nameOf(t.name), target: targetOf(t.input || {}), kind: 'engine', ok: !b.is_error, result, ...(b.is_error ? {} : { diff: diffOf(t.name, t.input || {}) }) });
        }
      } else if (j.type === 'result') {
        const u = j.usage || {}; usage.prompt = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0); usage.completion = u.output_tokens || 0;
        child.stdin.end();
        if (j.is_error || (j.subtype && j.subtype !== 'success')) return finish(reject, Object.assign(failure(j.result || (j.errors || []).join(' ') || err || j.subtype, shown), { noSession: /no conversation found/i.test(`${j.result} ${j.errors} ${err}`) }));
        if (!out && j.result) { out = String(j.result); emit('text', out); }
        finish(resolve, { sessionId: sid, text: out, usage });
      }
    }
    child.stdout.on('data', (d) => {
      buf += d; let i;
      while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); let j; try { j = JSON.parse(line); } catch { continue; } onLine(j); }
      if (buf.length > 20_000_000) buf = '';
    });
    child.on('error', (e) => finish(reject, Object.assign(e, { beforeOutput: !shown })));
    child.on('close', (code) => {
      if (signal?.aborted) return finish(resolve, { sessionId: sid, text: out, usage, aborted: true });
      finish(reject, Object.assign(failure(err.trim().split('\n').pop() || `it stopped (exit ${code})`, shown), { noSession: /no conversation found/i.test(err) }));
    });
    write({ type: 'user', message: { role: 'user', content: text } });
  });
}

// ---------- connecting ----------
const ownFile = () => (process.env.CLAUDE_CONFIG_DIR ? path.join(process.env.CLAUDE_CONFIG_DIR, '.claude.json') : path.join(os.homedir(), '.claude.json'));
/** Is Conduit's board already one of Claude's tools? Only that one name is looked at. */
export function boardLinked() { try { return !!JSON.parse(fs.readFileSync(ownFile(), 'utf8')).mcpServers?.conduit; } catch { return false; } }

function run(args, timeout = 20_000) {
  const prog = direct(claudePath()); if (!prog) return Promise.resolve({ code: -1, out: '', err: 'not installed' });
  return new Promise((ok) => execFile(prog.cmd, [...prog.args, ...args], { cwd: os.homedir(), windowsHide: true, timeout, env: claudeEnv(), maxBuffer: 1_000_000 }, (e, out, err) => ok({ code: e ? e.code ?? -1 : 0, out: String(out), err: String(err) })));
}
/** { installed, signedIn, plan, board }. The account's email and organisation are never passed on. */
export async function claudeStatus() {
  if (!claudeUp()) return { installed: false, signedIn: false, plan: '', board: false };
  let j = {}; try { j = JSON.parse((await run(['auth', 'status'])).out); } catch {}
  return { installed: true, signedIn: j.loggedIn === true, plan: /^[a-z]{2,12}$/i.test(j.subscriptionType || '') ? j.subscriptionType : '', board: boardLinked() };
}
/** Give Claude Code, in any terminal, the shared board and the free models. Leaves an existing link alone. */
export async function linkBoard(script) {
  if (boardLinked()) return true;
  const node = process.versions.electron ? which('node') : process.execPath;
  if (!node) return false;
  await run(['mcp', 'add', '--scope', 'user', 'conduit', '--', node, script, 'mcp']);
  return boardLinked();
}
