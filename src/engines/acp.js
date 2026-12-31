// Memberships whose own program speaks the Agent Client Protocol (https://agentclientprotocol.com), made so that one app
// can work with many agents. The program keeps the sign-in and does the work; Conduit shows it and answers its questions.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { rpc, failed } from './rpc.js';
import { VERSION } from '../meta.js';

const line = (v, n) => String(v ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, n);
const SIGN_IN = -32000;

async function open(member, prog, env, cwd, more = {}) {
  const c = rpc({ prog: { cmd: prog.cmd, args: [...prog.args, ...member.args] }, env, cwd, ...more });
  try { return { c, can: (await c.call('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: 'conduit', title: 'Conduit', version: VERSION } })).agentCapabilities || {} }; } catch (e) { c.stop(); throw e; }
}
const choices = (o) => (o?.options || []).flatMap((x) => (Array.isArray(x.options) ? x.options : [x]));
const option = (s, category) => (s.configOptions || []).find((o) => o.category === category);
/** The models a new session offers. */
export const modelsOf = (s) => (choices(option(s, 'model')).length ? choices(option(s, 'model')).map((x) => ({ id: String(x.value), name: line(x.name, 40), note: line(x.description, 90) }))
  : (s.models?.availableModels || []).map((x) => ({ id: String(x.modelId), name: line(x.name, 40), note: line(x.description, 90) })));

/** Signed in? Which models? Opens an empty session in an empty folder, and sends no message. */
export async function checkAcp({ member, prog, env }) {
  const cwd = path.join(os.tmpdir(), 'conduit-test'); fs.mkdirSync(cwd, { recursive: true });
  const { c } = await open(member, prog, env, cwd);
  try { return { signedIn: true, plan: '', limit: null, models: modelsOf(await c.call('session/new', { cwd, mcpServers: [] }, 45_000)) }; } catch (e) { if (e.code === SIGN_IN || failed(member, e.message).status === 401) return { signedIn: false }; throw e; } finally { c.stop(); }
}

const KIND = { read: ['read_file', 'read'], search: ['grep', 'read'], think: ['think', 'read'], edit: ['edit_file', 'write'], delete: ['delete', 'write'], move: ['move', 'write'], execute: ['shell', 'run'], fetch: ['web_fetch', 'net'] };
/** Everything known about a tool call, as Conduit shows it. */
function viewOf(t, short) {
  const raw = t.rawInput && typeof t.rawInput === 'object' ? t.rawInput : {}; let [tool, kind] = KIND[t.kind] || [line(t.title, 60) || 'tool', 'write'];
  const diffs = (Array.isArray(t.content) ? t.content : []).filter((x) => x?.type === 'diff' && x.path), many = diffs.length > 1;
  const files = [...new Set([...diffs.map((d) => d.path), ...(t.locations || []).map((l) => l?.path), ...['path', 'file_path', 'filePath', 'source', 'destination'].map((k) => raw[k])].filter((x) => typeof x === 'string' && x).map(short))];
  const join = (k) => diffs.map((d) => (many ? `${short(d.path)}\n` : '') + (d[k] ?? '')).join('\n\n');
  const command = Array.isArray(raw.command) ? raw.command.join(' ') : raw.command || raw.cmd;
  if (command) { tool = 'shell'; kind = 'run'; } // whatever it calls itself, a command is judged as a command
  const target = kind === 'run' ? String(command || t.title || '') : kind === 'net' ? String(raw.url || raw.query || t.title || '') : files.join(', ') || String(raw.pattern || raw.query || t.title || '');
  return { tool, kind, target, files, command, known: !!KIND[t.kind], diff: diffs.length ? { path: short(diffs[0].path), old: join('oldText'), new: join('newText') } : undefined };
}

const RISKY = /auto|yolo|bypass|accept|allow|never|full/i;
/** The session modes on offer, whichever of the two ways the program lists them. */
function modesOf(s) {
  const o = option(s, 'mode');
  if (o) return { now: String(o.currentValue), all: choices(o).map((x) => String(x.value)), config: o.id };
  return { now: String(s.modes?.currentModeId || ''), all: (s.modes?.availableModes || []).map((m) => String(m.id)) };
}
/** Put the session in a mode that asks, or in its plan mode. The person's own default could be one that never asks. */
async function setMode(c, sessionId, s, mode, member) {
  const m = modesOf(s), name = (x) => x.split(/[#/]/).pop().toLowerCase();
  const want = mode === 'plan' ? m.all.find((x) => name(x) === 'plan') : ['default', 'ask', 'agent', 'build', 'code'].map((n) => m.all.find((x) => name(x) === n)).find(Boolean);
  if (!want) {
    if (mode === 'plan') throw Object.assign(failed(member, 'it has no plan mode that Conduit can switch on. Use Ask or Auto, or another model.', false, 0));
    if (RISKY.test(name(m.now))) throw failed(member, `it is set to "${line(name(m.now), 30)}", which does not ask first, and Conduit could not change that.`, false, 0);
  } else if (want !== m.now) await (m.config ? c.call('session/set_config_option', { sessionId, configId: m.config, value: want }) : c.call('session/set_mode', { sessionId, modeId: want }));
  for (const o of s.configOptions || []) if (o.type === 'boolean' && /allow.?all|auto.?approve|yolo/i.test(o.id) && o.currentValue === true) await c.call('session/set_config_option', { sessionId, configId: o.id, type: 'boolean', value: false });
}

export async function runAcp({ member, prog, env, cwd, model, text, sessionId, mode, signal, emit = () => {}, ask, onSession = () => {}, onModels = () => {} }) {
  let out = '', shown = false, live = false, block = '', sid = null, c = null, halt;
  const usage = { prompt: 0, completion: 0 }, calls = new Map(), told = new Set(), stopped = new Promise((ok) => { halt = ok; });
  const short = (f) => { const r = path.relative(cwd, path.resolve(cwd, String(f))); return r && !r.startsWith('..') && !path.isAbsolute(r) ? r.split(path.sep).join('/') : String(f); };
  const merge = (t) => { const id = String(t.toolCallId), now = { ...calls.get(id), ...Object.fromEntries(Object.entries(t).filter(([, v]) => v !== null && v !== undefined)) }; calls.set(id, now); return now; };

  async function onRequest(method, p) {
    if (method !== 'session/request_permission') throw new Error('Not supported here');
    const v = viewOf(merge(p.toolCall || {}), short), pick = (kind) => (p.options || []).find((o) => o.kind === kind)?.optionId;
    // Without a file or a command to judge, it always comes to the user.
    const outside = !v.known || (v.kind === 'run' ? !v.command : v.kind === 'net' ? false : !v.files.length);
    let yes = 'no';
    if (!signal?.aborted) try { if (ask) yes = await ask({ tool: v.tool, kind: v.kind, target: v.target, files: v.files, outside, args: v.diff ? { path: v.diff.path, old_string: v.diff.old, new_string: v.diff.new } : {}, engine: true }); } catch {}
    const id = signal?.aborted ? undefined : pick(yes === 'yes' ? 'allow_once' : 'reject_once');
    return { outcome: id === undefined ? { outcome: 'cancelled' } : { outcome: 'selected', optionId: id } };
  }
  function onNotify(method, p) {
    if (method !== 'session/update' || !live || p.sessionId !== sid) return; // a reopened session first repeats its history
    const u = p.update || {}, said = u.content?.type === 'text' ? u.content.text : '';
    if (u.sessionUpdate === 'agent_message_chunk' && said) { if (block !== 'text' && out) { out += '\n\n'; emit('text', '\n\n'); } block = 'text'; shown = true; out += said; emit('text', said); }
    else if (u.sessionUpdate === 'agent_thought_chunk' && said) emit('think', said);
    else if (u.sessionUpdate === 'tool_call' || u.sessionUpdate === 'tool_call_update') {
      const t = merge(u), id = String(t.toolCallId), v = viewOf(t, short), show = { id, name: v.tool, target: v.target, files: v.kind === 'run' ? [] : v.files, kind: 'engine' };
      block = 'tool'; shown = true;
      if (!told.has(id)) { told.add(id); emit('tool', show); }
      if ((t.status === 'completed' || t.status === 'failed') && !t.ended) {
        t.ended = true;
        const said = (Array.isArray(t.content) ? t.content : []).map((x) => x?.content?.text ?? '').join('');
        emit('tool_done', { ...show, ok: t.status === 'completed', result: said, ...(t.status === 'completed' && v.diff ? { diff: v.diff } : {}) });
      }
    } else if (u.sessionUpdate === 'usage_update' && Number.isFinite(u.used)) { usage.context = u.used; emit('usage', { context: u.used }); }
  }
  const cancel = () => { if (c && sid) c.tell('session/cancel', { sessionId: sid }); setTimeout(() => halt({ stopReason: 'cancelled' }), live ? 2000 : 0); };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    const o = await open(member, prog, env, cwd, { onRequest, onNotify }); c = o.c;
    let s;
    if (sessionId) {
      const how = o.can.sessionCapabilities?.resume ? 'session/resume' : o.can.loadSession ? 'session/load' : '';
      if (!how) throw Object.assign(failed(member, 'it can not reopen a chat', false, 0), { noSession: true });
      sid = sessionId; try { s = await c.call(how, { sessionId, cwd, mcpServers: [] }, 60_000); } catch (e) { throw Object.assign(failed(member, e.message, false), { noSession: e.code !== SIGN_IN }); }
    } else { s = await c.call('session/new', { cwd, mcpServers: [] }, 45_000); sid = s.sessionId; if (!sid) throw new Error('it did not open a chat'); }
    onSession(sid); const offered = modelsOf(s); if (offered.length) onModels(offered);
    if (model && model !== member.id) {
      if (offered.length && !offered.some((m) => m.id === model)) throw failed(member, `your plan does not offer ${line(model, 60)} any more. Pick another model.`, false, 0);
      const opt = option(s, 'model'); await (opt ? c.call('session/set_config_option', { sessionId: sid, configId: opt.id, value: model }) : c.call('session/set_model', { sessionId: sid, modelId: model }));
    }
    await setMode(c, sid, s, mode, member);
    if (signal?.aborted) return { sessionId: sid, text: out, usage, aborted: true };
    live = true;
    const end = await Promise.race([c.call('session/prompt', { sessionId: sid, prompt: [{ type: 'text', text }] }, 0), stopped]);
    await new Promise((ok) => setTimeout(ok, 200)); // the last words can arrive just after the end
    if (signal?.aborted || end.stopReason === 'cancelled') return { sessionId: sid, text: out, usage, aborted: true };
    if (!out && end.stopReason === 'refusal') throw failed(member, 'it would not answer that', shown, 0);
    return { sessionId: sid, text: out, usage };
  } catch (e) {
    if (signal?.aborted) return { sessionId: sid || sessionId, text: out, usage, aborted: true };
    throw e.beforeOutput === undefined ? failed(member, e.message, shown, e.code === SIGN_IN ? 401 : undefined) : e;
  } finally { live = false; signal?.removeEventListener('abort', cancel); c?.stop(); }
}
