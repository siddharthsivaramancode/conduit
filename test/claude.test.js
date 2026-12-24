// Claude Code as a model in Conduit: chatting, asking first, carrying on, signing in, and testing everything.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cdt-claude-')), project = path.join(base, 'shop'), bin = path.join(base, 'bin'), log = path.join(base, 'seen.jsonl');
process.env.CONDUIT_HOME = path.join(base, 'home'); process.env.CLAUDE_CONFIG_DIR = path.join(base, 'claude'); process.env.CLAUDECODE = '1'; process.env.GROQ_API_KEY = 'gsk_this_must_not_leak_123'; process.env.CONDUIT_NO_BROWSER = '1';
for (const d of [project, bin, path.join(process.env.CLAUDE_CONFIG_DIR, 'projects', 'shop')]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(project, 'a.txt'), 'hello\n');
fs.writeFileSync(path.join(process.env.CLAUDE_CONFIG_DIR, 'projects', 'shop', 'old-1.jsonl'), JSON.stringify({ type: 'user', cwd: project, timestamp: new Date().toISOString(), message: { content: 'Paint the door' } }) + '\n');
// A stand-in that speaks Claude Code's stream format.
fs.writeFileSync(path.join(bin, 'claude.js'), `#!/usr/bin/env node
const fs=require('fs'),path=require('path'),a=process.argv.slice(2),o=(x)=>console.log(JSON.stringify(x)),cfg=path.join(process.env.CLAUDE_CONFIG_DIR,'.claude.json');
if(a[0]==='auth'){o({loggedIn:!fs.existsSync(${JSON.stringify(path.join(base, 'signed-out'))}),email:'me@private.example',orgName:'Secret Org',subscriptionType:'pro'});process.exit()}
if(a[0]==='mcp'){fs.writeFileSync(cfg,JSON.stringify({mcpServers:{conduit:{command:a[7]}}}));process.exit()}
const res=a[a.indexOf('--resume')+1],resumed=a.includes('--resume');let b='',waiting=null;
process.stdin.on('data',d=>{b+=d;let i;while((i=b.indexOf('\\n'))>=0){const j=JSON.parse(b.slice(0,i));b=b.slice(i+1);on(j)}}).on('end',()=>process.exit());
const end=(t,more)=>{o({type:'result',subtype:'success',is_error:false,result:t,session_id:'s1',usage:{input_tokens:5,output_tokens:2},...more})};
const say=(t)=>{o({type:'stream_event',event:{type:'content_block_start',content_block:{type:'text'}}});for(const c of t.match(/.{1,4}/g))o({type:'stream_event',event:{type:'content_block_delta',delta:{type:'text_delta',text:c}}})};
function on(j){
 if(j.type==='control_response'){const r=j.response.response;o({type:'user',message:{content:[{type:'tool_result',tool_use_id:'t1',is_error:r.behavior!=='allow',content:r.behavior}]}});say('It was '+r.behavior);return end('It was '+r.behavior)}
 if(j.type==='control_request'){const m=(value,displayName,description,x)=>({value,displayName,description,supportedEffortLevels:['low','high','silly'],...x});return o({type:'control_response',response:{subtype:'success',request_id:j.request_id,response:{account:{email:'me@private.example'},models:[m('default','Default (recommended)','Opus 5.5 \u00b7 For everything'),m('opus','Opus 5.5','For complex work'),m('claude-old-1','Old 1','Before',{overflow:true,supportedEffortLevels:undefined}),m('--bad flag','Bad','')]}}})}
 const t=j.message.content;fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({args:a,text:t,key:process.env.GROQ_API_KEY||'',nested:process.env.CLAUDECODE||''})+'\\n');
 if(resumed&&res==='lost'){console.error('No conversation found with session ID: lost');process.exit(1)}
 if(t.includes('LOGIN'))return end('Not logged in \\u00b7 Please run /login',{is_error:true});
 if(t.includes('CREDITS'))return end('Fable 5 requires usage credits. Switch to another model, or manage usage credits',{is_error:true});
 if(t.includes('LIMIT'))return end('You have hit your usage limit',{is_error:true});
 if(t.includes('HANG'))return;
 if(t.includes('EDIT')){const input={file_path:path.join(process.cwd(),'a.txt'),old_string:'hello',new_string:'bye'};o({type:'assistant',message:{content:[{type:'tool_use',id:'t1',name:'Edit',input}]}});return o({type:'control_request',request_id:'r1',request:{subtype:'can_use_tool',tool_name:'Edit',input,tool_use_id:'t1'}})}
 o({type:'assistant',parent_tool_use_id:'x',message:{content:[{type:'tool_use',id:'hidden',name:'Read',input:{}}]}});console.log('not json');say('ready now');end('ready now')}
`);
if (process.platform === 'win32') fs.writeFileSync(path.join(bin, 'claude.cmd'), '@"%~dp0\\claude.js" %*\r\n');
else { fs.copyFileSync(path.join(bin, 'claude.js'), path.join(bin, 'claude')); fs.chmodSync(path.join(bin, 'claude'), 0o755); }
process.env.PATH = bin + path.delimiter + process.env.PATH;

