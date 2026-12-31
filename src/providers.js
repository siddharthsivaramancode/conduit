// Every provider here speaks the OpenAI chat-completions format, so one client covers all of them.
// "models" are starting suggestions only: Conduit asks each provider for its live model list.

import fs from 'node:fs';
import path from 'node:path';
import { HOME } from './config.js';
import { opencodeBin, opencodeModels } from './engines/opencode.js';
import { MEMBERS, memberUp, memberModels } from './engines/members.js';
import { claudeUp, claudeModels, CLAUDE_MODELS, EFFORTS } from './engines/claude.js';
import { isLocalUrl } from './safe.js';

// Model ids that are not chat models: embeddings, audio, image/video, classifiers, tools, agents or live-only.
const NON_CHAT_ID = /embed|rerank|retriev|nvclip|clip|whisper|tts|transcrib|transcription|speech|audio|voice|orpheus|zonos|realtime|imagine|image|imagen|flux|nano-banana|lyria|toolcall|prompt-guard|nemoguard|safety-guard|llama-guard|moderation|pii|detector|classifier|decision|decider|calibration|starcoder|riva-translate|translate|computer-use|deep-research|antigravity|genie|aqa|streaming|sand3d|sandflow|respan/i;
const LIVE_ID = /(?:^|[-_/])live(?:[-_/]|$)/i;
const STALE_GEMINI_ID = /^gemini-2\.5-(?:pro|flash|flash-lite)$/i;

