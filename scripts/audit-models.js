#!/usr/bin/env node
// Probe every chat model Conduit currently offers on each ready provider.
// Usage: node scripts/audit-models.js [--provider id] [--limit n] [--out reports/model-audit]
// Writes <out>.json (machine readable) and <out>.md (readable report).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { complete, ProviderError } from '../src/llm.js';
import { PROVIDERS, ready, listModels, useCustom, modelAllowed } from '../src/providers.js';
import { loadConfig } from '../src/config.js';
import { runOpenCode } from '../src/engines/opencode.js';

const argv = process.argv.slice(2);
const arg = (name, fallback = null) => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback; };
const onlyProvider = arg('--provider');
const outBase = arg('--out', 'reports/model-audit');
const onlyLimit = Number(arg('--limit', '0')) || 0;

const cfg = loadConfig();
useCustom(cfg);

const PROMPT = 'Reply with exactly: OK';
const LIMITS = {
  nvidia: { concurrency: 1, timeout: 16_000 },
  openrouter: { concurrency: 1, timeout: 16_000 },
  gemini: { concurrency: 1, timeout: 20_000 },
  kilo: { concurrency: 1, timeout: 16_000 },
  groq: { concurrency: 1, timeout: 16_000 },
  zai: { concurrency: 1, timeout: 16_000 },
  pollinations: { concurrency: 2, timeout: 16_000 },
  opencode: { concurrency: 2, timeout: 60_000 },
  ollama: { concurrency: 2, timeout: 30_000 },
};
const limitFor = (id) => LIMITS[id] || { concurrency: 1, timeout: 16_000 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const QUALITY_ORDER = ['chat', 'verbose', 'garbled', 'reasoning', 'empty', 'billing', 'media', 'tool-markup'];
const USABLE_QUALITIES = new Set(['chat', 'verbose']);
const QUALITY_NOTE = {
  chat: 'clean chat reply (matched the requested "OK")',
  verbose: 'natural-language chat reply (usable, just not the exact request)',
  garbled: 'serialization garbage such as repeated "[object Object]" instead of text',
  reasoning: 'thinking/reasoning wrapper instead of a direct chat reply',
  empty: 'HTTP 200 with no text',
  billing: 'balance or credit notice returned as text',
  media: 'image or audio link instead of text',
  'tool-markup': 'tool-call markup instead of chat text',
};

/** Sort a tally by a preferred key order, then by count, highest first. */
function sortedTally(items, order = []) {
  const tally = {};
  for (const item of items) tally[item] = (tally[item] || 0) + 1;
  return Object.fromEntries(Object.entries(tally).sort((a, b) => {
    const ra = order.indexOf(a[0]), rb = order.indexOf(b[0]);
    return (ra < 0 ? order.length : ra) - (rb < 0 ? order.length : rb) || b[1] - a[1];
  }));
}

/** Classify a raw HTTP 200 reply: is it clean chat, verbose chat, or something else? */
function replyQuality(text) {
  const t = String(text || '').trim();
  if (!t) return 'empty';
  if ((t.match(/\[object Object\]/g) || []).length >= 2) return 'garbled';
  if (/this request needs (?:about )?\$[\d.]+\s*available|more than your balance|insufficient (?:balance|credits?)/i.test(t)) return 'billing';
  if (/^!\[|^\[(?:audio|video|image)\]\(|^https?:\/\//i.test(t)) return 'media';
  if (/^\s*<details\b/i.test(t)) return 'tool-markup';
  if (/^\s*<(?:thought|think|reasoning)\b/i.test(t)) return 'reasoning';
  if (/^[\s"'`*_]*OK[\s.!…"'`*_]*$/i.test(t)) return 'chat';
  return 'verbose';
}

const isUsable = (r) => r.status === 'ok' && USABLE_QUALITIES.has(r.quality);
const oneLine = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const cell = (s) => oneLine(s, 220).replace(/\|/g, '\\|');

function classifyError(e) {
  const msg = String(e?.message || e || 'failed').replace(/\baccount ['"][^'"]+['"]/gi, "account '[redacted]'");
  const status = e instanceof ProviderError ? e.status : e?.status || 0;
  if (e?.name === 'AbortError' || e?.code === 'ABORT_ERR' || /aborted|timed out|timeout/i.test(msg)) return { kind: 'timeout', status: 408, error: msg };
  if (status === 429 || /rate.?limit|too many requests|quota|limit/i.test(msg)) return { kind: 'rate-limit', status: status || 429, error: msg };
  if (status === 401 || status === 403) return { kind: 'auth', status, error: msg };
  if (status === 402) return { kind: 'payment', status, error: msg };
  if (status === 404) return { kind: 'not-found', status, error: msg };
  if (status === 400 || status === 422) return { kind: 'bad-request', status, error: msg };
  if (status >= 500) return { kind: 'server-error', status, error: msg };
  if (status) return { kind: 'http-error', status, error: msg };
  return { kind: 'unreachable', status: 0, error: msg };
}

async function probeNative(p, model) {
  const limit = limitFor(p.id);
  let last;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const out = await complete({
        provider: p.id, model, cfg,
        messages: [{ role: 'user', content: PROMPT }],
        timeouts: { headers: limit.timeout, firstToken: limit.timeout, idle: limit.timeout },
      });
      const text = String(out.text || '').trim();
      return { status: 'ok', quality: replyQuality(text), text: text.slice(0, 240) };
    } catch (e) {
      last = e;
      const c = classifyError(e);
      // A 429 may be a burst limit: wait briefly and try this model once more.
      if (c.kind === 'rate-limit' && attempt === 0) { await sleep(3500); continue; }
      return { status: 'fail', ...c };
    }
  }
  const c = classifyError(last);
  return { status: 'fail', ...c };
}

async function probeOpenCode(p, model) {
  const limit = limitFor(p.id);
  const ctl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctl.abort(); }, limit.timeout);
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'conduit-audit-'));
  try {
    const out = await runOpenCode({ cwd, model, text: PROMPT, mode: 'plan', signal: ctl.signal, emit: () => {} });
    clearTimeout(timer);
    if (timedOut || out.aborted) return { status: 'fail', kind: 'timeout', status: 408, error: `timed out after ${limit.timeout}ms` };
    const text = String(out.text || '').trim();
    return { status: 'ok', quality: replyQuality(text), text: text.slice(0, 240) };
  } catch (e) {
    clearTimeout(timer);
    return { status: 'fail', ...classifyError(e) };
  } finally {
    try { fs.rmSync(cwd, { recursive: true, force: true }); } catch {}
  }
}

