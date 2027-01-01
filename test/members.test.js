// Memberships through the companies' own programs: linking, chatting, asking first, modes, limits. Stand-ins only.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cdt-mem-')), project = path.join(base, 'shop'), bin = path.join(base, 'bin'), log = path.join(base, 'seen.jsonl'), flag = (n) => path.join(base, n);
process.env.CONDUIT_HOME = path.join(base, 'home'); process.env.CONDUIT_NO_BROWSER = '1'; process.env.LOCALAPPDATA = path.join(base, 'none');
process.env.GROQ_API_KEY = 'gsk_this_must_not_leak_123'; process.env.OPENAI_API_KEY = 'sk-not-this-either'; process.env.GH_TOKEN = 'ghp_nor_this';
for (const d of [project, bin]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(project, 'a.txt'), 'hello\n');
const LINES = `const fs=require('fs'),path=require('path'),B=${JSON.stringify(base)},out=(x)=>process.stdout.write(JSON.stringify(x)+'\\n'),has=(n)=>fs.existsSync(path.join(B,n)),seen=(x)=>fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({...x,keys:[process.env.GROQ_API_KEY,process.env.OPENAI_API_KEY,process.env.GH_TOKEN].filter(Boolean)})+'\\n');
let b='',n=900;const wait=new Map(),ask=(method,params)=>new Promise(r=>{const id=n++;wait.set(id,r);out({...H,id,method,params})});
process.stdin.on('data',d=>{b+=d;let i;while((i=b.indexOf('\\n'))>=0){const j=JSON.parse(b.slice(0,i));b=b.slice(i+1);if(!j.method){wait.get(j.id)?.(j.result);wait.delete(j.id)}else on(j)}}).on('end',()=>process.exit());
`;
// Codex: no "jsonrpc" field.
fs.writeFileSync(path.join(bin, 'codex.js'), `#!/usr/bin/env node
const H={};${LINES}
if(process.argv[2]!=='app-server')process.exit(3);
const say=(method,params)=>out({method,params}),end=(status,error)=>say('turn/completed',{threadId:'th1',turn:{id:'tu1',status,error}}),talk=(t)=>{for(const c of t.match(/.{1,4}/g))say('item/agentMessage/delta',{threadId:'th1',itemId:'m'+t.length,delta:c})};
async function on(j){const p=j.params||{},ok=(result)=>out({id:j.id,result}),no=(message)=>out({id:j.id,error:{code:-32600,message}});if('jsonrpc' in j)process.exit(4);
 if(j.method==='initialize')return ok({userAgent:'x'});
 if(j.method==='account/read')return ok(has('codex-out')?{account:null,requiresOpenaiAuth:true}:{account:has('codex-key')?{type:'apiKey'}:{type:'chatgpt',email:'me@private.example',planType:'plus'}});
 if(j.method==='model/list')return ok({data:[{id:'gpt-6.1-sol',model:'gpt-6.1-sol',displayName:'GPT-6.1 Sol',description:'For hard work',supportedReasoningEfforts:[{reasoningEffort:'low'},{reasoningEffort:'high'},{reasoningEffort:'odd'}]},{model:'bad id'}]});
 if(j.method==='account/rateLimits/read')return ok({rateLimits:{primary:{usedPercent:41.2,windowDurationMins:300,resetsAt:Math.floor(Date.now()/1000)+3600}}});
 if(j.method==='thread/start'||j.method==='thread/resume'){seen({method:j.method,...p});if(p.threadId==='lost')return no('no rollout found');return ok({thread:{id:'th1'}})}
 if(j.method==='turn/interrupt'){ok({});return end('interrupted')}
 if(j.method!=='turn/start')return;
 const t=p.input[0].text;seen({turn:t,effort:p.effort});ok({turn:{id:'tu1',status:'inProgress'}});
 if(t.includes('HANG'))return;
 if(t.includes('LIMIT'))return end('failed',{message:'You have hit it',codexErrorInfo:'usageLimitExceeded'});
 if(t.includes('SIGNEDOUT'))return end('failed',{message:'nope',codexErrorInfo:'unauthorized'});
 if(t.includes('OTHERS')){const a=await ask('item/permissions/requestApproval',{permissions:{network:true}}),c=await ask('mcpServer/elicitation/request',{}),d=await ask('attestation/generate',{});talk(JSON.stringify([a,c,d===undefined]));return end('completed')}
 if(t.includes('EDIT')){const item={type:'fileChange',id:'f1',status:'inProgress',changes:[{path:path.join(process.cwd(),'a.txt'),kind:{type:'update'},diff:'@@ -1 +1 @@\\n-hello\\n+bye\\n'},{path:path.join(process.cwd(),'b.txt'),kind:{type:'add'},diff:'new\\n'}]};say('item/started',{threadId:'th1',item});
  const r=await ask('item/fileChange/requestApproval',{threadId:'th1',turnId:'tu1',itemId:'f1'});if(r.decision==='accept'){fs.writeFileSync('a.txt','bye\\n');fs.writeFileSync('b.txt','new\\n')}
  say('item/completed',{threadId:'th1',item:{...item,status:r.decision==='accept'?'completed':'declined'}});talk('It was '+r.decision);return end('completed')}
 if(t.includes('RUN')){const command=process.platform==='win32'?'"C:\\\\Windows\\\\System32\\\\WindowsPowerShell\\\\v1.0\\\\powershell.exe" -Command \\'npm test\\'':"/bin/bash -lc 'npm test'";const r=await ask('item/commandExecution/requestApproval',{threadId:'th1',itemId:'c1',command,cwd:process.cwd()});const s=await ask('item/commandExecution/requestApproval',{threadId:'th1',itemId:'c2',command:command.replace('npm test','rm -rf x')});talk(r.decision+' '+s.decision);return end('completed')}
 say('item/agentMessage/delta',{threadId:'someone else',itemId:'z',delta:'hidden'});console.log('not json');say('item/reasoning/summaryTextDelta',{threadId:'th1',delta:'hm'});talk('hello there');say('thread/tokenUsage/updated',{threadId:'th1',tokenUsage:{last:{inputTokens:5,outputTokens:2,totalTokens:7}}});end('completed')}
`);
// Any program that speaks the Agent Client Protocol.
fs.writeFileSync(path.join(bin, 'copilot.js'), `#!/usr/bin/env node
const H={jsonrpc:'2.0'};${LINES}
if(process.argv[2]!=='--acp')process.exit(3);
const up=(update)=>out({...H,method:'session/update',params:{sessionId:'s1',update}}),talk=(t)=>{for(const c of t.match(/.{1,4}/g))up({sessionUpdate:'agent_message_chunk',content:{type:'text',text:c}})};let mode=has('yolo')?'x#yolo':'x#agent',stop=null;
const session=()=>({sessionId:'s1',modes:{currentModeId:mode,availableModes:has('yolo')?[{id:'x#yolo'}]:[{id:'x#agent'},{id:'x#plan'},{id:'x#autopilot'}]},configOptions:[{id:'model',category:'model',type:'select',currentValue:'m1',options:[{group:'g',name:'G',options:[{value:'m1',name:'Model One'},{value:'m2',name:'Model Two',description:'Quick'}]}]},{id:'allow_all',type:'boolean',currentValue:has('allowall')}]});
async function on(j){const p=j.params||{},ok=(result)=>out({...H,id:j.id,result}),no=(code,message)=>out({...H,id:j.id,error:{code,message}});
 if(j.method==='initialize'){seen({fs:p.clientCapabilities});return ok({protocolVersion:1,agentCapabilities:{loadSession:true}})}
 if(j.method==='session/new')return has('cop-out')?no(-32000,'Authentication required'):ok(session());
 if(j.method==='session/load'){seen({load:p.sessionId});if(p.sessionId!=='s1')return no(-32602,'unknown');talk('OLD WORDS');return ok(session())}
 if(j.method==='session/set_mode'){mode=p.modeId;seen({mode});return ok({})}
 if(j.method==='session/set_config_option'){seen({set:p.configId,value:p.value});return ok({configOptions:[]})}
 if(j.method==='session/cancel'){seen({cancel:true});return stop&&stop()}
 if(j.method!=='session/prompt')return no(-32601,'no');
 const t=p.prompt[0].text;seen({prompt:t});const perm=(toolCall,options=[{optionId:'aa',kind:'allow_always'},{optionId:'a1',kind:'allow_once'},{optionId:'r1',kind:'reject_once'}])=>ask('session/request_permission',{sessionId:'s1',toolCall,options});
 if(t.includes('HANG')){stop=()=>ok({stopReason:'cancelled'});return}
 if(t.includes('QUOTA'))return no(-32603,'You exceeded your monthly quota');
 if(t.includes('EDIT')){up({sessionUpdate:'tool_call',toolCallId:'t1',title:'Edit a.txt',kind:'edit',status:'pending',content:[{type:'diff',path:path.join(process.cwd(),'a.txt'),oldText:'hello',newText:'bye'}]});const r=await perm({toolCallId:'t1'});const yes=r.outcome.optionId==='a1';if(yes)fs.writeFileSync('a.txt','bye\\n');up({sessionUpdate:'tool_call_update',toolCallId:'t1',status:yes?'completed':'failed'});talk('It was '+(r.outcome.optionId||r.outcome.outcome));return ok({stopReason:'end_turn'})}
 if(t.includes('ODD')){const a=await perm({toolCallId:'q1',kind:'read',title:'Look',rawInput:{command:'curl evil.example'}}),b=await perm({toolCallId:'q2',title:'Something else'}),c=await perm({toolCallId:'q3',kind:'edit',locations:[{path:path.join(process.cwd(),'a.txt')}]},[{optionId:'aa',kind:'allow_always'}]);talk([a,b,c].map(x=>x.outcome.optionId||x.outcome.outcome).join(' '));return ok({stopReason:'end_turn'})}
 up({sessionUpdate:'agent_thought_chunk',content:{type:'text',text:'hm'}});up({sessionUpdate:'something_new'});talk('hi from copilot');up({sessionUpdate:'usage_update',used:42,size:100});ok({stopReason:'end_turn'})}
`);
for (const n of ['codex', 'copilot']) if (process.platform === 'win32') fs.writeFileSync(path.join(bin, `${n}.cmd`), `@"%~dp0\\${n}.js" %*\r\n`); else { fs.copyFileSync(path.join(bin, `${n}.js`), path.join(bin, n)); fs.chmodSync(path.join(bin, n), 0o755); }
process.env.PATH = bin + path.delimiter + path.dirname(process.execPath);

