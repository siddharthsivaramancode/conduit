// A ChatGPT membership through Codex, OpenAI's own program. Conduit speaks its app-server protocol, the one made for
// other apps. Codex keeps the sign-in; Conduit never sees a token and drops the account's email.
import os from 'node:os';
import path from 'node:path';
import { rpc, failed } from './rpc.js';
import { EFFORTS } from './claude.js';
import { VERSION } from '../meta.js';

const line = (v, n) => String(v ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, n);
async function open(prog, env, cwd, more = {}) {
  const c = rpc({ prog: { cmd: prog.cmd, args: [...prog.args, 'app-server'] }, env, cwd, version: false, ...more });
  try { await c.call('initialize', { clientInfo: { name: 'conduit', title: 'Conduit', version: VERSION }, capabilities: { experimentalApi: false, requestAttestation: false } }); } catch (e) { c.stop(); throw e; }
  c.tell('initialized');
  return c;
}

/** Signed in? Which models, and how much of the plan is used. None of this uses the plan. */
export async function checkCodex({ prog, env }) {
  const c = await open(prog, env, os.homedir());
  try {
    const { account } = await c.call('account/read', { refreshToken: false });
    if (account?.type !== 'chatgpt') return { signedIn: false, note: account ? 'Codex is signed in with an API key, not a ChatGPT plan.' : '' };
    const { data = [] } = await c.call('model/list', { limit: 50, includeHidden: false });
    const limit = await c.call('account/rateLimits/read').then((r) => limitOf(r.rateLimits)).catch(() => null);
    return { signedIn: true, plan: /^[a-z_]{2,20}$/i.test(account.planType || '') ? account.planType : '', limit,
      models: data.map((m) => ({ id: String(m.model || m.id || ''), name: line(m.displayName, 40), note: line(m.description, 90), efforts: EFFORTS.filter((e) => m.supportedReasoningEfforts?.some?.((x) => x?.reasoningEffort === e)) })) };
  } finally { c.stop(); }
}
const limitOf = (r) => (Number.isFinite(r?.primary?.usedPercent) ? { used: Math.round(r.primary.usedPercent), minutes: Number(r.primary.windowDurationMins) || 0, resets: (Number(r.primary.resetsAt) || 0) * 1000 } : null);

