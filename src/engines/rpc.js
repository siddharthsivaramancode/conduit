// Talking to another program over its input and output, one JSON message per line. Used for the memberships.
import { spawn } from 'node:child_process';
import { killTree } from '../tools.js';

/**
 * Start a program and speak JSON-RPC with it. `version` adds the "jsonrpc" field, which some programs want and one does not.
 * onRequest(method, params) answers what the program asks; throwing refuses it. onNotify(method, params) hears the rest.
 */
export function rpc({ prog, cwd, env, version = true, onRequest = () => { throw new Error('Not supported here'); }, onNotify = () => {} }) {
  const child = spawn(prog.cmd, prog.args, { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const waiting = new Map(), head = version ? { jsonrpc: '2.0' } : {};
  let id = 0, buf = '', err = '', over = null, ended;
  const closed = new Promise((ok) => { ended = ok; });
  const end = (why) => { if (over) return; over = why; for (const w of waiting.values()) { clearTimeout(w.timer); w.reject(why); } waiting.clear(); ended(why); };
  const write = (o) => { if (!over && child.stdin.writable) child.stdin.write(JSON.stringify({ ...head, ...o }) + '\n'); };
  async function asked(j) {
    try { write({ id: j.id, result: (await onRequest(j.method, j.params || {})) ?? {} }); } catch (e) { write({ id: j.id, error: { code: -32601, message: e.message } }); }
  }
  function onLine(j) {
    if (!j || typeof j !== 'object') return;
    if (j.method) { if (j.id === undefined || j.id === null) onNotify(j.method, j.params || {}); else asked(j); return; }
    const w = waiting.get(j.id); if (!w) return;
    waiting.delete(j.id); clearTimeout(w.timer);
    if (j.error) w.reject(Object.assign(new Error(String(j.error.message || 'It refused').slice(0, 400)), { code: j.error.code, data: j.error.data })); else w.resolve(j.result || {});
  }
  child.stdin.on('error', () => {});
  child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
  child.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
  child.stdout.on('data', (d) => {
    buf += d; let i;
    while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); let j; try { j = JSON.parse(line); } catch { continue; } onLine(j); }
    if (buf.length > 20_000_000) buf = '';
  });
  child.on('error', (e) => end(e));
  child.on('close', (code) => end(new Error(err.trim().split('\n').pop() || `it stopped (exit ${code})`)));
  return {
    closed,
    /** Ask for something. A timeout of 0 waits for as long as it takes. */
    call: (method, params = {}, timeout = 30_000) => new Promise((resolve, reject) => {
      if (over) return reject(over);
      const n = id++, timer = timeout ? setTimeout(() => { waiting.delete(n); reject(new Error('it did not answer in time')); }, timeout) : null;
      waiting.set(n, { resolve, reject, timer }); write({ id: n, method, params });
    }),
    tell: (method, params) => write(params === undefined ? { method } : { method, params }),
    /** Let it close by itself, so it can save the chat. If it does not, stop it. */
    stop: () => { try { child.stdin.end(); } catch {} const t = setTimeout(() => killTree(child), 1500); child.once('close', () => clearTimeout(t)); },
  };
}

/** The error a route understands: 401 signed out, 429 at its limit. */
export function failed(m, text, shown, status) {
  const s = String(text || '').trim().slice(0, 300), out = status ?? (/not (logged|signed) in|log ?in|sign ?in|unauthori[sz]ed|authenticat|\b401\b/i.test(s) ? 401 : /limit|quota|\b429\b|overloaded|too many requests|out of (premium|credits)/i.test(s) ? 429 : 0);
  return Object.assign(new Error(out === 401 ? `${m.program} is not signed in. Open a terminal, run "${m.login}" and sign in there${m.then ? `, then type ${m.then}` : ''}.` : `${m.name}: ${s || 'it stopped without an answer'}`), { status: out, beforeOutput: !shown });
}
