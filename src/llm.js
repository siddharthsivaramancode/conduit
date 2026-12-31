import { byId, baseURL, keyFor, ready, warmLists } from './providers.js';
import { BUDGETS, healthWord, isBad, isBillingNotice, remember, stateOf, twinOf } from './health.js';
export { isBillingNotice };

export class ProviderError extends Error {
  constructor(provider, status, body) {
    const detail = String(body || 'request failed').slice(0, 300);
    super(status && status !== 408 ? `${provider} answered ${status}: ${detail}` : `${provider} ${detail}`);
    this.status = status;
    this.provider = provider;
  }
  /** Worth trying the next provider on the route? */
  get passOn() {
    return this.overflow || !this.status || this.status === 401 || this.status === 402 || this.status === 403
      || (this.status === 400 && /tool|function call/i.test(this.message)) || this.status === 404 || this.status === 408 || this.status === 413 || this.status === 429 || this.status >= 500;
  }
}

/** Did the conversation not fit into the model? */
const TOO_LONG = /context.{0,24}(?:length|window|limit|size)|maximum.{0,24}(?:context|input|prompt) (?:length|tokens)|(?:prompt|input|request|messages?).{0,40}too (?:long|large|many tokens)|exceeds? .{0,60}(?:context|input token)|reduce the length/i;
/** A limit that lasts the whole day is not worth waiting for. */
const DAILY = /per.?day|daily|\bRPD\b|\bTPD\b|quota.{0,40}(?:month|week)/i;
/** Seconds a provider asks to be left alone, from its header or its message. 0 when it does not say. */
function askedWait(res, body) {
  const h = res.headers.get('retry-after'), n = Number(h);
  if (h && Number.isFinite(n)) return Math.max(0, n);
  if (h && Date.parse(h)) return Math.max(0, (Date.parse(h) - Date.now()) / 1000);
  const m = body.match(/(?:try again|retry) in (?:(\d+)m)?\s*([\d.]+)\s*(ms|s)/i) || body.match(/"retryDelay":\s*"()([\d.]+)(s)"/);
  return m ? (Number(m[1]) || 0) * 60 + Number(m[2]) / (m[3].toLowerCase() === 'ms' ? 1000 : 1) : 0;
}

/** Human-readable reason for a route switch. */
export function switchReason(e) {
  if (!e) return 'error';
  if (e.overflow) return 'the conversation is too long for it';
  if (e.empty) return 'it gave an empty answer';
  if (e.partial) return 'it stopped halfway';
  if (e.status === 429) return 'rate limit';
  if (e.status === 402) return /requires usage credits/i.test(e.message) ? 'it needs paid usage credits on your Claude plan' : 'credit limit';
  if (e.status === 408) return 'timeout';
  if (e.status === 401 && /is not signed in/.test(e.message)) return 'not signed in';
  if (e.status) return `error ${e.status}`;
  return 'unreachable';
}

const envMs = (name, fallback) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

/** Timeouts for one provider request. All are in milliseconds; 0 or less turns a timer off. */
export const TIMEOUTS = {
  headers: () => envMs('CONDUIT_HEADERS_TIMEOUT_MS', 15_000),
  firstToken: () => envMs('CONDUIT_FIRST_TOKEN_TIMEOUT_MS', 30_000),
  idle: () => envMs('CONDUIT_IDLE_TIMEOUT_MS', 30_000),
  /** The longest wait for a limit to pass when no other model is left. */
  limit: () => envMs('CONDUIT_LIMIT_WAIT_MS', 90_000),
};

/** Read an OpenAI-style server-sent-event stream and yield each JSON chunk. */
async function* sse(res, ended) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) { if (!buf.endsWith('\n')) buf += '\n'; } else buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') return;
      try { yield JSON.parse(data); } catch { /* keep-alive or partial noise */ }
    }
    if (done) { ended.early = true; break; }
    if (buf.length > 8_000_000) throw new Error('sent a line that is too long');
  }
}

/**
 * One streamed completion from one provider.
 * Calls on.text(delta), on.think(delta) as tokens arrive; resolves to { text, toolCalls, usage }.
 */