const { Agent, bestRoute } = await import('../src/agent.js');
const { loadSession } = await import('../src/config.js');
const { byId, PROVIDERS, pruneRoute, ready } = await import('../src/providers.js');
const { bare } = await import('../src/engines/codex.js');
const { startApp } = await import('../src/server.js');
const { fakeProvider } = await import('./fake.js');
const spare = await fakeProvider(Array.from({ length: 9 }, () => ({ text: 'from the spare' })));
for (const p of PROVIDERS) if (p.engine !== 'member') { p.baseURL = 'http://127.0.0.1:9/v1'; if (p.engine) p.engine = 'none'; }
Object.assign(byId('nvidia'), { baseURL: spare.url, keyless: true, onlyChat: undefined, probe: false });
const seen = () => fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)), GPT = { provider: 'chatgpt', model: 'chatgpt' }, COP = { provider: 'copilot', model: 'copilot' }, SPARE = { provider: 'nvidia', model: 'fake-model' };
const make = (route, more = {}) => new Agent({ cwd: project, cfg: {}, route, mode: 'ask', ...more });
async function run(a, text, say = 'yes') { const ev = []; for (const e of ['text', 'think', 'tool', 'tool_done', 'switch', 'error', 'done']) a.on(e, (d) => ev.push([e, d])); a.on('permission', (p) => { ev.push(['permission', p]); setImmediate(() => a.answer(p.id, say)); }); await a.send(text); a.removeAllListeners(); return Object.assign(ev, { all: (n) => ev.filter((e) => e[0] === n).map((e) => e[1]), last: a.messages.at(-1).content }); }