/** Model id from a /models entry or a plain string, without a leading "models/". */
export const modelId = (m) => String(typeof m === 'string' ? m : m?.id || m?.name || '').replace(/^models\//, '');

/** Output modalities when the provider publishes them; null for plain ids or entries without the field. */
function outputModalities(m) {
  if (!m || typeof m !== 'object') return null;
  const out = m.architecture?.output_modalities ?? m.output_modalities;
  return Array.isArray(out) ? out.map((x) => String(x).toLowerCase()) : null;
}

/**
 * Build an onlyChat filter for a provider's live /models response.
 * Metadata rules apply when the list has metadata; id rules also cover plain string checks from modelAllowed.
 */
function chatOnly(extra) {
  return (m) => {
    const id = modelId(m);
    if (!id || NON_CHAT_ID.test(id) || LIVE_ID.test(id)) return false;
    const out = outputModalities(m);
    if (out && !(out.length === 1 && out[0] === 'text')) return false;
    return extra ? extra(m, id) : true;
  };
}

export const PROVIDERS = [
  {
    id: 'nvidia', name: 'NVIDIA NIM', baseURL: 'https://integrate.api.nvidia.com/v1',
    keyEnv: 'NVIDIA_API_KEY', signup: 'https://build.nvidia.com/settings/api-keys',
    free: 'Free, about 40 requests a minute, no token cap',
    models: ['nvidia/nemotron-3.5-lightning-30b-a3b', 'poolside/laguna-xs-2.1', 'nvidia/nemotron-3-ultra-550b-a55b', 'nvidia/nemotron-3.5-super-vl-120b-a12b', 'thinkingmachines/inkling-2-small', 'thinkingmachines/inkling-2-mini', 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning', 'qwen/qwen4-35b-a3b'],
    onlyChat: chatOnly(),
    publicList: true, keyCheck: 'nvidia/nemotron-3.5-lightning-30b-a3b',
    probe: true, // no daily cap, so every model can be tried to see which ones answer
  },
  {
    id: 'openrouter', name: 'OpenRouter', baseURL: 'https://openrouter.ai/api/v1',
    keyEnv: 'OPENROUTER_API_KEY', signup: 'https://openrouter.ai/keys',
    free: ':free models, 50 requests a day (1,000 after a one-time $10)',
    models: ['openrouter/free', 'liquid/lfm-3-1.7b:free', 'nvidia/nemotron-3.5-lightning:free', 'nvidia/nemotron-3.5-super-vl:free', 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free', 'recursive/flint-v1.1:free', '~recursive/flint-latest:free'],
    headers: { 'HTTP-Referer': 'https://github.com/siddharthsivaramancode/conduit', 'X-Title': 'Conduit' },
    onlyFree: (m) => m.id.endsWith(':free') || m.id === 'openrouter/free' || (m.pricing && Number(m.pricing.prompt) === 0 && Number(m.pricing.completion) === 0),
    onlyChat: chatOnly(),
    publicList: true,
  },
  {
    id: 'gemini', name: 'Google Gemini', baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyEnv: 'GEMINI_API_KEY', signup: 'https://aistudio.google.com/apikey',
    free: 'Free tier with a Google account',
    models: ['gemini-helium', 'gemini-3.5-flash-lite', 'gemini-3-flash-preview', 'gemini-3.1-flash-lite', 'gemini-3.1-flash-lite-preview', 'gemini-3.7-flash', 'gemini-4-helium', 'gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-robotics-er-2-preview'],
    // Google's free tier leaves these out: it answers "limit: 0". Checked in December 2026.
    onlyFree: (m) => !/(?:^|-)pro(?:-|$)|^gemini-4-(?:carbon|neon|argon)|omni/i.test(modelId(m)),
    onlyChat: chatOnly((m, id) => !STALE_GEMINI_ID.test(id)),
  },
  {
    id: 'kilo', name: 'Kilo Code', baseURL: 'https://api.kilo.ai/api/gateway',
    keyEnv: 'KILOCODE_API_KEY', signup: 'https://app.kilo.ai',
    free: 'Free plan models',
    models: ['kilo-auto/free', 'upstage/solar-mini-4-5-free', 'nvidia/nemotron-3.5-lightning:free', 'liquid/lfm-3-1.7b:free', 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free', 'nvidia/nemotron-3.5-super-vl:free', 'openrouter/free', 'recursive/flint-v1.1:free', '~recursive/flint-latest:free'],
    publicList: true,
    onlyFree: (m) => m.isFree === true || /(?:\/free|:free|-free)$/.test(m.id || ''),
    onlyChat: chatOnly(),
  },
  {
    id: 'groq', name: 'Groq', baseURL: 'https://api.groq.com/openai/v1',
    keyEnv: 'GROQ_API_KEY', signup: 'https://console.groq.com/keys',
    free: 'Free tier, very fast, small daily limits',
    models: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'],
    onlyChat: chatOnly(),
  },
  {
    id: 'cloudflare', name: 'Cloudflare Workers AI',
    baseURL: 'https://api.cloudflare.com/client/v4/accounts/{CLOUDFLARE_ACCOUNT_ID}/ai/v1',
    keyEnv: 'CLOUDFLARE_API_TOKEN', extraEnv: ['CLOUDFLARE_ACCOUNT_ID'], signup: 'https://dash.cloudflare.com/profile/api-tokens',
    free: 'Free daily allowance (small)',
    models: ['@cf/openai/gpt-oss-120b', '@cf/moonshotai/kimi-k2.5', '@cf/qwen/qwen2.5-coder-32b-instruct', '@cf/zai-org/glm-4.7-flash'],
    listPath: null,
  },
  {
    id: 'zai', name: 'Z.ai GLM', baseURL: 'https://api.z.ai/api/paas/v4',
    keyEnv: 'ZAI_API_KEY', signup: 'https://z.ai/manage-apikey/apikey-list',
    free: 'Free Flash models',
    models: ['glm-4.7-flash', 'glm-4.5-flash'],
    onlyFree: (m) => /-flash$/i.test(modelId(m)),
    listPath: null,
  },
  {
    id: 'pollinations', name: 'Pollinations', baseURL: 'https://gen.pollinations.ai/v1',
    keyEnv: 'POLLINATIONS_API_KEY', signup: 'https://enter.pollinations.ai',
    free: '2,000 requests a day with a Quest balance',
    openKey: true, models: ['deepseek/deepseek-v4.1-flash-1017', 'moonshotai/kimi-k3.1-pro', 'z-ai/glm-5.3', 'minimax/minimax-m3'],
    onlyFree: (m) => m?.paid_only !== true && !/:paid$/i.test(modelId(m)),
    onlyChat: chatOnly((m) => {
      if (!m || typeof m !== 'object') return true;
      if (m.category !== undefined && m.category !== 'text') return false;
      if (m.paid_only === true || m.agent === true || m.is_specialized === true) return false;
      if (m.health?.status === 'down') return false;
      return true;
    }),
  },
  {
    id: 'opencode', name: 'OpenCode', engine: 'opencode', keyless: true, signup: 'https://opencode.ai',
    free: 'Free models through OpenCode, no key needed',
    models: ['opencode/deepseek-v4.1-flash-free', 'opencode/big-pickle'],
    // A Go membership is a flat price, and OpenCode lists its models only once someone has signed in to it.
    onlyFree: (m) => /(?:\/free|:free|-free)$|^opencode\/big-pickle$|^opencode-go\//i.test(modelId(m)),
  },
  {
    // Never on a route by itself: it uses the user's own plan, so they pick it.
    id: 'claude', name: 'Claude Code', engine: 'claude', keyless: true, signup: 'https://claude.com/claude-code',
    free: 'Runs on your own Claude plan',
    models: CLAUDE_MODELS,
    // Fable is billed on top of the plan, as usage credits.
    onlyFree: (m) => !/fable/i.test(modelId(m)),
  },
  // Other memberships. Also never on a route by themselves, and only once the user has linked them.
  ...MEMBERS.map((m) => ({ id: m.id, name: m.name, engine: 'member', keyless: true, signup: m.site, free: m.plan, models: [m.id] })),
  {
    id: 'ollama', name: 'Ollama (this PC)', baseURL: 'http://127.0.0.1:11434/v1',
    keyless: true, local: true, signup: 'https://ollama.com/download',
    free: 'Runs on your own computer, offline',
    models: [],
    onlyChat: chatOnly(),
  },
  {
    id: 'lmstudio', name: 'LM Studio (this PC)', baseURL: 'http://127.0.0.1:1234/v1',
    keyless: true, local: true, signup: 'https://lmstudio.ai',
    free: 'Runs on your own computer, offline',
    models: [],
    onlyChat: chatOnly(),
  },
];

/** Names of every environment variable that can hold a provider key. Commands run by a model never see these. */
export const keyNames = () => PROVIDERS.flatMap((p) => [p.keyEnv, ...(p.extraEnv || [])]).filter(Boolean);

/** Every key value in use, so it can be hidden if a command prints one. */
export const keyValues = (cfg = {}) => PROVIDERS.flatMap((p) => [process.env[p.keyEnv], cfg.keys?.[p.id]]).map((k) => String(k || '').trim()).filter(Boolean);

export const byId = (id) => PROVIDERS.find((p) => p.id === id);

/**
 * Extra OpenAI-compatible providers from the config, e.g. a LiteLLM proxy or a new free API:
 *   "custom": [{ "id": "myproxy", "name": "My proxy", "baseURL": "http://127.0.0.1:4000/v1", "models": ["x"], "needsKey": true }]
 * Their key goes in "keys" like any other provider.
 */
export function useCustom(cfg = {}) {
  for (const c of cfg.custom || []) {
    if (!c?.id || !/^[\w.-]+$/.test(c.id) || !c.baseURL || byId(c.id)) continue;
    // Keys and code never travel unencrypted to another computer.
    try { const u = new URL(c.baseURL); if (u.protocol !== 'https:' && !(u.protocol === 'http:' && isLocalUrl(c.baseURL))) continue; } catch { continue; }
    PROVIDERS.push({ id: c.id, name: c.name || c.id, baseURL: String(c.baseURL).replace(/\/$/, ''), keyEnv: c.keyEnv || `${c.id.toUpperCase()}_API_KEY`,
      keyless: !c.needsKey, custom: true, signup: c.signup || '', free: c.note || 'Your own provider', models: c.models || [] });
  }
}

/** Fill {VARS} in a provider's base URL from the environment or saved settings. */
export function baseURL(p, cfg = {}) {
  return p.baseURL.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(process.env[k] || cfg.extra?.[k] || ''));
}

export function keyFor(p, cfg = {}) {
  if (p.keyless) return '';
  return String(process.env[p.keyEnv] || cfg.keys?.[p.id] || '').trim();
}

/** Where the key in use came from, for /doctor and settings. */
export function keySource(p, cfg = {}) {
  if (p.keyless) return '';
  if (String(process.env[p.keyEnv] || '').trim()) return 'env';
  if (String(cfg.keys?.[p.id] || '').trim()) return 'config';
  return '';
}

// A provider's own list knows prices that a model's name does not show. Where the two disagree, the list is remembered.
const FREE_FILE = path.join(HOME, 'free.json');
let priced = null;
function prices() {
  if (priced) return priced;
  priced = new Map();
  try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(FREE_FILE, 'utf8')))) if (typeof v === 'boolean') priced.set(k, v); } catch {}
  return priced;
}
function learnPrices(p, list) {
  const known = prices(); let changed = false;
  for (const m of list) {
    const id = modelId(m); if (!id) continue;
    const k = `${p.id}/${id}`, free = !!p.onlyFree(m), differs = free !== !!p.onlyFree({ id });
    if (differs ? known.get(k) !== free : known.has(k)) { changed = true; if (differs) known.set(k, free); else known.delete(k); }
  }
  if (!changed || !p.baseURL?.startsWith('https:')) return;
  try { fs.mkdirSync(HOME, { recursive: true, mode: 0o700 }); fs.writeFileSync(FREE_FILE, JSON.stringify(Object.fromEntries([...known].filter(([k]) => byId(k.slice(0, k.indexOf('/')))?.baseURL?.startsWith('https:')))), { mode: 0o600 }); } catch {}
}

