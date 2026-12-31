# Provider timeouts and reliable fallback

Conduit stops a hanging provider from blocking the whole route and hands work to the next model. This page describes how timeouts, switches and cooldowns work.

## Timeouts

A provider request can hang in three places. Each place has its own timer:

| Timer | Default | What it covers | Environment variable |
| --- | --- | --- | --- |
| Headers | 15 s | Time until the provider starts its reply (response headers) | `CONDUIT_HEADERS_TIMEOUT_MS` |
| First token | 30 s | Time after the response headers until the first streamed chunk arrives | `CONDUIT_FIRST_TOKEN_TIMEOUT_MS` |
| Idle | 30 s | Longest silent gap between two streamed chunks after the first chunk | `CONDUIT_IDLE_TIMEOUT_MS` |

- Values are positive milliseconds. An unset, non-numeric or zero value uses the default.
- A timer that fires aborts only that one provider request. The route then moves to the next model while no answer text has been shown yet.
- A timeout is reported as a provider error with status 408 and the switch reason `timeout`.
- Cancelling the task yourself (Ctrl+C or Esc) aborts the request without falling back.

Example for a slow local model:

```sh
CONDUIT_FIRST_TOKEN_TIMEOUT_MS=120000 CONDUIT_IDLE_TIMEOUT_MS=120000 conduit
```

## How a switch works

1. The route tries models from top to bottom. Providers without a key or local server are skipped.
2. Paid, unknown and non-chat models are filtered out (Kilo, OpenRouter, OpenCode, Z.ai and Gemini list free models only; on Pollinations, models marked paid-only are hidden; embeddings, speech, image/video, classifiers, live-only and tool-only models are hidden). Duplicate entries are removed.
3. If a reply breaks off halfway, the unfinished text is dropped and the next model answers that step from the start. An empty reply also moves on.
4. These errors move to the next model: network errors and timeouts (status 0 or 408), 401, 402, 403, 404, 413, 429, and any 5xx.
5. When every model is at a short limit, Conduit waits up to 90 seconds for the first one to come back, at most three times. It does not wait for daily limits. `CONDUIT_LIMIT_WAIT_MS` changes the 90 seconds.
6. A model that just failed goes to the back of the route for a while: 60 seconds after a rate limit (429), 5 minutes after other pass-on failures. Each step does not retry the same bad model first.
7. The terminal and desktop apps show a notice with the reason: `rate limit`, `timeout`, `error N`, or `unreachable`.
8. OpenCode engine models are also on the route. If OpenCode stops before showing output, the next model still gets a turn.

## Diagnostics and route controls

- Run `/doctor` to check saved keys, local servers, timeouts and each route entry. Provider checks run in parallel with a timeout, so a hanging provider cannot freeze the check.
- `/route` shows the order and lets you remove, reorder or set models.
- `/model provider/model` switches the first model; it refuses models that are paid or non-chat on that provider.
- `/fallback provider/model` adds a backup model at the end of the route.
- `/route` and `/model` save the cleaned route to `~/.conduit/config.json`.

## Model lists and non-chat models

Conduit asks each provider for its live model list and keeps only chat-capable models:

- **Free-only providers** (Kilo Code, OpenRouter) drop paid models before listing them.
- **Non-chat models** are hidden: embeddings, rerankers, speech/transcription, image/video/3D, classifiers, decisions, calibration, live/realtime-only and tool-only models. When the provider publishes output modalities, only text-output models pass; otherwise the model id is checked. Pollinations also hides agents, specialized models, paid-only entries and models whose health is `down`.
- **Stale Gemini entries** (`gemini-2.5-pro`, `gemini-2.5-flash`, `gemini-2.5-flash-lite`) and Gemini Live API models are hidden because they reject normal chat completions or are no longer available.
- Local Ollama and LM Studio lists pass through the same non-chat id filter, so embedding models are hidden there too.

Provider catalogs can still be stale: a listed model may answer 404, 429, 503 or 402 when called, or a local server may list a model its backend cannot load. The timeout and fallback route handles those at request time. A running local server that is actually broken (for example Ollama returning 500 for every model) still looks ready because readiness only checks that `/models` answers; the request error falls through to the next route entry. Run `npm run test:models` to probe every offered chat model; the report counts usable chat replies separately from raw HTTP 200 responses. See [`reports/model-audit.md`](../reports/model-audit.md).

## Models that never answer

A provider can list a model that does not reply. For NVIDIA, Conduit sends each chat model one tiny request, at most every few hours, and remembers the result in `~/.conduit/health.json`. The model menu shows which ones answer and how fast. The others stay in the menu, but move to the back of your route until they work again. **Check again** repeats the test.