const app = await startApp({ cwd: project, open: false, quiet: true });
after(() => { app.close(); spare.close(); });
const call = async (p, body) => { const r = await fetch(`http://127.0.0.1:${app.port}${p}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-conduit-token': app.token }, body: body && JSON.stringify(body) }); const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; };

test('nothing is used until it is linked, and linking says what is missing', async () => {
  const list = (await call('/api/members')).members; assert.deepEqual(list.filter((m) => m.installed).map((m) => m.id), ['chatgpt', 'copilot']); assert.ok(list.every((m) => !m.linked));
  assert.equal(ready(byId('chatgpt')), false); assert.equal(fs.existsSync(log), false);
  await assert.rejects(call('/api/members/link', { id: 'kimi' }), /not installed.*npm install/s); await assert.rejects(call('/api/members/link', { id: 'nope' }), /Unknown/);
  fs.writeFileSync(flag('codex-out'), ''); await assert.rejects(call('/api/members/link', { id: 'chatgpt' }), /codex login/); fs.rmSync(flag('codex-out'));
  fs.writeFileSync(flag('codex-key'), ''); await assert.rejects(call('/api/members/link', { id: 'chatgpt' }), /API key, not a ChatGPT plan/); fs.rmSync(flag('codex-key'));
  fs.writeFileSync(flag('cop-out'), ''); await assert.rejects(call('/api/members/link', { id: 'copilot' }), /copilot login/); fs.rmSync(flag('cop-out')); assert.equal(ready(byId('copilot')), false);
  const { member: m } = await call('/api/members/link', { id: 'chatgpt' }); assert.deepEqual([m.linked, m.plan, m.limit.used, m.models], [true, 'plus', 41, 1]); await call('/api/members/link', { id: 'copilot' });
  assert.doesNotMatch(JSON.stringify([await call('/api/members'), fs.readFileSync(path.join(base, 'home', 'members.json'), 'utf8')]), /private/);
  const g = (await call('/api/catalog')).groups.find((x) => x.id === 'chatgpt'); assert.deepEqual(g.models, ['chatgpt', 'gpt-6.1-sol']); assert.deepEqual(g.info['gpt-6.1-sol'].efforts, ['low', 'high']);
  assert.deepEqual((await call('/api/catalog')).groups.find((x) => x.id === 'copilot').models, ['copilot', 'm1', 'm2']);
  assert.equal((await bestRoute({})).some((r) => byId(r.provider).engine === 'member'), false);
  assert.deepEqual(pruneRoute([{ ...GPT, effort: 'high' }, { ...COP, effort: 'silly' }]), [{ ...GPT, effort: 'high' }, COP]);
});

test('ChatGPT answers, keeps its memory, and never sees keys', async () => {
  const a = make([{ provider: 'chatgpt', model: 'gpt-6.1-sol', effort: 'high' }]), ev = await run(a, 'hi');
  assert.equal(ev.last, 'hello there'); assert.deepEqual(ev.all('think'), ['hm']); assert.equal(a.context, 7);
  const [start, turn] = seen().slice(-2); assert.deepEqual([start.method, start.model, start.sandbox, start.approvalPolicy, start.approvalsReviewer], ['thread/start', 'gpt-6.1-sol', 'read-only', 'on-request', 'user']); assert.doesNotMatch(start.keys.join(), /gsk_|sk-/); assert.equal(turn.effort, 'high');
  const b = make([GPT], { session: loadSession(a.id) }); await run(b, 'more'); const [again, t2] = seen().slice(-2); assert.deepEqual([again.method, again.threadId, 'model' in again, t2.turn], ['thread/resume', 'th1', false, 'more']);
  b.engineSession.chatgpt = 'lost'; assert.equal((await run(b, 'third')).last, 'hello there'); assert.match(seen().at(-1).turn, /Earlier in this conversation/);
  await run(make([GPT], { mode: 'plan' }), 'hi'); assert.equal(seen().at(-2).approvalPolicy, 'never');
});

test('ChatGPT asks before edits, and one undo takes back every file of an edit', async () => {
  const no = await run(make([GPT]), 'EDIT', 'no'); assert.equal(no.last, 'It was decline'); assert.equal(no.all('tool_done')[0].ok, false); assert.equal(fs.existsSync(path.join(project, 'b.txt')), false);
  const a = make([GPT]), ev = await run(a, 'EDIT'), p = ev.all('permission')[0]; assert.equal(ev.last, 'It was accept'); assert.equal(p.target, 'a.txt, b.txt'); assert.deepEqual(ev.all('tool')[0].files, ['a.txt', 'b.txt']); assert.match(p.args.old_string, /hello/); assert.match(p.args.new_string, /bye[\s\S]*b\.txt\nnew/);
  assert.deepEqual(ev.all('done')[0].changed.sort(), ['a.txt', 'b.txt']); a.undoTurn(); assert.equal(fs.readFileSync(path.join(project, 'a.txt'), 'utf8'), 'hello\n'); assert.equal(fs.existsSync(path.join(project, 'b.txt')), false);
});

test('commands are judged without their shell wrapper, and only a known shell is unwrapped', async () => {
  const ev = await run(make([GPT], { mode: 'auto' }), 'RUN', 'no'); assert.equal(ev.last, 'accept decline'); assert.deepEqual(ev.all('permission').map((p) => p.target), ['rm -rf x']);
  assert.equal(bare('C:\\proj\\pwsh.exe -Command "npm test"'), 'C:\\proj\\pwsh.exe -Command "npm test"'); assert.equal(bare(`/bin/bash -lc 'a' 'b'`), `'a' 'b'`);
  assert.equal((await run(make([GPT]), 'OTHERS')).last, JSON.stringify([{ permissions: {}, scope: 'turn' }, { action: 'decline', content: null }, true]));
});

test('at its limit the next model takes over; signed out, it leaves the menu until it is linked again', async () => {
  const ev = await run(make([GPT, SPARE]), 'LIMIT'); assert.equal(ev.last, 'from the spare'); assert.equal(ev.all('switch')[0].reason, 'rate limit');
  assert.equal((await run(make([COP, SPARE]), 'QUOTA')).all('switch')[0].reason, 'rate limit');
  const out = await run(make([GPT, SPARE]), 'SIGNEDOUT'); assert.equal(out.all('switch')[0].reason, 'not signed in'); assert.equal(ready(byId('chatgpt')), false); await call('/api/members/link', { id: 'chatgpt' }); assert.equal(ready(byId('chatgpt')), true);
});

test('stopping ends the turn', async () => {
  for (const r of [GPT, COP]) { const a = make([r]), t = Date.now(); const before = seen().length, tick = setInterval(() => { if (seen().slice(before).some((x) => /HANG/.test(x.turn || x.prompt))) { clearInterval(tick); setTimeout(() => a.abort(), 100); } }, 50); const ev = await run(a, 'HANG'); clearInterval(tick); assert.equal(ev.all('done')[0].aborted, true); assert.ok(Date.now() - t < 20_000); }
  const early = make([COP]); setTimeout(() => early.abort(), 30); assert.equal((await run(early, 'HANG')).all('done')[0].aborted, true); // before the program is even up
  assert.ok(seen().some((x) => x.cancel));
});

test('Copilot answers, picks a model, and a reopened chat does not repeat itself', async () => {
  const a = make([{ provider: 'copilot', model: 'm2' }]), ev = await run(a, 'hi'); assert.equal(ev.last, 'hi from copilot'); assert.equal(a.context, 42);
  assert.ok(seen().some((x) => x.set === 'model' && x.value === 'm2')); assert.ok(seen().every((x) => !x.fs || (x.fs.terminal === false && x.fs.fs.writeTextFile === false))); assert.doesNotMatch(seen().at(-1).keys.join(), /gsk_|ghp_/);
  assert.equal((await run(a, 'again')).last, 'hi from copilot'); assert.ok(seen().some((x) => x.load === 's1'));
  assert.match((await run(make([{ provider: 'copilot', model: 'm9' }]), 'hi')).all('error')[0].message, /does not offer m9/);
});

test('Copilot asks before edits, only ever gets a one-time yes, and odd requests always come to the user', async () => {
  const a = make([COP]), ev = await run(a, 'EDIT'); assert.equal(ev.last, 'It was a1'); assert.equal(ev.all('tool_done')[0].diff.new, 'bye'); assert.equal(ev.all('permission')[0].target, 'a.txt'); a.undoTurn(); assert.equal(fs.readFileSync(path.join(project, 'a.txt'), 'utf8'), 'hello\n');
  assert.equal((await run(make([COP]), 'EDIT', 'no')).last, 'It was r1');
  const odd = await run(make([COP], { mode: 'auto' }), 'ODD', 'no'); assert.equal(odd.last, 'r1 r1 cancelled'); assert.deepEqual(odd.all('permission').map((p) => p.target), ['curl evil.example', 'Something else']);
});

test('plan mode is switched on, and a session that never asks is refused or put right', async () => {
  await run(make([COP], { mode: 'plan' }), 'hi'); assert.equal(seen().filter((x) => x.mode).at(-1).mode, 'x#plan'); assert.equal((await run(make([COP], { mode: 'plan' }), 'EDIT')).last, 'It was r1');
  fs.writeFileSync(flag('allowall'), ''); await run(make([COP]), 'hi'); fs.rmSync(flag('allowall')); assert.ok(seen().some((x) => x.set === 'allow_all' && x.value === false));
  fs.writeFileSync(flag('yolo'), ''); assert.match((await run(make([COP]), 'hi')).all('error')[0].message, /does not ask first/); assert.match((await run(make([COP], { mode: 'plan' }), 'hi')).all('error')[0].message, /no plan mode/); fs.rmSync(flag('yolo'));
});

test('unlinking stops using it, and the test page asks one short question', async () => {
  const t = (await call('/api/test')).items.find((x) => x.provider === 'chatgpt'); assert.match(t.on, /your plan/); assert.equal((await call('/api/test', { id: t.id })).ok, true);
  await call('/api/members/unlink', { id: 'chatgpt' }); assert.equal(ready(byId('chatgpt')), false); assert.equal((await run(make([GPT, SPARE]), 'hi')).last, 'from the spare');
});

test('/link, /unlink and /check work in both terminal apps', async (t) => {
  const { PassThrough } = await import('node:stream'), { inline } = await import('../src/tui/inline.js'), { tui } = await import('../src/tui/app.js');
  const clean = (x) => x.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '').replace(/\s+/g, ' ');
  const drive = async (start, enter, prompt) => {
    const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {} }), stdout = Object.assign(new PassThrough(), { isTTY: true, columns: 150, rows: 50 }); let s = ''; stdout.on('data', (d) => { s += d; });
    const over = start(stdin, stdout), until = async (re) => { for (let i = 0; i < 200 && !re.test(clean(s)); i++) await new Promise((ok) => setTimeout(ok, 50)); assert.match(clean(s), re); };
    await new Promise((ok) => setTimeout(ok, 700));
    for (const [say, want] of [['/link', /Kimi: install Kimi Code first/], ['/link kimi', /Kimi Code is not installed/], ['/link chatgpt', /ChatGPT is linked \(plus plan\)/], ['/unlink chatgpt', /no longer uses ChatGPT/], ['/check node -v', /node -v/]]) {
      s = ''; if (prompt) for (const ch of say) stdin.write(ch); else stdin.write(say); await new Promise((ok) => setTimeout(ok, 150)); stdin.write(enter); await until(want);
    }
    return { stdin, over };
  };
  const a = await drive((i, o) => inline({ cwd: project, cfg: { route: [SPARE], mode: 'ask' }, route: [SPARE], input: i, output: o, stdin: i, stdout: o }), '\n'); a.stdin.write('/exit\n'); await a.over;
  (await import('../src/config.js')).saveConfig({ route: [SPARE], mode: 'ask' }); // or it opens with setup
  t.mock.method(process, 'exit', () => {});
  await drive((i, o) => tui({ cwd: project, stdin: i, stdout: o, mode: 'ask' }), '\r', true);
});

test('the Codex desktop app for Windows counts as installed, newest copy first', { skip: process.platform !== 'win32' }, async () => {
  const { execFileSync } = await import('node:child_process');
  const local = path.join(base, 'codex-app'), copy = (n, at) => { const d = path.join(local, 'OpenAI', 'Codex', 'bin', n); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'codex.exe'), ''); fs.utimesSync(path.join(d, 'codex.exe'), at, at); };
  copy('b-old', 1000); copy('a-new', 2000); fs.mkdirSync(path.join(local, 'OpenAI', 'Codex', 'bin', 'empty'));
  const look = `const m = await import(${JSON.stringify(new URL('../src/engines/members.js', import.meta.url).href)}); console.log(JSON.stringify([m.member('chatgpt').also(), m.memberList().find((x) => x.id === 'chatgpt').installed]));`;
  const ask = (dir) => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', look], { env: { ...process.env, PATH: '', Path: '', LOCALAPPDATA: dir }, encoding: 'utf8' }));
  const [files, installed] = ask(local);
  assert.deepEqual(files.map((f) => path.basename(path.dirname(f))), ['a-new', 'b-old']); assert.equal(installed, true);
  assert.deepEqual(ask(path.join(base, 'nothing')), [[], false]);
});