export async function complete(req) {
  const own = Number(process.env.CONDUIT_MAX_TOKENS), id = `${req.provider}/${req.model}`;
  if (own > 0) return once({ ...req, maxTokens: own });
  // Pollinations sets aside the price of the longest possible answer. With a small balance, a shorter limit gets through.
  const known = budget.get(id), sizes = [0, ...BUDGETS], from = known && Date.now() - known.at < 30 * 60_000 ? sizes.indexOf(known.size) : 0;
  for (let i = from; ; i++) {
    try { const out = await once({ ...req, maxTokens: sizes[i] }); if (sizes[i]) budget.set(id, { size: sizes[i], at: Date.now() }); return out; } catch (e) {
      if (e.status !== 402 || !e.notice || i === sizes.length - 1) { budget.delete(id); throw e; }
    }
  }
}
const budget = new Map();

/** Google signs each tool call and refuses the next step without that signature. Others may refuse the extra field. */
const UNSIGNED = { google: { thought_signature: 'skip_thought_signature_validator' } }; // Google's own value for calls made by another model
function forProvider(provider, messages) {
  return messages.map((m) => (m.tool_calls ? { ...m, tool_calls: m.tool_calls.map(({ extra_content: x, ...c }, i) => (provider === 'gemini' && (x || !i) ? { ...c, extra_content: x || UNSIGNED } : c)) } : m));
}