const { Agent, bestRoute } = await import('../src/agent.js');
const { loadSession } = await import('../src/config.js');
const { byId, PROVIDERS } = await import('../src/providers.js');
const { startApp } = await import('../src/server.js');
const { fakeProvider } = await import('./fake.js');
for (const p of PROVIDERS) if (p.engine !== 'claude') { p.baseURL = 'http://127.0.0.1:9/v1'; if (p.engine) p.engine = 'none'; }
const spare = await fakeProvider([{ text: 'from the spare' }]);
Object.assign(byId('nvidia'), { baseURL: spare.url, keyless: true, onlyChat: undefined, probe: false });
const R = { provider: 'claude', model: 'default' }, seen = () => fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const run = async (a, text) => { const ev = []; for (const e of ['text', 'tool', 'tool_done', 'switch', 'error']) a.on(e, (d) => ev.push([e, d])); await a.send(text); a.removeAllListeners(); return ev; };
const agent = (more = {}) => new Agent({ cwd: project, cfg: {}, route: [R], mode: 'ask', ...more });

test('a chat with Claude streams, keeps its memory, and hides keys from it', async () => {
  const a = agent(), ev = await run(a, 'hi');
  assert.equal(ev.filter((e) => e[0] === 'text').map((e) => e[1]).join(''), 'ready now'); assert.equal(ev.some((e) => e[0] === 'tool'), false);
  assert.equal(a.messages.at(-1).content, 'ready now');
  await run(a, 'again');
  const [one, two] = seen(); assert.equal(one.key + one.nested, ''); assert.equal(one.args.includes('--resume'), false);
  assert.equal(two.args[two.args.indexOf('--resume') + 1], 's1'); assert.equal(two.text, 'again');
  assert.equal(one.args[one.args.indexOf('--setting-sources') + 1], 'user'); assert.ok(one.args.includes('--strict-mcp-config'));
  // Reopened after a restart, it still carries on.
  const b = agent({ session: loadSession(a.id) }); await run(b, 'third'); assert.equal(seen().at(-1).args.includes('s1'), true); assert.equal(seen().at(-1).text, 'third');
});

test('an edit waits for the user, and plan mode has no tool that changes anything', async () => {
  for (const [say, want] of [['yes', 'allow'], ['no', 'deny']]) {
    const a = agent(); let asked; a.on('permission', (p) => { asked = p; a.answer(p.id, say); });
    const ev = []; a.on('tool_done', (d) => ev.push(d)); await a.send('EDIT');
    assert.equal(asked.tool, 'edit_file'); assert.equal(asked.args.new_string, 'bye'); assert.equal(asked.target, 'a.txt'); assert.equal(a.messages.at(-1).content, 'It was ' + want); assert.equal(ev[0].ok, say === 'yes');
  }
  await run(agent({ mode: 'plan' }), 'hi'); const args = seen().at(-1).args; assert.equal(args[args.indexOf('--tools') + 1], 'Read,Grep,Glob');
});