/** Does a provider allow this model (e.g. free-only providers reject paid models, all reject non-chat ones)? */
export function modelAllowed(p, model) {
  if (!p || !model) return false;
  const ref = { id: String(model) };
  if (p.onlyFree && !(prices().get(`${p.id}/${ref.id}`) ?? p.onlyFree(ref))) return false;
  if (p.onlyChat && !p.onlyChat(ref)) return false;
  return true;
}

/** Drop duplicate, unknown or disallowed models from a route without changing its order. */
export function pruneRoute(route, cfg = {}) {
  const seen = new Set();
  return (Array.isArray(route) ? route : []).filter((r) => {
    const p = byId(r?.provider);
    if (!p || !r.model || !modelAllowed(p, r.model)) return false;
    const key = `${r.provider}/${r.model}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map((r) => ({ provider: r.provider, model: String(r.model), ...(['claude', 'member'].includes(byId(r.provider).engine) && EFFORTS.includes(r.effort) ? { effort: r.effort } : {}) }));
}

/** Is the program behind an engine installed? A membership also has to be linked. */
export const engineUp = (p) => (p.engine === 'claude' ? claudeUp() : p.engine === 'member' ? memberUp(p.id) : !!opencodeBin());

/** Models on Pollinations that a stranger runs. The name is whatever they typed, and they can read what is sent. */
export const isCommunity = (model) => /^community\//i.test(String(model));

/** A provider is usable when it has a key, or when it runs locally and answers. */
export function ready(p, cfg = {}) {
  if (p.engine) return engineUp(p);
  if (p.keyless) return true;
  if (!keyFor(p, cfg)) return false;
  return (p.extraEnv || []).every((k) => process.env[k] || cfg.extra?.[k]);
}

const cache = new Map();
/** The models a provider is known to have, without asking it again. */
export const knownModels = (p) => cache.get(p.id)?.models || p.models;

/** Ask a provider for its live model list. Falls back to the built-in suggestions. */
export async function listModels(p, cfg = {}, { timeout = 6000 } = {}) {
  if (p.engine === 'claude') return (await claudeModels()).map((m) => m.id).filter((m) => modelAllowed(p, m));
  if (p.engine === 'member') return memberModels(p.id).map((m) => m.id);
  if (p.engine === 'opencode') { const l = (await opencodeModels()).filter((m) => modelAllowed(p, m)); return l.length ? l : p.models.slice(); }
  const hit = cache.get(p.id);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.models;
  if (p.listPath === null || (!ready(p, cfg) && !p.publicList)) return p.models.slice();
  try {
    const key = keyFor(p, cfg);
    const res = await fetch(baseURL(p, cfg) + '/models', { redirect: 'error',
      headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...(p.headers || {}) },
      signal: AbortSignal.timeout(timeout),
    });
    if (!res.ok) throw new Error(String(res.status));
    const body = await res.json();
    let list = Array.isArray(body) ? body : body.data || body.models || [];
    if (p.onlyFree) learnPrices(p, list);
    if (p.onlyFree) list = list.filter(p.onlyFree);
    if (p.onlyChat) list = list.filter(p.onlyChat);
    const ids = list.map(modelId).filter(Boolean);
    const models = ids.length ? [...new Set([...p.models.filter((m) => ids.includes(m)), ...ids.sort()])] : p.models.slice();
    cache.set(p.id, { at: Date.now(), models });
    return models;
  } catch {
    return p.local ? [] : p.models.slice();
  }
}

let warmedAt = 0;
/** Have every keyed provider's list at hand, so the same model can be found elsewhere. At most one try every ten minutes. */
export async function warmLists(cfg = {}) {
  if (Date.now() - warmedAt < 10 * 60_000) return; warmedAt = Date.now();
  await Promise.all(PROVIDERS.filter((p) => p.baseURL?.startsWith('https:') && !cache.has(p.id) && ready(p, cfg)).map((p) => listModels(p, cfg, { timeout: 2500 })));
}

/** Is a local server (Ollama, LM Studio) running right now? */
export async function localUp(p) {
  if (p.engine) return engineUp(p);
  try {
    const res = await fetch(p.baseURL + '/models', { redirect: 'error', signal: AbortSignal.timeout(1200) });
    return res.ok;
  } catch { return false; }
}

const REFUSED = { ok: false, note: 'that key was refused, check it and try again' };
/** Gemini answers 400, not 401, to a wrong key. */
const refused = async (res) => res.status === 401 || res.status === 403 || (res.status === 400 && /api.?key/i.test(await res.clone().text().catch(() => '')));

/**
 * Check whether a saved key works. Uses /models where the provider has it, otherwise a tiny chat request.
 * Network failures keep the key ("saved, could not check") instead of throwing it away.
 */
export async function verifyProvider(p, cfg = {}, { timeout = 20_000 } = {}) {
  if (p.engine) { const up = engineUp(p); return { ok: up, note: `${p.name} ${p.engine === 'member' ? (up ? 'linked' : 'not linked') : up ? 'installed' : 'not installed'}` }; }
  if (p.local) { const up = await localUp(p); return { ok: up, note: up ? 'running' : 'not running' }; }
  const key = keyFor(p, cfg);
  const source = keySource(p, cfg);
  if (!p.keyless && !key) return { ok: false, note: 'no key saved' };
  const headers = { ...(key ? { authorization: `Bearer ${key}` } : {}), 'content-type': 'application/json', ...(p.headers || {}) };
  const from = source ? ` (from ${source === 'env' ? 'environment' : 'config'})` : '';
  if (p.listPath !== null) {
    try {
      const res = await fetch(baseURL(p, cfg) + '/models', { redirect: 'error', headers, signal: AbortSignal.timeout(timeout) });
      if (await refused(res)) return REFUSED;
      if (!res.ok) return { ok: true, note: `key saved (provider answered ${res.status})${from}` };
      const j = await res.json().catch(() => ({}));
      let list = Array.isArray(j) ? j : j.data || j.models || [];
      if (p.onlyFree) list = list.filter(p.onlyFree);
      if (p.onlyChat) list = list.filter(p.onlyChat);
      const n = list.length;
      if (p.openKey) return { ok: true, note: `key saved (${p.name} answers without checking keys, so it could not be tested)${from}` };
      // These show their list to anyone, so it proves nothing about the key. A model that does not exist costs nothing and is refused only after the key is checked.
      if (p.publicList && key) {
        // No answer in time is not a refusal: a wrong key is turned down at once, a slow model is not.
        const t = await fetch(baseURL(p, cfg) + '/chat/completions', { redirect: 'error', method: 'POST', headers, signal: AbortSignal.timeout(Math.min(timeout, 8000)), body: JSON.stringify({ model: p.keyCheck || 'conduit/key-check', messages: [{ role: 'user', content: 'hi' }], max_tokens: 1 }) }).catch(() => null);
        if (!t) return { ok: true, note: `key saved, it was not refused${from}` };
        if (await refused(t)) return REFUSED;
        if (t.status >= 500) return { ok: true, note: `key saved (provider answered ${t.status})${from}` };
      }
      return { ok: true, note: `${n ? `key works, ${n} model${n === 1 ? '' : 's'}` : 'key works'}${from}` };
    } catch {
      return { ok: true, note: `key saved (could not reach ${p.name} to check)${from}` };
    }
  }
  // No list endpoint (e.g. Cloudflare Workers AI): try one tiny completion.
  const model = p.models[0];
  if (!model) return { ok: true, note: `key saved${from}` };
  try {
    const res = await fetch(baseURL(p, cfg) + '/chat/completions', { redirect: 'error',
      method: 'POST', headers, signal: AbortSignal.timeout(timeout),
      body: JSON.stringify({ model, messages: [{ role: 'user', content: 'hi' }], max_tokens: 1, stream: false }),
    });
    if (await refused(res)) return REFUSED;
    if (res.ok) return { ok: true, note: `key works${from}` };
    if (res.status === 429) return { ok: true, note: `key works (busy right now)${from}` };
    return { ok: true, note: `key saved (provider answered ${res.status})${from}` };
  } catch {
    return { ok: true, note: `key saved (could not reach ${p.name} to check)${from}` };
  }
}
