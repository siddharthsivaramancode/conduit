// OpenCode as an engine: Conduit sends the message to the `opencode` program and shows its work.
// This is how OpenCode's free models (no key needed) and every provider configured in OpenCode become usable.
import { killTree } from '../tools.js';
import os from 'node:os';
import { which, direct, childEnv } from '../safe.js';
import { keyNames } from '../providers.js';
import { spawn, execFile } from 'node:child_process';

let binCache;
/** Find the real OpenCode program (on Windows, the .exe behind npm's .cmd shim, so no shell quoting is involved). */
export function opencodeBin() {
  if (binCache === undefined) { const d = direct(which('opencode')); binCache = d && !d.args.length ? d.cmd : null; }
  return binCache;
}

/** OpenCode loads plugins and tool servers from a project's own opencode.json. A cloned repository must not start those. */
const engineEnv = (more = {}) => ({ ...childEnv(keyNames()), OPENCODE_DISABLE_PROJECT_CONFIG: '1', OPENCODE_CONFIG_PROJECT_DISABLE: '1', ...more });

let modelCache = null;
/** Models OpenCode can use right now, e.g. "opencode/deepseek-v4.1-flash-free", "ollama/qwen2.5-coder:7b". */
export function opencodeModels() {
  if (modelCache && Date.now() - modelCache.at < 10 * 60_000) return Promise.resolve(modelCache.list);
  const bin = opencodeBin();
  if (!bin) return Promise.resolve([]);
  return new Promise((resolve) => {
    execFile(bin, ['models'], { timeout: 30_000, windowsHide: true, maxBuffer: 4_000_000, cwd: os.homedir(), env: engineEnv() }, (err, stdout) => {
      const list = String(stdout || '').split(/\r?\n/).map((s) => s.trim()).filter((s) => /^[\w.-]+\/\S+$/.test(s) && !/^(ollama|lmstudio)\//.test(s));
      // Free OpenCode models first, they need no key.
      list.sort((a, b) => (b.startsWith('opencode/') - a.startsWith('opencode/')) || (b.endsWith('-free') - a.endsWith('-free')) || a.localeCompare(b));
      if (list.length) modelCache = { at: Date.now(), list };
      resolve(list);
    });
  });
}

const TOOL_NAMES = { read: 'read_file', write: 'write_file', edit: 'edit_file', bash: 'shell', glob: 'glob', grep: 'grep', list: 'list_dir', webfetch: 'web_fetch', todowrite: 'todo', task: 'task' };

function targetOf(input = {}) {
  return input.filePath || input.path || input.command || input.pattern || input.url || input.description || '';
}

// ---------------------------------------------------------------------------
// OpenCode's own server (`opencode serve`): lets OpenCode stop and ask before it edits or runs anything.
// One server is shared by every chat; it listens on 127.0.0.1 only, behind a password it prints at start.

let srv = null; // Promise<{ base, auth, child, listeners }>

function startServer() {
  if (srv) return srv;
  const bin = opencodeBin();
  if (!bin) return Promise.reject(new Error('OpenCode is not installed. Get it at https://opencode.ai'));
  srv = new Promise((resolve, reject) => {
    const port = 41000 + Math.floor(Math.random() * 9000);
    const child = spawn(bin, ['serve', '--hostname', '127.0.0.1', '--port', String(port)], { windowsHide: true, cwd: os.homedir(), env: engineEnv() });
    let out = '', done = false;
    const fail = (e) => { if (done) return; done = true; srv = null; killTree(child); reject(e); };
    const timer = setTimeout(() => fail(new Error('OpenCode server did not start')), 20_000);
    child.on('error', fail);
    child.on('exit', () => { srv = null; if (!done) fail(new Error('OpenCode server stopped: ' + out.trim().split('\n').pop())); });
    const onData = (d) => {
      if (done) return;
      out += d;
      const url = out.match(/listening on (http:\/\/127\.0\.0\.1:\d+)/), pw = out.match(/password (\S+)/);
      if (!url || !pw || done) return;
      done = true; clearTimeout(timer);
      const S = { base: url[1], auth: 'Basic ' + Buffer.from('opencode:' + pw[1]).toString('base64'), child, listeners: new Map() };
      listen(S);
      resolve(S);
    };
    child.stdout.on('data', onData); child.stderr.on('data', onData);
    process.once('exit', () => killTree(child));
  });
  return srv;
}

async function call(S, method, p, body) {
  const r = await fetch(S.base + p, { method, headers: { authorization: S.auth, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text();
  let j = null; try { j = t ? JSON.parse(t) : null; } catch {}
  if (!r.ok) { const e = new Error(`OpenCode server ${r.status}: ${j?.error?.message || j?.message || t.slice(0, 200)}`); e.status = r.status; throw e; }
  return j?.data ?? j;
}

/** One event stream for the whole server; events go to the run that owns the session. */
async function listen(S) {
  for (;;) {
    try {
      const r = await fetch(S.base + '/api/event', { headers: { authorization: S.auth } });
      const rd = r.body.getReader(), dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await rd.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
          const data = chunk.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
          if (!data) continue;
          let ev; try { ev = JSON.parse(data); } catch { continue; }
          const sid = ev.data?.sessionID;
          if (sid) S.listeners.get(sid)?.(ev);
        }
      }
    } catch {}
    if (srv === null || S.child.exitCode !== null) return;
    await new Promise((r) => setTimeout(r, 500));
  }
}

const READS = ['read', 'glob', 'grep', 'list', 'codesearch', 'todoread', 'todowrite', 'skill'];
const SECRET_FILES = ['*.env', '*.env.*', '*.pem', '*.key', '*.p12', '*.pfx', '*id_rsa*', '*id_ed25519*', '*.npmrc', '*.netrc', '*.git-credentials', '*credentials*', '*.conduit*', '*.ssh*'];
const ASKS = ['edit', 'write', 'patch', 'bash', 'shell', 'webfetch', 'websearch'];
/**
 * Permission rules for a Conduit mode. Later rules win over earlier ones. In Auto, Conduit itself answers the ordinary requests.
 * Anything not named here is refused: OpenCode also has a script tool that drives a browser and plug-ins, sub-agents and
 * worktree tools, and some of those never stop to ask.
 */
export function rulesFor(mode) {
  const rest = mode === 'plan' ? 'deny' : 'ask';
  return [{ action: '*', resource: '*', effect: 'deny' }, ...ASKS.map((action) => ({ action, resource: '*', effect: rest })),
    ...READS.map((action) => ({ action, resource: '*', effect: 'allow' })),
    ...SECRET_FILES.map((resource) => ({ action: 'read', resource, effect: rest })), { action: 'external_directory', resource: '*', effect: rest }];
}

const textOf = (content) => (Array.isArray(content) ? content.map((c) => c.text ?? '').join('') : String(content ?? ''));
const nameOf = (n) => TOOL_NAMES[n] || n;
function splitModel(model) { const i = model.indexOf('/'); return { providerID: model.slice(0, i), id: model.slice(i + 1) }; }

/** Turn a unified patch into old and new text for Conduit's diff view. */
function fromPatch(patch = '') {
  const o = [], n = [];
  for (const l of String(patch).split('\n')) {
    if (/^(Index:|===|---|\+\+\+|@@)/.test(l)) continue;
    if (l.startsWith('-')) o.push(l.slice(1)); else if (l.startsWith('+')) n.push(l.slice(1)); else if (l.startsWith(' ')) { o.push(l.slice(1)); n.push(l.slice(1)); }
  }
  return { old: o.join('\n'), new: n.join('\n') };
}

/** What a permission request looks like in Conduit's permission panel. */
function permissionView(d, input) {
  const res = (d.resources || []).join(', ');
  const file = d.metadata?.files?.[0];
  if (d.action === 'edit') {
    const created = file?.status === 'added';
    const diff = file?.patch ? fromPatch(file.patch) : { old: input?.oldString ?? '', new: input?.newString ?? input?.content ?? '' };
    return created
      ? { tool: 'write_file', kind: 'write', target: file?.file || res, args: { path: file?.file || res, content: diff.new } }
      : { tool: 'edit_file', kind: 'write', target: file?.file || res, args: { path: file?.file || res, old_string: diff.old, new_string: diff.new } };
  }
  if (d.action === 'bash' || d.action === 'shell') return { tool: 'shell', kind: 'run', target: input?.command || res };
  if (d.action === 'webfetch' || d.action === 'websearch') return { tool: 'web_fetch', kind: 'net', target: input?.url || input?.query || res };
  if (d.action === 'read') return { tool: 'read_file', kind: 'read', target: input?.filePath || input?.path || res, args: { path: input?.filePath || input?.path || res } };
  if (d.action === 'external_directory') return { tool: 'read_file', kind: 'read', target: res, outside: true };
  return { tool: d.action, kind: 'write', target: res || d.message || d.action };
}

/**
 * Run one message through OpenCode's server, asking Conduit before edits and commands.
 * ask(req) resolves to 'yes', 'always' or 'no'.
 */
async function runServer({ cwd, model, text, sessionId, mode, signal, emit, ask }) {
  const S = await startServer();
  const permissions = rulesFor(mode);
  let sid = sessionId && sessionId.startsWith('ses_') ? sessionId : null;
  if (sid) {
    try { await call(S, 'PATCH', `/api/session/${sid}`, { permissions }); await call(S, 'POST', `/api/session/${sid}/model`, splitModel(model)); }
    catch { sid = null; }
  }
  if (!sid) sid = (await call(S, 'POST', '/api/session', { model: splitModel(model), location: { directory: cwd }, permissions, agent: mode === 'plan' ? 'plan' : 'build' })).id;
  else await call(S, 'POST', `/api/session/${sid}/agent`, { agent: mode === 'plan' ? 'plan' : 'build' }).catch(() => {});

  const usage = { prompt: 0, completion: 0 };
  const inputs = new Map(), names = new Map();
  let out = '', shown = false, textOpen = false;
  return new Promise((resolve, reject) => {
    const finish = (fn) => { S.listeners.delete(sid); signal?.removeEventListener('abort', onAbort); fn(); };
    const onAbort = () => { call(S, 'POST', `/api/session/${sid}/interrupt`).catch(() => {}); };
    signal?.addEventListener('abort', onAbort, { once: true });
    S.listeners.set(sid, async (ev) => {
      const d = ev.data || {};
      switch (ev.type) {
        case 'session.text.delta':
          shown = true;
          if (!textOpen) { textOpen = true; if (out) { out += '\n\n'; emit('text', '\n\n'); } }
          out += d.delta; emit('text', d.delta); break;
        case 'session.text.ended': textOpen = false; break;
        case 'session.reasoning.delta': emit('think', d.delta); break;
        case 'session.tool.input.started': names.set(d.id, d.name); break;
        case 'session.tool.called': {
          shown = true; inputs.set(d.id, d.input || {});
          emit('tool', { id: d.id, name: nameOf(names.get(d.id)), target: targetOf(d.input), kind: 'engine' });
          break;
        }
        case 'session.tool.success': case 'session.tool.failed': {
          const name = names.get(d.id), input = inputs.get(d.id) || {};
          const done = { id: d.id, name: nameOf(name), target: targetOf(input), kind: 'engine', ok: ev.type === 'session.tool.success', result: textOf(d.content) || d.error?.message || '' };
          const file = d.metadata?.files?.[0];
          if (file?.patch) done.diff = { path: file.file, ...fromPatch(file.patch) };
          else if (name === 'edit') done.diff = { path: input.path || input.filePath, old: input.oldString ?? '', new: input.newString ?? '' };
          else if (name === 'write') done.diff = { path: input.path || input.filePath, old: '', new: input.content ?? '' };
          emit('tool_done', done);
          break;
        }
        case 'permission.asked': {
          const input = inputs.get(d.source?.id) || {};
          let answer = 'no';
          try { answer = await ask({ ...permissionView(d, input), engine: true }); } catch {}
          // OpenCode is always told 'once'. Conduit remembers "always" itself, for this chat only.
          call(S, 'POST', `/api/session/${sid}/permission/${d.id}/reply`, answer === 'yes' ? { decision: 'once' } : { decision: 'reject', message: 'The user said no. Do not try it another way; ask what they want instead.' }).catch(() => {});
          break;
        }
        case 'session.step.ended': case 'session.step.failed':
          if (d.tokens) { usage.prompt += d.tokens.input || 0; usage.completion += d.tokens.output || 0; usage.context = (d.tokens.input || 0) + (d.tokens.cache?.read || 0) + (d.tokens.output || 0); emit('usage', { context: usage.context }); }
          break;
        case 'session.execution.succeeded': finish(() => resolve({ sessionId: sid, text: out, usage })); break;
        case 'session.execution.interrupted': finish(() => resolve({ sessionId: sid, text: out, usage, aborted: true })); break;
        case 'session.execution.failed': {
          const msg = d.error?.message || d.error?.data?.message || JSON.stringify(d.error || {});
          const e = new Error(`OpenCode (${model}): ${msg}`);
          e.beforeOutput = !shown; e.status = /limit|429|quota/i.test(msg) ? 429 : 0;
          finish(() => reject(e));
          break;
        }
      }
    });
    call(S, 'POST', `/api/session/${sid}/prompt`, { text }).catch((e) => { e.beforeOutput = !shown; finish(() => reject(e)); });
  });
}

/**
 * Run one message through OpenCode. Emits the same events as the built-in agent.
 * Uses OpenCode's server so it can ask before edits; falls back to `opencode run` if the server will not start.
 */
export async function runOpenCode(opts) {
  if (opts.ask && !process.env.CONDUIT_OPENCODE_RUN) {
    let S = null;
    try { S = await startServer(); } catch {}
    if (S) return runServer(opts);
  }
  return runCli(opts);
}

/**
 * The older way: `opencode run`, which cannot stop to ask.
 * Resolves to { sessionId, text, usage }. Rejects with err.beforeOutput = true when nothing was shown yet,
 * so the route can hand the message to the next model.
 */
function runCli({ cwd, model, text, sessionId, mode, signal, emit }) {
  const bin = opencodeBin();
  if (!bin) { const e = new Error('OpenCode is not installed. Get it at https://opencode.ai'); e.beforeOutput = true; return Promise.reject(e); }
  const args = ['run', '--format', 'json', '-m', model];
  if (sessionId) args.push('-s', sessionId);
  // OpenCode's run mode cannot stop to ask, so here it only reads and plans, in every mode.
  args.push('--agent', 'plan');
  if (mode !== 'plan') emit('notice', 'OpenCode could not start the part that asks before edits, so it only reads and plans this time.');
  const permission = { edit: 'deny', bash: 'deny', webfetch: 'deny', external_directory: 'deny' };
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd, windowsHide: true, env: engineEnv({ PWD: cwd, INIT_CWD: cwd, OPENCODE_CONFIG_CONTENT: JSON.stringify({ permission }) }) });
    let sid = sessionId || null, out = '', buf = '', errText = '', shown = false, failed = null;
    const usage = { prompt: 0, completion: 0 };
    const kill = () => killTree(child);
    signal?.addEventListener('abort', kill, { once: true });
    child.stdin.end(text);
    child.stderr.on('data', (d) => { errText += d; });
    child.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        let ev; try { ev = JSON.parse(line); } catch { continue; }
        sid = ev.sessionID || sid;
        const p = ev.part || {};
        if (ev.type === 'text' && p.text) { shown = true; out += (out ? '\n\n' : '') + p.text; emit('text', (out.length > p.text.length ? '\n\n' : '') + p.text); }
        else if (ev.type === 'reasoning' && p.text) emit('think', p.text);
        else if (ev.type === 'tool_use') {
          shown = true;
          const st = p.state || {};
          const name = TOOL_NAMES[p.tool] || p.tool;
          const show = { id: p.id || p.partID, name, target: targetOf(st.input), kind: 'engine' };
          emit('tool', show);
          const done = { ...show, ok: st.status === 'completed', result: String(st.output ?? st.error ?? '') };
          if (p.tool === 'edit' && st.input) done.diff = { path: st.input.filePath || st.input.path, old: st.input.oldString ?? '', new: st.input.newString ?? '' };
          if (p.tool === 'write' && st.input) done.diff = { path: st.input.filePath || st.input.path, old: '', new: st.input.content ?? '' };
          emit('tool_done', done);
        } else if (ev.type === 'step_finish' && p.tokens) { usage.prompt += p.tokens.input || 0; usage.completion += p.tokens.output || 0; usage.context = (p.tokens.input || 0) + (p.tokens.cache?.read || 0) + (p.tokens.output || 0); emit('usage', { context: usage.context }); }
        else if (ev.type === 'error') failed = ev.error?.data?.message || ev.error?.message || JSON.stringify(ev.error || ev);
      }
    });
    child.on('error', (e) => { e.beforeOutput = !shown; reject(e); });
    child.on('close', (code) => {
      if (signal?.aborted) return resolve({ sessionId: sid, text: out, usage, aborted: true });
      if (failed || (code !== 0 && !shown)) {
        const e = new Error(`OpenCode (${model}): ${failed || errText.trim().split('\n').pop() || 'exit ' + code}`);
        e.beforeOutput = !shown; e.status = /limit|429/i.test(e.message) ? 429 : 0;
        return reject(e);
      }
      resolve({ sessionId: sid, text: out, usage });
    });
  });
}