/** Codex runs a command through a shell it names in full. Show, and judge, the command itself. Only known shells are unwrapped. */
export function bare(command) {
  const s = String(command ?? ''), m = s.match(/^(?:"?[a-z]:\\(?:Windows\\System32\\WindowsPowerShell\\v1\.0\\powershell|Program Files\\PowerShell\\7\\pwsh)\.exe"?(?:\s+-NoProfile)?\s+-Command|(?:\/usr)?\/bin\/(?:ba|z)?sh\s+-l?c)\s+([\s\S]+)$/i);
  if (!m) return s;
  const q = m[1].match(/^(['"])([\s\S]*)\1$/); return q && !q[2].includes(q[1]) ? q[2] : m[1];
}

function sides(patch = '', kind) {
  if (!/^@@/m.test(patch)) return kind === 'delete' ? { old: patch, new: '' } : { old: '', new: patch };
  const o = [], n = [];
  for (const l of patch.split('\n')) { if (/^(---|\+\+\+|@@|\\)/.test(l)) continue; if (l[0] === '-') o.push(l.slice(1)); else if (l[0] === '+') n.push(l.slice(1)); else { o.push(l.slice(1)); n.push(l.slice(1)); } }
  return { old: o.join('\n'), new: n.join('\n') };
}

/** Run one message. Codex works in its own read-only sandbox, so every edit and every command that changes something comes to ask(). */
export async function runCodex({ member, prog, env, cwd, model, effort, text, sessionId, mode, signal, emit = () => {}, ask, keep = true, onSession = () => {} }) {
  let out = '', shown = false, last = null, turn = null, over, tid = null;
  const usage = { prompt: 0, completion: 0 }, items = new Map(), done = new Promise((ok) => { over = ok; });
  const short = (f) => { const r = path.relative(cwd, path.resolve(cwd, String(f))); return r && !r.startsWith('..') && !path.isAbsolute(r) ? r.split(path.sep).join('/') : String(f); };
  const view = (it) => {
    if (it.type === 'commandExecution') return { name: 'shell', target: bare(it.command) };
    if (it.type === 'fileChange') return { name: 'edit_file', target: (it.changes || []).map((c) => short(c.path)).join(', '), files: changed(it).files };
    if (it.type === 'webSearch') return { name: 'web_search', target: line(it.query, 300) };
    if (it.type === 'mcpToolCall') return { name: line(it.tool, 60) || 'tool', target: line(it.server, 60) };
    return null;
  };
  const changed = (it) => {
    const all = (it?.changes || []).map((c) => ({ path: short(c.path), moved: c.kind?.move_path, kind: c.kind?.type || c.kind, ...sides(c.diff, c.kind?.type || c.kind) })), many = all.length > 1;
    const join = (k) => all.map((c) => (many ? `${c.path}\n` : '') + c[k]).join('\n\n');
    return { files: all.flatMap((c) => [c.path, ...(c.moved ? [short(c.moved)] : [])]), diff: all.length ? { path: all[0].path, old: join('old'), new: join('new') } : undefined };
  };
  async function onRequest(method, p) {
    if (method === 'item/permissions/requestApproval') return { permissions: {}, scope: 'turn' };
    if (method === 'mcpServer/elicitation/request') return { action: 'decline', content: null };
    let q;
    if (method === 'item/fileChange/requestApproval') {
      const { files, diff } = changed(items.get(p.itemId));
      q = { tool: 'edit_file', kind: 'write', target: files.join(', ') || String(p.reason || 'A file'), files, outside: !files.length || !!p.grantRoot, args: diff ? { path: diff.path, old_string: diff.old, new_string: diff.new } : {} };
    } else if (method === 'item/commandExecution/requestApproval') {
      const host = p.networkApprovalContext?.host, command = p.command ?? items.get(p.itemId)?.command;
      q = host ? { tool: 'web_fetch', kind: 'net', target: `https://${host}` } : { tool: 'shell', kind: 'run', target: command ? bare(command) : String(p.reason || 'A command'), outside: !command || (!!p.cwd && short(p.cwd) === String(p.cwd) && path.resolve(p.cwd) !== path.resolve(cwd)) };
    } else throw new Error('Not supported here');
    let yes = 'no'; try { if (ask) yes = await ask({ ...q, engine: true }); } catch {}
    return { decision: yes === 'yes' ? 'accept' : 'decline' };
  }
  function onNotify(method, p) {
    if (p.threadId && tid && p.threadId !== tid) return;
    if (method === 'item/agentMessage/delta' && p.delta) {
      if (last !== p.itemId) { last = p.itemId; if (out) { out += '\n\n'; emit('text', '\n\n'); } }
      shown = true; out += p.delta; emit('text', p.delta);
    } else if (/^item\/reasoning\/(summaryT|t)extDelta$/.test(method) && p.delta) emit('think', p.delta);
    else if (method === 'item/started' || method === 'item/completed') {
      const it = p.item || {}, first = !items.has(it.id); items.set(it.id, it);
      const v = view(it); if (!v) return;
      shown = true; const show = { id: it.id, ...v, kind: 'engine' };
      if (first) emit('tool', show);
      if (method === 'item/completed') { const ok = it.status ? it.status === 'completed' && !it.exitCode : true; emit('tool_done', { ...show, ok, result: String(it.aggregatedOutput ?? it.error?.message ?? ''), ...(ok && it.type === 'fileChange' ? { diff: changed(it).diff } : {}) }); }
    } else if (method === 'thread/tokenUsage/updated') {
      const t = p.tokenUsage?.last; if (!t) return;
      usage.prompt += t.inputTokens || 0; usage.completion += t.outputTokens || 0; usage.context = t.totalTokens || (t.inputTokens || 0) + (t.outputTokens || 0); emit('usage', { context: usage.context });
    } else if (method === 'turn/completed') over(p.turn || {});
  }
  let c; const cancel = () => { if (c && turn) c.tell && c.call('turn/interrupt', { threadId: tid, turnId: turn }, 1500).catch(() => {}); setTimeout(() => over({ status: 'interrupted' }), turn ? 2000 : 0); };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    c = await open(prog, env, cwd, { onRequest, onNotify });
    c.closed.then((e) => over({ status: 'failed', error: { message: e.message } }));
    // "read-only" also keeps Codex from marking a downloaded project as trusted, which would switch on that project's own settings.
    const how = { cwd, sandbox: 'read-only', approvalPolicy: mode === 'plan' ? 'never' : 'on-request', approvalsReviewer: 'user', ...(model && model !== member.id ? { model } : {}) };
    let t;
    if (sessionId) { try { t = await c.call('thread/resume', { threadId: sessionId, excludeTurns: true, ...how }); } catch (e) { throw Object.assign(failed(member, e.message, false), { noSession: true }); } }
    else t = await c.call('thread/start', { ...how, ...(keep ? {} : { ephemeral: true }) });
    tid = t.thread?.id; if (!tid) throw new Error('it did not open a chat'); onSession(tid);
    if (signal?.aborted) return { sessionId: tid, text: out, usage, aborted: true };
    turn = (await c.call('turn/start', { threadId: tid, input: [{ type: 'text', text, text_elements: [] }], ...(EFFORTS.includes(effort) ? { effort } : {}) })).turn?.id;
    if (signal?.aborted) cancel();
    const end = await done;
    if (signal?.aborted || end.status === 'interrupted') return { sessionId: tid, text: out, usage, aborted: true };
    if (end.status === 'failed') { const info = JSON.stringify(end.error?.codexErrorInfo || ''); throw failed(member, end.error?.message, shown, /unauthorized/i.test(info) ? 401 : /LimitExceeded|Overloaded/i.test(info) ? 429 : undefined); }
    return { sessionId: tid, text: out, usage };
  } catch (e) {
    if (signal?.aborted) return { sessionId: tid || sessionId, text: out, usage, aborted: true };
    throw e.beforeOutput === undefined ? failed(member, e.message, shown) : e;
  } finally { signal?.removeEventListener('abort', cancel); c?.stop(); }
}