async function once({ provider, model, messages, tools, cfg, signal, on = {}, timeouts = {}, maxTokens = 0 }) {
  const p = byId(provider);
  if (!p) throw new ProviderError(provider, 0, 'unknown provider');
  const key = keyFor(p, cfg);
  const body = { model, messages: forProvider(provider, messages), stream: true, stream_options: { include_usage: true } };
  if (tools?.length) body.tools = tools;
  if (maxTokens > 0) body.max_tokens = Math.floor(maxTokens);

  // One controller aborts the fetch/stream on user cancel or on any timeout.
  const ms = { headers: TIMEOUTS.headers(), firstToken: TIMEOUTS.firstToken(), idle: TIMEOUTS.idle(), ...timeouts };
  const secs = (n) => (n >= 1000 ? `${Math.round(n / 1000)}s` : `${n}ms`);
  const ctl = new AbortController();
  let timedOut = '';
  let timer = null;
  const onParentAbort = () => ctl.abort();
  if (signal) {
    if (signal.aborted) onParentAbort();
    else signal.addEventListener('abort', onParentAbort, { once: true });
  }
  const arm = (delay, message) => {
    if (timer) { clearTimeout(timer); timer = null; }
    if (delay > 0) {
      timer = setTimeout(() => { timedOut = message; ctl.abort(); }, delay);
      timer.unref?.();
    }
  };
  const stop = () => {
    if (timer) { clearTimeout(timer); timer = null; }
    signal?.removeEventListener('abort', onParentAbort);
  };

  let res;
  arm(ms.headers, `timed out after ${secs(ms.headers)} waiting for a response`);
  try {
    res = await fetch(baseURL(p, cfg) + '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}), ...(p.headers || {}) },
      body: JSON.stringify(body),
      signal: ctl.signal,
      redirect: 'error', // your code and key go to the address you chose and nowhere else
    });
  } catch (e) {
    stop();
    if (signal?.aborted) throw e;
    if (timedOut) throw new ProviderError(provider, 408, timedOut);
    throw new ProviderError(provider, 0, e.cause?.code || e.message);
  }
  if (!res.ok) {
    let errBody = '';
    try { for await (const d of res.body) { errBody += Buffer.from(d).toString('utf8'); if (errBody.length > 4000) break; } errBody = errBody.slice(0, 4000); if (key) errBody = errBody.split(key).join('[key hidden]'); } catch {}
    stop();
    if (timedOut) throw new ProviderError(provider, 408, timedOut);
    // "limit: 0" is how Google says a model is not on the free tier at all.
    const e = new ProviderError(provider, res.status === 429 && /limit:\s*0\b/.test(errBody) ? 402 : res.status, errBody);
    e.overflow = res.status === 413 || ((res.status === 400 || res.status === 422) && TOO_LONG.test(errBody));
    e.maxTokens = Number(errBody.match(/(?:maximum|max|limit)\D{0,40}?(\d{4,7})/i)?.[1]) || 0;
    e.daily = DAILY.test(errBody); e.wait = askedWait(res, errBody);
    throw e;
  }

  let text = '';
  let usage = null;
  let size = 0, finish = ''; const ended = { early: false };
  const calls = [];
  // Some providers (Pollinations) send a low-balance notice as normal HTTP 200 text. Treat it as a 402 error so the route falls through.
  let billing = false;
  // Hold back lines that might be a tool call written as text, so raw JSON never flashes on screen.
  let shown = 0;
  let holdFrom = -1;
  const gate = () => {
    if (text.length < 2000 && isBillingNotice(text)) { billing = true; return; }
    if (mightBeBillingNotice(text)) return;
    if (!tools?.length) { on.text?.(text.slice(shown)); shown = text.length; return; }
    if (holdFrom < 0) {
      let i = shown;
      while (i <= text.length) {
        const end = text.indexOf('\n', i);
        const line = text.slice(i, end < 0 ? undefined : end).trimStart();
        const marker = /^(\{|\[\{|```|<tool_call>)/.test(line);
        const maybe = end < 0 && ('```'.startsWith(line) || '<tool_call>'.startsWith(line) || line === '[');
        if (marker || maybe) { if (marker) holdFrom = i; break; }
        if (end < 0) { i = text.length; break; }
        i = end + 1;
      }
      const upTo = holdFrom >= 0 ? holdFrom : i;
      if (upTo > shown) { on.text?.(text.slice(shown, upTo)); shown = upTo; }
    }
  };
  arm(ms.firstToken, `timed out after ${secs(ms.firstToken)} waiting for the first token`);
  try {
    for await (const chunk of sse(res, ended)) {
      arm(ms.idle, `timed out after ${secs(ms.idle)} with no new output`);
      if (chunk.error) throw new ProviderError(provider, chunk.error.code || 500, chunk.error.message || JSON.stringify(chunk.error));
      if (chunk.usage) usage = chunk.usage;
      if ((size += JSON.stringify(chunk).length) > 40_000_000) throw new ProviderError(provider, 0, 'the reply never ended');
      if (chunk.choices?.[0]?.finish_reason) finish = chunk.choices[0].finish_reason;
      const d = chunk.choices?.[0]?.delta;
      if (!d) continue;
      const think = d.reasoning_content ?? d.reasoning;
      if (think) on.think?.(think);
      if (d.content) { text += d.content; gate(); }
      for (const tc of d.tool_calls || []) {
          const i = tc.index ?? calls.length;
        if (!Number.isInteger(i) || i < 0 || i > 127) continue;
        const slot = calls[i] ||= { id: '', name: '', args: '' };
        if (tc.id) slot.id = tc.id;
        if (tc.extra_content?.google?.thought_signature) slot.extra = tc.extra_content;
        if (tc.function?.name) slot.name += tc.function.name;
        if (tc.function?.arguments) slot.args += tc.function.arguments;
      }
    }
  } catch (e) {
    if (signal?.aborted) throw e;
    if (timedOut) throw new ProviderError(provider, 408, timedOut);
    if (e instanceof ProviderError) throw e;
    throw new ProviderError(provider, 0, e?.message || String(e));
  } finally {
    stop();
  }
  if (billing) throw Object.assign(new ProviderError(provider, 402, text.trim().split('\n')[0].slice(0, 200)), { notice: true });
  let toolCalls = calls.filter(Boolean).map((c, n) => ({ id: c.id || `call_${Date.now()}_${n}`, name: c.name, args: c.args || '{}', ...(c.extra ? { extra: c.extra } : {}) }));
  if (!toolCalls.length && tools?.length && holdFrom >= 0) {
    const found = textToolCalls(text.slice(holdFrom), tools.map((t) => t.function.name));
    if (found.length) { toolCalls = found; text = text.slice(0, holdFrom).trimEnd(); shown = text.length; }
  }
  const broken = toolCalls.some((c) => { try { JSON.parse(c.args); return false; } catch { return true; } });
  if (broken && ended.early && !finish) throw new ProviderError(provider, 0, 'the connection dropped halfway through a reply');
  if (!toolCalls.length && !text.trim()) throw Object.assign(new ProviderError(provider, 0, 'gave an empty answer'), { empty: true });
  if (maxTokens && finish === 'length' && text && !toolCalls.length) text += '\n\n(Cut short to fit your free balance there. Say "go on" for the rest.)';
  if (shown < text.length) on.text?.(text.slice(shown));
  return { text, toolCalls, usage, cut: !maxTokens && (finish === 'length' || (ended.early && !finish && toolCalls.length === 0 && !/[.!?)`\]}"'|:]\s*$/.test(text))) };
}

const NOTICE_STARTS = ['This request needs about $', "If this isn't your Pollinations account"];

/** True while the reply could still turn out to be a billing notice, so nothing is shown yet. */
function mightBeBillingNotice(text) {
  const s = text.slice(0, 300).trimStart().replace(/\s+/g, ' ');
  if (!s) return true;
  const first = s.split('\n')[0];
  return NOTICE_STARTS.some((p) => p.startsWith(first) || first.startsWith(p));
}

/**
 * Small local models often write a tool call as JSON in plain text instead of using the API field.
 * Accept that only when the whole reply is the call, so example JSON in an answer is never run.
 */
export function textToolCalls(text, names) {
  const t = text.trim();
  const bodies = [];
  const tagged = [...t.matchAll(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/g)].map((m) => m[1]);
  if (tagged.length && t.replace(/<tool_call>[\s\S]*?<\/tool_call>/g, '').trim() === '') bodies.push(...tagged);
  else {
    const fenced = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
    if (fenced) bodies.push(fenced[1]);
    else {
      // One or more JSON objects, one per line or back to back.
      const parts = t.split(/\n(?=\s*\{)/).map((s) => s.trim()).filter(Boolean);
      bodies.push(...parts);
    }
  }
  const out = [];
  for (const b of bodies) {
    let j;
    try { j = JSON.parse(b); } catch { return []; }
    for (const c of Array.isArray(j) ? j : [j]) {
      const name = c?.name || c?.function?.name;
      const args = c?.arguments ?? c?.parameters ?? c?.function?.arguments ?? {};
      if (!names.includes(name)) return [];
      out.push({ id: `call_${Date.now()}_${out.length}`, name, args: typeof args === 'string' ? args : JSON.stringify(args) });
    }
  }
  return out;
}

/**
 * Walk the route: try each { provider, model } in order and hand over to the next one
 * when a provider is rate limited, out of credit, down or missing a key.
 * A reply that breaks off halfway is dropped and the step runs again on the next one. No tool has run by then, so nothing happens twice.
 * When every model is at a short limit, it waits for the first one to come back.
 */
const fits = new Map(); // "provider/model" -> characters of conversation it accepts, learned when it said "too long"
/** Wait, unless the user stops it first. */
const pause = (ms, signal) => new Promise((ok, no) => {
  if (signal?.aborted) return no(signal.reason);
  const stop = () => { clearTimeout(t); no(signal.reason); }, t = setTimeout(() => { signal?.removeEventListener('abort', stop); ok(); }, ms);
  signal?.addEventListener('abort', stop, { once: true });
});
const resting = new Map(); // "provider/model" -> time it can be tried first again

export async function routed(req) {
  const waits = req.wait === false ? 0 : 3;
  for (let n = 0; ; n++) {
    const tried = [];
    try { return await pass(req, tried); } catch (e) {
      if (req.signal?.aborted || n >= waits || !tried.length) throw e;
      const soon = tried.filter((t) => t.e.status === 429 && !t.e.daily).map((t) => ({ r: t.r, ms: (t.e.wait || 15 * 2 ** n) * 1000 + 300 })).sort((a, b) => a.ms - b.ms)[0];
      if (!soon || soon.ms > TIMEOUTS.limit()) throw e;
      req.onWait?.({ via: soon.r, seconds: Math.ceil(soon.ms / 1000) });
      await pause(soon.ms, req.signal);
      resting.delete(soon.r.provider + '/' + soon.r.model);
    }
  }
}

/** messages may be a list, or a function that gives a list no longer than so many characters. */
async function pass({ route, cfg, onSwitch, on = {}, told, messages, ...rest }, tried) {
  const now = Date.now();
  const all = route.filter((r) => { const p = byId(r.provider); return p && ready(p, cfg); });
  // Models that just failed, or that a check found dead, go to the back of the line, so no step waits for them first.
  const back = (r) => resting.get(r.provider + '/' + r.model) > now || isBad(r);
  const same = (a, b) => a.provider === b.provider && a.model === b.model;
  const usable = [];
  if (all.some(back)) await warmLists(cfg);
  // A dead model gives its place to the same model at another provider, when there is one.
  for (const r of all) { const use = back(r) ? twinOf(r, cfg, back) : r; if (use && !usable.some((x) => same(x, use))) usable.push(use); }
  usable.push(...all.filter(back));
  if (!usable.length) throw new ProviderError('route', 0, 'No provider on the route has a key. Add one with /keys, or start Ollama.');
  // Say it once per chat when the first choice is passed over, so nobody wonders why another model answers.
  if (told && usable[0] !== all[0] && healthWord(all[0]) && !told.has(all[0].provider + '/' + all[0].model)) {
    told.add(all[0].provider + '/' + all[0].model);
    onSwitch?.({ from: all[0], to: usable[0], reason: healthWord(all[0]) });
  }
  let last;
  for (let i = 0; i < usable.length; i++) {
    const r = usable[i];
    const id = r.provider + '/' + r.model, list = typeof messages === 'function' ? messages(fits.get(id)) : messages;
    let shown = false; const began = Date.now(); let first = 0;
    const wrap = { text: (d) => { shown = true; first ||= Date.now(); on.text?.(d); }, think: (d) => { first ||= Date.now(); on.think?.(d); } };
    try {
      const out = await complete({ ...rest, messages: list, cfg, provider: r.provider, model: r.model, on: wrap });
      remember(r, 'ok', (first || Date.now()) - began);
      return { ...out, via: r };
    } catch (e) {
      if (rest.signal?.aborted) throw e;
      if (e instanceof ProviderError && shown) e.partial = true;
      // Too long for this model: send it a shorter version before giving the job to another one.
      if (e.overflow && typeof messages === 'function') {
        const sent = JSON.stringify(list).length, room = Math.floor(Math.min(sent * 0.6, e.maxTokens ? e.maxTokens * 2.4 : Infinity));
        if (room > 8000 && JSON.stringify(messages(room)).length < sent * 0.9) { fits.set(id, room); i--; continue; }
      }
      last = e; tried.push({ r, e });
      if (e instanceof ProviderError && stateOf(e) && !shown) remember(r, stateOf(e));
      if (e instanceof ProviderError && e.passOn && !e.overflow && !e.empty) {
        resting.set(r.provider + '/' + r.model, Date.now() + (e.status === 429 ? Math.min(Math.max(e.wait * 1000, 60_000), 60 * 60_000) : 5 * 60_000));
        await warmLists(cfg);
        const twin = twinOf(r, cfg, (x) => resting.get(x.provider + '/' + x.model) > Date.now());
        if (twin && !usable.slice(0, i + 1).some((x) => same(x, twin))) { const at = usable.findIndex((x) => same(x, twin)); if (at > 0) usable.splice(at, 1); usable.splice(i + 1, 0, twin); }
      }
      const next = usable[i + 1];
      if (!(e instanceof ProviderError) || !e.passOn || !next) throw e;
      onSwitch?.({ from: r, to: next, reason: switchReason(e), error: e.message, partial: shown });
    }
  }
  throw last;
}