async function probe(p, model) {
  const started = Date.now();
  const res = p.engine === 'opencode' ? await probeOpenCode(p, model) : await probeNative(p, model);
  return { provider: p.id, providerName: p.name, model, ms: Date.now() - started, ...res };
}

async function pool(items, concurrency, worker) {
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length || 1) }, async () => {
    while (next < items.length) {
      const i = next++;
      await worker(items[i], i);
    }
  });
  await Promise.all(workers);
}

async function auditProvider(p) {
  let models = [];
  try { models = await listModels(p, cfg); } catch {}
  models = models.filter((m) => modelAllowed(p, m));
  if (onlyLimit) models = models.slice(0, onlyLimit);
  const results = new Array(models.length);
  const limit = limitFor(p.id);
  let done = 0;
  await pool(models, limit.concurrency, async (model, i) => {
    const r = await probe(p, model);
    results[i] = r;
    done++;
    const mark = r.status === 'ok' ? `ok(${r.quality})` : 'fail';
    const detail = r.status === 'ok'
      ? `"${oneLine(r.text, 40) || '(empty)'}"`
      : `${r.kind}${r.status ? ' ' + r.status : ''}: ${oneLine(r.error, 110)}`;
    console.log(`[${p.id.padEnd(11)} ${String(done).padStart(3)}/${models.length}] ${mark.padEnd(16)} ${model}  (${r.ms}ms)  ${detail}`);
  });
  return results;
}

const selected = PROVIDERS.filter((p) => (!onlyProvider || p.id === onlyProvider) && ready(p, cfg));
if (!selected.length) {
  console.error(onlyProvider ? `Provider "${onlyProvider}" is not ready.` : 'No providers are ready. Add a key or install OpenCode first.');
  process.exit(1);
}

const startedAt = new Date();
console.log(`Auditing ${selected.length} provider(s): ${selected.map((p) => p.id).join(', ')}`);
const groups = await Promise.all(selected.map(async (p) => ({ provider: p, results: await auditProvider(p) })));
const results = groups.flatMap((g) => g.results);
const finishedAt = new Date();

