// A tiny stand-in for an OpenAI-compatible API, so tests run offline and fast.
import http from 'node:http';

/**
 * script: array of replies, used in order. Each reply is
 *   { status: 429 }                       -> fail with that status
 *   { text: '...' }                       -> stream text
 *   { tool: { name, args } }              -> stream one native tool call
 */
export function fakeProvider(script) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.end(JSON.stringify({ data: [{ id: 'fake-model' }] })); return; }
      seen.push(JSON.parse(body || '{}'));
      const r = script.shift() || { text: '(script ran out)' };
      if (r.status) { res.writeHead(r.status); res.end('{"error":"limit"}'); return; }
      if (r.hang) return; // accept the request and never answer
      if (r.stall) { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(': keepalive\n\n'); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (delta) => res.write(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`);
      if (r.text) for (const piece of r.text.match(/.{1,7}/gs)) send({ content: piece });
      if (r.tool) {
        send({ tool_calls: [{ index: 0, id: 'c1', function: { name: r.tool.name, arguments: '' } }] });
        const a = JSON.stringify(r.tool.args);
        send({ tool_calls: [{ index: 0, function: { arguments: a.slice(0, 5) } }] });
        send({ tool_calls: [{ index: 0, function: { arguments: a.slice(5) } }] });
      }
      res.end('data: [DONE]\n\n');
    });
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${server.address().port}/v1`, seen, close: () => { server.closeAllConnections(); server.close(); } })));
}