test('signed out, at its limit or a lost session: a clear message, the next model, or a fresh start', async () => {
  assert.match((await run(agent(), 'LOGIN')).at(-1)[1].message, /not signed in.*run "claude"/s);
  const a = agent({ route: [R, { provider: 'nvidia', model: 'fake-model' }] }), ev = await run(a, 'LIMIT');
  assert.equal(ev.find((e) => e[0] === 'switch')[1].to.provider, 'nvidia'); assert.equal(a.messages.at(-1).content, 'from the spare');
  const f = await run(agent({ route: [R, { provider: 'nvidia', model: 'fake-model' }] }), 'CREDITS'); assert.match(f.find((e) => e[0] === 'switch')[1].reason, /paid usage credits/);
  const b = agent(); b.messages.push({ role: 'user', content: 'the door is red' }, { role: 'assistant', content: 'ok' }); b.engineSession = { claude: 'lost' }; b.engineSeen = { claude: 2 };
  await run(b, 'next'); assert.equal(b.messages.at(-1).content, 'ready now'); assert.match(seen().at(-1).text, /door is red/);
});

test('stopping Claude ends the turn', async () => {
  const a = agent(); setTimeout(() => a.abort(), 900); let d; a.on('done', (x) => { d = x; }); await a.send('HANG'); assert.equal(d.aborted, true); assert.equal(a.busy, false);
});

test('Claude is never put on a route by itself', async () => { assert.equal((await bestRoute({})).some((r) => r.provider === 'claude'), false); });

