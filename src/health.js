// Which models really answer. A provider's list says what exists, not what works: some models are switched off for
// your account and some take a request and never reply. Every real answer and a small check are remembered here.
import fs from 'node:fs';
import path from 'node:path';
import { HOME } from './config.js';
import { baseURL, byId, keyFor, listModels, ready } from './providers.js';

const FILE = path.join(HOME, 'health.json');
const MIN = 60_000;
/** How long each finding is believed. "gone" is a fact about the account, the others pass. */
const TRUST = { ok: 6 * 60 * MIN, slow: 30 * MIN, down: 10 * MIN, gone: 24 * 60 * MIN };
const WORDS = { slow: 'too slow right now', down: 'having problems', gone: 'not on your account' };

let known = null, saving = null;
const keyOf = (r) => `${r.provider}/${r.model}`;
function all() {
  if (known) return known;
  known = new Map();
  try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(FILE, 'utf8')))) if (TRUST[v?.state] && Number.isFinite(v.at)) known.set(k, { state: v.state, at: v.at, ms: Number(v.ms) || 0 }); } catch {}
  return known;
}
function store() {
  if (saving) return;
  saving = setTimeout(() => {
    saving = null;
    // Only real providers are written down, so tests and local servers leave no trace.
    const out = {}; for (const [k, v] of all()) if (byId(k.slice(0, k.indexOf('/')))?.baseURL?.startsWith('https:')) out[k] = v;
    if (!Object.keys(out).length) return;
    try { fs.mkdirSync(HOME, { recursive: true, mode: 0o700 }); fs.writeFileSync(FILE, JSON.stringify(out), { mode: 0o600 }); } catch {}
  }, 300);
  saving.unref?.();
}

export function remember(r, state, ms = 0) { all().set(keyOf(r), { state, ms: Math.round(ms), at: Date.now() }); store(); }

/** What an error says about the model itself, or '' when it says nothing (a wrong key, a limit, a bad request). */
export const stateOf = (e) => (e?.status === 404 || e?.status === 410 ? 'gone' : e?.status === 408 ? 'slow' : e?.status >= 500 ? 'down' : '');

/** The last finding that is still fresh: { state, ms, at }, or null. */
export function healthOf(r) { const h = all().get(keyOf(r)); return h && Date.now() - h.at < TRUST[h.state] ? h : null; }
export const isBad = (r) => { const h = healthOf(r); return !!h && h.state !== 'ok'; };
export const healthWord = (r) => WORDS[healthOf(r)?.state] || '';

/** Working models first, untested ones next, failing ones last. The order inside each group stays. */
export function sortByHealth(provider, models) {
  const rank = (m) => { const h = healthOf({ provider, model: m }); return !h ? 1 : h.state === 'ok' ? 0 : h.state === 'gone' ? 3 : 2; };
  return models.map((m, i) => [m, i, rank(m)]).sort((a, b) => a[2] - b[2] || a[1] - b[1]).map((x) => x[0]);
}

const running = new Map(), checkedAt = new Map();
/** Providers whose free plan counts requests per day are left out: checking would use up what the user came for. */
export const canCheck = (p) => !!p?.probe;

/** Send one tiny request to every model of a provider. Shared by everyone who asks at the same time. */
export function checkModels(p, cfg = {}, { timeout = 15_000, at = 6, onOne } = {}) {
  if (!canCheck(p) || !ready(p, cfg)) return Promise.resolve([]);
  if (running.has(p.id)) return running.get(p.id);
  const job = (async () => {
    const list = await listModels(p, cfg), queue = list.slice(), key = keyFor(p, cfg);
    const one = async () => {
      for (let model; (model = queue.shift());) {
        const t = Date.now(); let status = 0;
        try {
          const res = await fetch(baseURL(p, cfg) + '/chat/completions', { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeout),
            headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}), ...(p.headers || {}) },
            body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Say hi' }], max_tokens: 4, stream: false }) });
          status = res.status; await res.arrayBuffer();
        } catch (e) { status = e?.name === 'TimeoutError' ? 408 : 0; }
        const state = status >= 200 && status < 300 ? 'ok' : stateOf({ status });
        if (state) { remember({ provider: p.id, model }, state, Date.now() - t); onOne?.({ model, state }); }
      }
    };
    await Promise.all(Array.from({ length: at }, one));
    checkedAt.set(p.id, Date.now());
    return list.map((model) => ({ model, ...healthOf({ provider: p.id, model }) }));
  })().finally(() => running.delete(p.id));
  running.set(p.id, job);
  return job;
}
/** True when a check would tell something new. */
export function needsCheck(p, models) {
  if (!canCheck(p) || running.has(p.id) || Date.now() - (checkedAt.get(p.id) || 0) < 10 * MIN) return false;
  return models.some((model) => !healthOf({ provider: p.id, model }));
}
