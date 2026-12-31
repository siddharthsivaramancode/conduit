import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { PROVIDERS, byId, modelAllowed, listModels, verifyProvider } from '../src/providers.js';

const check = (id, yes, no) => {
  const p = byId(id);
  for (const m of yes) assert.equal(modelAllowed(p, m), true, `${id} should allow ${m}`);
  for (const m of no) assert.equal(modelAllowed(p, m), false, `${id} should reject ${m}`);
};

test('chat filters hide embedding, media, classifier, live and tool-only models in plain string checks', () => {
  check('nvidia',
    ['qwen/qwen4-35b-a3b', 'nvidia/nemotron-3.5-lightning-30b-a3b', 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning'],
    ['bigcode/starcoder2-15b', 'nvidia/nvclip', 'nvidia/llama-3.2-nv-embedqa-1b-v1', 'nvidia/llama-3.2-nemoretriever-1b-vlm-embed-v1',
      'nvidia/riva-translate-4b-instruct-v2', 'perplexity-ai/pplx-decider-v1.3', 'nvidia/ai-synthetic-video-detector',
      'nvidia/ising-calibration-1.5-31b', 'nvidia/nemotron-3.5-decision-8b', 'fastino/gliner2-pii']);
  check('gemini',
    ['gemini-helium', 'gemma-4-26b-a4b-it', 'gemini-robotics-er-2-preview', 'gemini-3.5-flash-lite'],
    ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-3.8-live', 'gemini-3.8-live-extended-thinking', 'gemini-live-1',
      'gemini-3-pro-image', 'gemini-3.5-transcribe', 'lyria-4', 'gemini-embedding-2', 'aqa', 'antigravity-preview-09-2026', 'genie-4',
      'gemini-3.1-flash-tts-preview', 'gemini-2.5-computer-use-preview-10-2025',
      'gemini-omni-1.1-flash', 'gemini-3.1-pro-preview-customtools', 'gemini-pro-latest', 'gemini-4-carbon']); // paid only
  check('claude', ['default', 'opus', 'sonnet'], ['fable', 'claude-fable-5-2']);
  check('opencode', ['opencode/big-pickle', 'opencode/x-free'], ['opencode/gpt-6-sol']);
  check('zai', ['glm-4.7-flash'], ['glm-5']);
  check('groq',
    ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'allam-2-7b', 'openai/gpt-oss-safeguard-20b'],
    ['whisper-large-v3', 'whisper-large-v3-turbo', 'canopylabs/orpheus-v1-english', 'meta-llama/llama-prompt-guard-2-86m', 'meta-llama/llama-prompt-guard-2-22m']);
  check('pollinations',
    ['moonshotai/kimi-k3.1-pro', 'z-ai/glm-5.3', 'deepseek/deepseek-v4.1-flash-1017'],
    ['openai/text-embedding-3-small', 'openai/tts-1', 'black-forest-labs/flux.1-schnell', 'microsoft/mai-image-2.6', 'openai/gpt-audio-1.5']);
});

test('free filters still apply on string checks and tool-only models stay hidden', () => {
  check('openrouter',
    ['openrouter/free', 'z-ai/glm-5.3:free', 'nvidia/nemotron-3.5-lightning:free'],
    ['some/paid-model', 'google/lyria-4:free', 'scaledown/toolcall:free', 'scaledown/toolcall-fast:free']);
  check('kilo',
    ['kilo-auto/free', 'upstage/solar-mini-4-5-free', 'nvidia/nemotron-3.5-lightning:free', 'prime-intellect/intellect-4:free'],
    ['anthropic/claude-mythos-5.2', 'scaledown/toolcall:free', 'scaledown/toolcall-fast:free']);
  check('ollama', ['qwen2.5-coder:7b', 'llama3.1:8b'], ['nomic-embed-text:latest', 'mxbai-embed-large', 'whisper:latest']);
});

test('metadata-aware chat filters reject non-text output, agents, specialized, paid and down models', () => {
  const poll = byId('pollinations');
  const base = { id: 'someone/model', category: 'text', output_modalities: ['text'], paid_only: false, agent: false, is_specialized: false, health: { status: 'healthy' } };
  assert.equal(poll.onlyChat(base), true);
  for (const patch of [
    { agent: true }, { is_specialized: true }, { paid_only: true }, { category: 'image' }, { category: 'decision' },
    { health: { status: 'down' } }, { output_modalities: ['text', 'audio'] }, { output_modalities: ['embedding'] },
  ]) assert.equal(poll.onlyChat({ ...base, ...patch }), false, JSON.stringify(patch));

  const openrouter = byId('openrouter');
  assert.equal(openrouter.onlyChat({ id: 'google/lyria-4', architecture: { output_modalities: ['text', 'audio'] }, pricing: { prompt: '0', completion: '0' } }), false);
  assert.equal(openrouter.onlyChat({ id: 'openai/gpt-oss-120b:free', architecture: { output_modalities: ['text'] } }), true);
  assert.equal(openrouter.onlyChat({ id: 'meta-llama/llama-guard-4-12b:free', architecture: { output_modalities: ['text'] } }), false);

  const kilo = byId('kilo');
  assert.equal(kilo.onlyChat({ id: 'nvidia/foo:free', architecture: { output_modalities: ['text'] }, isFree: true }), true);
  assert.equal(kilo.onlyChat({ id: 'black-forest-labs/foo:free', architecture: { output_modalities: ['image'] }, isFree: true }), false);
});

test('listModels and verifyProvider apply free and chat filters to live responses and strip models/ prefixes', async () => {
  const raw = [
    { id: 'models/gemni-chat', architecture: { output_modalities: ['text'] }, pricing: { prompt: '0', completion: '0' } },
    { id: 'gemni-chat:free', output_modalities: ['text'], pricing: { prompt: '0', completion: '0' } },
    { id: 'gemni-audio:free', output_modalities: ['text', 'audio'], pricing: { prompt: '0', completion: '0' } },
    { id: 'gemni-paid:free', output_modalities: ['text'], pricing: { prompt: '1', completion: '1' } },
    { id: 'gemni-tool:free', output_modalities: ['text'], pricing: { prompt: '0', completion: '0' } },
    'gemni-plain-string',
  ];
  const server = http.createServer((req, res) => {
    if (req.url.endsWith('/models')) { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ data: raw })); return; }
    res.writeHead(404); res.end('{}');
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const p = {
    id: 'filtertest', name: 'Filter test', baseURL: `http://127.0.0.1:${server.address().port}/v1`, keyless: true, models: ['gemni-chat'],
    onlyFree: (m) => (typeof m === 'string' ? !/paid/.test(m) : Number(m.pricing?.prompt) === 0 && Number(m.pricing?.completion) === 0),
    onlyChat: (m) => {
      const out = typeof m === 'object' ? (m.architecture?.output_modalities ?? m.output_modalities) : null;
      if (Array.isArray(out) && !(out.length === 1 && out[0] === 'text')) return false;
      return !/tool/.test(m.id || '');
    },
  };
  PROVIDERS.push(p);
  try {
    const models = await listModels(p, {});
    assert.deepEqual(models.sort(), ['gemni-chat', 'gemni-chat:free', 'gemni-plain-string']);
    const v = await verifyProvider(p, {});
    assert.equal(v.ok, true);
    assert.match(v.note, /3 models/);
  } finally {
    server.closeAllConnections(); server.close();
    PROVIDERS.splice(PROVIDERS.indexOf(p), 1);
  }
});