const okResults = results.filter((r) => r.status === 'ok');
const failResults = results.filter((r) => r.status !== 'ok');
const quality = sortedTally(okResults.map((r) => r.quality), QUALITY_ORDER);
const providersSummary = groups.map((g) => {
  const ok = g.results.filter((r) => r.status === 'ok');
  return {
    id: g.provider.id, name: g.provider.name,
    total: g.results.length,
    rawOk: ok.length,
    usable: g.results.filter(isUsable).length,
    failed: g.results.length - ok.length,
    quality: sortedTally(ok.map((r) => r.quality), QUALITY_ORDER),
    kinds: sortedTally(g.results.filter((r) => r.status !== 'ok').map((r) => r.kind)),
  };
});
const summary = {
  startedAt: startedAt.toISOString(),
  finishedAt: finishedAt.toISOString(),
  seconds: Math.round((finishedAt - startedAt) / 100) / 10,
  total: results.length,
  rawOk: okResults.length,
  usable: results.filter(isUsable).length,
  failed: failResults.length,
  chat: quality.chat || 0,
  verbose: quality.verbose || 0,
  quality,
  failuresByKind: sortedTally(failResults.map((r) => r.kind)),
  providers: providersSummary,
};

const outDir = path.dirname(path.resolve(outBase));
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.resolve(outBase + '.json'), JSON.stringify({ summary, results }, null, 2));

const tallyText = (t) => Object.entries(t).map(([k, v]) => `${k}: ${v}`).join(', ') || '—';
const md = [];
md.push('# Conduit model audit', '');
md.push(`Run: ${summary.finishedAt} (${summary.seconds}s)`, '');
md.push(`**${summary.usable} / ${summary.total} models gave a usable chat reply** — ${summary.rawOk} returned a raw HTTP 200 response, and ${summary.failed} failed (timeouts, rate limits, errors).`, '');
md.push('Usable chat = `chat` + `verbose`. A raw 200 can still be a billing notice, media link, empty reply or tool markup, so raw response counts alone overstate what actually works in chat.', '');
md.push('## Reply quality', '', '| Quality | Models | Meaning |', '| --- | ---: | --- |');
for (const q of QUALITY_ORDER) if (quality[q]) md.push(`| ${q} | ${quality[q]} | ${QUALITY_NOTE[q]} |`);
if (!Object.keys(quality).length) md.push('| — | 0 | no raw 200 replies |');
md.push('', '## By provider', '', '| Provider | Tested | Raw 200 | Usable chat | Failed | Qualities | Errors |', '| --- | ---: | ---: | ---: | ---: | --- | --- |');
for (const s of providersSummary) md.push(`| ${s.name} (\`${s.id}\`) | ${s.total} | ${s.rawOk} | ${s.usable} | ${s.failed} | ${tallyText(s.quality)} | ${tallyText(s.kinds)} |`);

md.push('', '## Raw replies that were not usable chat', '');
const nonChat = okResults.filter((r) => !USABLE_QUALITIES.has(r.quality));
if (!nonChat.length) md.push('None.');
for (const r of nonChat) md.push(`- **${r.provider} / \`${r.model}\`** — ${r.quality}: ${oneLine(r.text, 220) || '(empty)'}`);

md.push('', '## Failures', '');
let failCount = 0;
for (const g of groups) {
  for (const r of g.results.filter((x) => x.status !== 'ok')) {
    failCount++;
    md.push(`- **${r.provider} / \`${r.model}\`** — ${r.kind}${r.status ? ` (${r.status})` : ''}: ${oneLine(r.error, 260)}`);
  }
}
if (!failCount) md.push('None.');

md.push('', '## All models', '');
for (const g of groups) {
  md.push(`### ${g.provider.name} (\`${g.provider.id}\`)`, '', '| Model | Result | Time | Detail |', '| --- | --- | ---: | --- |');
  for (const r of g.results) {
    const what = r.status === 'ok' ? `ok (${r.quality})` : `${r.kind}${r.status ? ' ' + r.status : ''}`;
    const detail = r.status === 'ok' ? (r.text || '(empty)') : String(r.error || '');
    md.push(`| \`${r.model}\` | ${what} | ${r.ms}ms | ${cell(detail)} |`);
  }
  md.push('');
}
fs.writeFileSync(path.resolve(outBase + '.md'), md.join('\n'));
console.log(`\nDone in ${summary.seconds}s: ${summary.usable}/${summary.total} usable chat replies (raw 200: ${summary.rawOk}, failed: ${summary.failed}).`);
console.log(`Wrote ${path.resolve(outBase + '.json')} and ${path.resolve(outBase + '.md')}`);
for (const s of providersSummary) console.log(`  ${s.id.padEnd(12)} usable ${String(s.usable).padStart(2)}/${String(s.total).padEnd(3)} raw200 ${String(s.rawOk).padStart(2)}  ${JSON.stringify(s.quality)} ${JSON.stringify(s.kinds)}`);
process.exit(0);