const app = await startApp({ cwd: project, open: false, quiet: true });
after(() => { app.close(); spare.close(); });
const call = async (p, body) => { const r = await fetch(`http://127.0.0.1:${app.port}${p}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-conduit-token': app.token }, body: body && JSON.stringify(body) }); const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; };

test('connecting shows its chats and links the board, without passing on the account', async () => {
  const st = await call('/api/claude'); assert.deepEqual([st.installed, st.signedIn, st.plan, st.board, st.chats], [true, true, 'pro', false, false]); assert.doesNotMatch(JSON.stringify(st), /private|Secret/);
  await assert.rejects(call('/api/claude/continue', { id: 'claude-old-1' }), /gone/);
  const on = await call('/api/claude/connect', {}); assert.deepEqual([on.board, on.chats], [true, true]);
  assert.ok((await call('/api/brain')).chats.some((c) => c.id === 'claude-old-1'));
});

test('a transcript that grew is read from where it stopped, once, even when asked twice at the same time', async () => {
  const f = path.join(process.env.CLAUDE_CONFIG_DIR, 'projects', 'shop', 'grow-1.jsonl'), line = (t) => JSON.stringify({ type: 'user', cwd: project, timestamp: new Date().toISOString(), message: { content: t } });
  fs.writeFileSync(f, line('one') + '\n' + line('two').slice(0, 30)); const turns = async () => (await call('/api/brain')).chats.find((c) => c.id === 'claude-grow-1').turns;
  assert.equal(await turns(), 1);
  fs.appendFileSync(f, line('two').slice(30) + '\n' + line('é three') + '\n');
  assert.deepEqual(await Promise.all([turns(), turns()]), [3, 3]);
});

test('an old Claude chat carries on inside Conduit as a copy', async () => {
  const { id } = await call('/api/claude/continue', { id: 'claude-old-1' });
  await call('/api/chat/send', { id, text: 'and the window' });
  for (let i = 0; i < 100 && (await call('/api/chat/history', { id })).busy; i++) await new Promise((r) => setTimeout(r, 50));
  const s = seen().at(-1); assert.equal(s.text, 'and the window'); assert.ok(s.args.includes('old-1') && s.args.includes('--fork-session'));
  await assert.rejects(call('/api/claude/continue', { id: 'claude-../x' }), /gone/);
});

test('the menu shows the models of the plan, and the picked model and effort reach Claude', async () => {
  const cat = await call('/api/catalog'), g = cat.groups.find((x) => x.id === 'claude'); assert.doesNotMatch(JSON.stringify(cat), /private/);
  assert.deepEqual(g.models, ['default', 'opus', 'claude-old-1']); assert.deepEqual(g.info.opus, { id: 'opus', name: 'Opus 5.5', note: 'For complex work', old: false, efforts: ['low', 'high'] });
  assert.equal(g.info.default.note, 'Your usual model, Opus 5.5'); assert.deepEqual([g.info['claude-old-1'].old, g.info['claude-old-1'].efforts], [true, []]);
  const c = await call('/api/chat/new', { route: [{ provider: 'claude', model: 'opus', effort: 'high' }] }); assert.equal(c.route[0].effort, 'high');
  const said = async (text) => { await call('/api/chat/send', { id: c.id, text }); for (let i = 0; i < 100 && (await call('/api/chat/history', { id: c.id })).busy; i++) await new Promise((r) => setTimeout(r, 50)); return seen().at(-1).args; };
  let a = await said('one'); assert.equal(a[a.indexOf('--model') + 1], 'opus'); assert.equal(a[a.indexOf('--effort') + 1], 'high');
  const r = await call('/api/chat/route', { id: c.id, route: [{ provider: 'claude', model: 'claude-old-1', effort: '--dangerously-skip-permissions' }] }); assert.equal(r.route[0].effort, undefined);
  a = await said('two'); assert.equal(a[a.indexOf('--model') + 1], 'claude-old-1'); assert.equal(a.includes('--effort'), false); assert.ok(a.includes('--resume'));
});

test('a refused key does not replace the one that worked', async () => {
  const { loadConfig, saveConfig } = await import('../src/config.js'), saved = () => loadConfig().keys?.openrouter;
  saveConfig({ ...loadConfig(), keys: { openrouter: 'the-old-one' } });
  // Its model list is open to everyone, so only the chat address can tell a wrong key.
  const http = await import('node:http'), srv = http.createServer((q, r) => { const bad = q.method === 'POST' && q.headers.authorization !== 'Bearer a-good-one'; r.writeHead(q.method === 'GET' ? 200 : bad ? 401 : 404, { 'content-type': 'application/json' }); r.end('{"data":[]}'); });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); byId('openrouter').baseURL = `http://127.0.0.1:${srv.address().port}`;
  try {
  await assert.rejects(call('/api/key', { provider: 'openrouter', key: 'a-wrong-one' }), /refused/); assert.equal(saved(), 'the-old-one');
  await call('/api/key', { provider: 'openrouter', key: 'a-good-one' }); assert.equal(saved(), 'a-good-one');
  } finally { srv.closeAllConnections(); srv.close(); } byId('openrouter').baseURL = 'http://127.0.0.1:9/v1';
});

test('testing everything reports each part, and a refused test never saves anything', async () => {
  const { items } = await call('/api/test'), ids = items.map((x) => x.id);
  for (const id of ['model:claude/haiku', 'files', 'git', 'terminal']) assert.ok(ids.includes(id), id);
  assert.equal((await call('/api/test', { id: 'model:claude/haiku' })).ok, true); assert.ok(seen().at(-1).args.includes('--no-session-persistence'));
  assert.match((await call('/api/test', { id: 'files' })).note, /1 files? read/); assert.equal((await call('/api/test', { id: 'git' })).ok, null); assert.equal((await call('/api/test', { id: 'terminal' })).ok, true);
  await assert.rejects(call('/api/test', { id: 'model:groq/../../x' }), /Unknown/);
});
