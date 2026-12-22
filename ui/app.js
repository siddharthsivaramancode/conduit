// Conduit desktop app. Talks to the local server with the launch token; one live event stream for every chat.
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = window.esc;
  let token = sessionStorage.getItem('conduit.token') || '';
  if (/Electron/.test(navigator.userAgent)) document.documentElement.classList.add('electron');

  const ICON = {
    read: '<svg viewBox="0 0 20 20"><path d="M5 3h7l3 3v11H5z"/><path d="M12 3v3h3"/></svg>',
    edit: '<svg viewBox="0 0 20 20"><path d="M4 16l.6-3L13 4.6a1.4 1.4 0 0 1 2 0l.4.4a1.4 1.4 0 0 1 0 2L7 15.4z"/></svg>',
    write: '<svg viewBox="0 0 20 20"><path d="M5 3h7l3 3v11H5z"/><path d="M10 9v5M7.5 11.5h5"/></svg>',
    list: '<svg viewBox="0 0 20 20"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H8l1.5 1.5h6A1.5 1.5 0 0 1 17 8v6.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 14.5z"/></svg>',
    search: '<svg viewBox="0 0 20 20"><circle cx="9" cy="9" r="5"/><path d="M13 13l4 4"/></svg>',
    run: '<svg viewBox="0 0 20 20"><rect x="3" y="4" width="14" height="12" rx="2"/><path d="M6.5 8.5 9 10.5l-2.5 2M10.5 13h3"/></svg>',
    net: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7"/><path d="M3 10h14M10 3c2 2.2 2.8 4.6 2.8 7S12 14.8 10 17c-2-2.2-2.8-4.6-2.8-7S8 5.2 10 3z"/></svg>',
    task: '<svg viewBox="0 0 20 20"><circle cx="7" cy="7" r="2.5"/><circle cx="13.5" cy="13.5" r="2.5"/><path d="M8.8 8.8l2.9 2.9"/></svg>',
    chev: '<svg class="chev2" viewBox="0 0 20 20"><path d="M8 6l4 4-4 4"/></svg>',
    check: '<svg viewBox="0 0 20 20"><path d="M5 10.5l3.2 3L15 6.5"/></svg>',
    up: '<svg viewBox="0 0 20 20"><path d="M6 12l4-4 4 4"/></svg>',
    down: '<svg viewBox="0 0 20 20"><path d="M6 8l4 4 4-4"/></svg>',
    x: '<svg viewBox="0 0 20 20"><path d="M6 6l8 8M14 6l-8 8"/></svg>',
    swap: '<svg viewBox="0 0 20 20"><path d="M4 7h11l-3-3M16 13H5l3 3"/></svg>',
    shield: '<svg viewBox="0 0 20 20"><path d="M10 3l6 2.2v4.3c0 3.6-2.5 6.2-6 7.5-3.5-1.3-6-3.9-6-7.5V5.2z"/></svg>',
    file: '<svg viewBox="0 0 20 20"><path d="M5 3h7l3 3v11H5z"/><path d="M12 3v3h3"/></svg>',
    folder: '<svg viewBox="0 0 20 20"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H8l1.5 1.5h6A1.5 1.5 0 0 1 17 8v6.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 14.5z"/></svg>',
    arrow: '<svg viewBox="0 0 20 20"><path d="M6 14 14 6M7.5 6H14v6.5"/></svg>',
    explain: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7"/><path d="M12.8 7.2 11 11.2l-3.8 1.6L9 8.8z"/></svg>',
    bug: '<svg viewBox="0 0 20 20"><path d="M7 8a3 3 0 0 1 6 0v3.5a3 3 0 0 1-6 0z"/><path d="M7 11H4M16 11h-3M7.5 7 5 5.5M12.5 7 15 5.5M7.5 13.5 5 15M12.5 13.5 15 15M10 5v9"/></svg>',
    test: '<svg viewBox="0 0 20 20"><path d="M8 3h4M9 3v5l-4 6.5A2 2 0 0 0 6.8 17h6.4a2 2 0 0 0 1.8-2.5L11 8V3"/><path d="M7.2 12.5h5.6"/></svg>',
    review: '<svg viewBox="0 0 20 20"><path d="M10 3l6 2.2v4.3c0 3.6-2.5 6.2-6 7.5-3.5-1.3-6-3.9-6-7.5V5.2z"/><path d="M7.3 10l1.9 1.9 3.5-3.7"/></svg>',
  };
  const TOOL = {
    read_file: ['Read', 'read'], write_file: ['Write', 'write'], edit_file: ['Edit', 'edit'], list_dir: ['List', 'list'],
    glob: ['Find files', 'search'], grep: ['Search', 'search'], shell: ['Run', 'run'], web_fetch: ['Fetch', 'net'], web_search: ['Web search', 'net'],
    task: ['Helper', 'task'], todo: ['Plan', 'list'], todowrite: ['Plan', 'list'],
  };
  const MODES = {
    ask: ['Ask', 'Asks before it edits files or runs commands'],
    auto: ['Auto', 'Edits and runs commands without asking'],
    plan: ['Plan', 'Reads only, then writes a plan'],
  };

  const S = {
    st: null, chats: [], current: null, views: new Map(), catalog: null, catalogAt: 0,
    draft: { route: [], mode: 'ask' }, unread: new Set(), crew: new Map(),
    chatQuery: '', pv: 'files', termLog: '', termIdx: -1, histIdx: -1, histDraft: '', palHl: 0, palCmds: [], palShown: [],
  };

  // ---------- server ----------
  async function api(path, body) {
    const res = await fetch(path, body === undefined
      ? { headers: { 'x-conduit-token': token } }
      : { method: 'POST', headers: { 'x-conduit-token': token, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 3200);
  }

  // ---------- names ----------
  const shortModel = (m) => String(m || '').split('/').pop().replace(/:free$/, '').replace(/-free$/, '');
  const provName = (id) => S.st?.providers.find((p) => p.id === id)?.name || id;
  const wireOf = (id) => S.st?.providers.find((p) => p.id === id)?.wire || '#eeeeee';
  const routeKey = (r) => `${r.provider}/${r.model}`;
  /** The route as rows for the wiring diagram: which model is live, and which were skipped and why. */
  function wireRows(max = 5) {
    const v = S.current ? view(S.current) : null, route = routeOf();
    const live = v?.via && route.some((r) => routeKey(r) === routeKey(v.via)) ? routeKey(v.via) : route[0] && routeKey(route[0]);
    return route.slice(0, max).map((r) => ({ name: provName(r.provider), model: shortModel(r.model), wire: wireOf(r.provider), live: routeKey(r) === live, down: v?.down.get(routeKey(r)) || '' }));
  }
  const routeOf = () => (S.current ? view(S.current).route : S.draft.route) || [];
  const modeOf = () => (S.current ? view(S.current).mode : S.draft.mode) || 'ask';
  const fmtTokens = (n) => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k' : String(n));

  // ---------- chat views ----------
  function view(id) {
    let v = S.views.get(id);
    if (!v) {
      v = { id, el: h('div', 'thread'), turn: null, busy: false, route: [], mode: 'ask', title: 'New chat', tools: new Map(), loaded: false, usage: { prompt: 0, completion: 0 }, context: 0, via: null, down: new Map() };
      v.el.hidden = true;
      $('#threads').append(v.el);
      S.views.set(id, v);
    }
    return v;
  }

  /** Say which model is answering, in the colour of its wire. */
  function paintHead(root, r) {
    if (!r) return;
    $('.agent-mark', root).style.background = wireOf(r.provider);
    $('.agent-name', root).textContent = shortModel(r.model);
  }
  function newTurn(v) {
    const root = h('div', 'msg assistant');
    root.innerHTML = `<div class="turn-head"><span class="agent-mark"></span><span class="agent-name"></span></div>`;
    v.el.append(root);
    paintHead(root, v.via || v.route[0]);
    v.turn = { root, cur: null, started: Date.now(), working: null, text: '' };
    return v.turn;
  }

  function block(v, type) {
    const t = v.turn || newTurn(v);
    if (t.cur?.type === type) return t.cur;
    if (t.cur?.type === 'text') finishText(t.cur);
    let el;
    if (type === 'text') el = h('div', 'answer streaming');
    else if (type === 'think') { el = h('details', 'think'); el.innerHTML = `<summary>${ICON.chev}<span>Thinking</span></summary><div class="tbody"></div>`; }
    else el = h('div', 'tools');
    t.root.append(el);
    t.cur = { type, el, raw: '' };
    keepWorkingLast(v);
    return t.cur;
  }
  function finishText(b) { b.el.classList.remove('streaming'); b.el.innerHTML = window.md(b.raw); }

  function renderSoon(b) {
    if (b.pending) return;
    b.pending = requestAnimationFrame(() => { b.pending = 0; b.el.innerHTML = window.md(b.raw); stick(); });
  }

  function addText(v, d) {
    const b = block(v, 'text');
    b.raw += d; v.turn.text += d;
    renderSoon(b);
  }
  function addThink(v, d) {
    const b = block(v, 'think');
    b.raw += d;
    $('.tbody', b.el).textContent = b.raw;
    stick();
  }

  function toolRow(v, t) {
    const [verb, icon] = TOOL[t.name] || [t.name.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()), 'run'];
    const el = h('div', 'tool');
    el.innerHTML = `<button class="row" type="button"><span class="ic">${ICON[icon]}</span><span class="verb">${esc(verb)}</span><span class="what">${esc(t.target || '')}</span><span class="meta"><span class="spin"></span></span>${ICON.chev}</button><div class="detail" hidden></div>`;
    const rec = { el, t, out: '', done: null };
    $('.row', el).onclick = () => { el.classList.toggle('open'); const d = $('.detail', el); d.hidden = !d.hidden; if (!d.hidden) fillDetail(rec); };
    return rec;
  }
  function fillDetail(rec) {
    const d = $('.detail', rec.el);
    const diff = rec.done?.diff;
    if (diff) {
      const r = window.linediff.html(diff.old, diff.new);
      d.innerHTML = `<div class="diffbox"><div class="dh">${ICON.file}<span>${esc(diff.path || '')}</span><span class="plus">+${r.add}</span><span class="minus">−${r.del}</span><button class="mini open-file" type="button">Open</button></div>${r.html}</div>`;
      $('.open-file', d).onclick = () => openFile(diff.path);
      if (rec.done.result && !rec.done.ok) d.append(Object.assign(h('pre', 'out'), { textContent: rec.done.result }));
    } else {
      const text = (rec.done ? rec.done.result : rec.out) || (rec.done ? '(no output)' : 'Running…');
      const pre = h('pre', 'out'); pre.textContent = text.length > 20000 ? text.slice(0, 20000) + '\n…' : text;
      d.replaceChildren(pre);
    }
  }
  /** Show paths inside the project relative to it, like the terminal does. */
  function rel(target) {
    const cwd = (S.st?.cwd || '').replace(/\\/g, '/').replace(/\/$/, '');
    const t = String(target || '');
    if (!cwd) return t;
    const fwd = t.replace(/\\/g, '/');
    const i = fwd.toLowerCase().indexOf(cwd.toLowerCase() + '/');
    return i >= 0 && !/\s/.test(fwd.slice(0, i)) ? fwd.slice(0, i) + fwd.slice(i + cwd.length + 1) : t;
  }
  function addTool(v, t) {
    t = { ...t, target: rel(t.target) };
    const b = block(v, 'tools');
    const rec = toolRow(v, t);
    b.el.append(rec.el);
    v.tools.set(t.id, rec);
    stick();
  }
  function toolOutput(v, { id, data }) {
    const rec = v.tools.get(id); if (!rec) return;
    rec.out += data;
    if (!$('.detail', rec.el).hidden) fillDetail(rec);
  }
  function toolDone(v, t) {
    let rec = v.tools.get(t.id);
    if (!rec) { addTool(v, t); rec = v.tools.get(t.id); }
    if (t.diff?.path) t = { ...t, diff: { ...t.diff, path: rel(t.diff.path) } };
    rec.done = t;
    const meta = $('.meta', rec.el);
    if (!t.ok) rec.el.classList.add('fail');
    if (t.diff) {
      const s = window.linediff.stats(window.linediff.diff(t.diff.old, t.diff.new));
      meta.innerHTML = `<span class="plus">+${s.add}</span><span class="minus">−${s.del}</span>`;
    } else if (!t.ok) meta.textContent = /Plan mode|said no|not allowed|denied/i.test(t.result) ? 'Blocked' : 'Failed';
    else meta.textContent = summary(t);
    if (!$('.detail', rec.el).hidden) fillDetail(rec);
  }
  function summary(t) {
    const r = String(t.result || '');
    if (t.name === 'read_file') { const n = r.split('\n').length; return `${n} line${n === 1 ? '' : 's'}`; }
    if (t.name === 'grep' || t.name === 'glob' || t.name === 'list_dir') { const n = r.trim() ? r.trim().split('\n').length : 0; return `${n} result${n === 1 ? '' : 's'}`; }
    if (t.name === 'shell') { const m = r.match(/exit(?: code)?:? ?(\d+)/i); return m ? `exit ${m[1]}` : 'Done'; }
    return 'Done';
  }

  function notice(v, html) {
    const t = v.turn || newTurn(v);
    if (t.cur?.type === 'text') finishText(t.cur);
    t.cur = null;
    t.root.append(h('div', 'notice', `${ICON.swap}<span>${html}</span>`));
    keepWorkingLast(v);
  }

  function permission(v, p) {
    const t = v.turn || newTurn(v);
    if (t.cur?.type === 'text') finishText(t.cur);
    t.cur = null;
    const card = h('div', 'perm');
    const a = p.args || {};
    let title = 'Allow this?', preview = '';
    if (p.tool === 'edit_file' || p.tool === 'write_file') {
      title = `${p.tool === 'edit_file' ? 'Edit' : 'Write'} <code>${esc(p.target)}</code>?`;
      const r = window.linediff.html(p.tool === 'edit_file' ? a.old_string : '', p.tool === 'edit_file' ? a.new_string : a.content);
      preview = `<div class="diffbox"><div class="dh">${ICON.file}<span>${esc(p.target)}</span><span class="plus">+${r.add}</span><span class="minus">−${r.del}</span></div>${r.html}</div>`;
    } else if (p.kind === 'run') { title = 'Run this command?'; preview = `<pre>${esc(a.command || p.target)}</pre>`; }
    else if (p.kind === 'net') { title = 'Fetch this page?'; preview = `<pre>${esc(p.target)}</pre>`; }
    else { title = `Allow ${esc(p.tool)}?`; preview = `<pre>${esc(p.target)}</pre>`; }
    card.innerHTML = `<div class="ph">${ICON.shield}<span>${title}</span>${p.note ? `<span class="pnote">${esc(p.note)}</span>` : ''}</div><div class="pv">${preview}</div>
      <div class="opts"><button class="btn primary" data-a="yes">Allow <kbd>Enter</kbd></button>${p.always ? `<button class="btn" data-a="always">Always allow ${esc(p.always)}</button>` : ''}<button class="btn" data-a="no">Don't allow <kbd>Esc</kbd></button></div>`;
    card.querySelectorAll('[data-a]').forEach((b) => { b.onclick = () => answer(v, p.id, b.dataset.a, card); });
    card.dataset.pid = p.id;
    card.dataset.at = Date.now();
    t.root.append(card);
    keepWorkingLast(v);
    stick(true);
    // Never take the keyboard from someone who is typing: their next Enter or space would press Allow.
    if (v.id === S.current && !$('#input').value && Date.now() - S.typedAt > 1000) card.querySelector('.btn.primary').focus();
  }
  async function answer(v, pid, a, card) {
    const what = card.querySelector('.ph span').innerHTML.replace(/\?$/, '');
    card.className = 'perm-done' + (a === 'no' ? ' no' : '');
    card.innerHTML = `${ICON.shield}<span>${a === 'no' ? 'Not allowed' : 'Allowed'}: ${what}${a === 'always' ? ' (for the rest of this chat)' : ''}</span>`;
    try { await api('/api/chat/answer', { id: v.id, pid, answer: a }); } catch (e) { toast(e.message); }
    $('#input').focus();
  }

  function errorCard(v, message) {
    const t = v.turn || newTurn(v);
    if (t.cur?.type === 'text') finishText(t.cur);
    t.cur = null;
    const keyish = /key|401|403|unauthor|forbidden/i.test(message);
    const noRoute = /no model|route is empty|pick a model/i.test(message);
    const c = h('div', 'error-card', `<div>${esc(message)}</div>`);
    if (keyish || noRoute) {
      const hint = h('div', 'hint', keyish ? 'Check the key for this provider in <button type="button">Settings</button>.' : '<button type="button">Pick a model</button> to start.');
      $('button', hint).onclick = () => (keyish ? openSettings('keys') : openModelPicker());
      c.append(hint);
    }
    t.root.append(c);
  }

  function setWorking(v, on) {
    const t = v.turn;
    if (!on) { if (t?.working) { clearInterval(t.working.timer); t.working.el.remove(); t.working = null; } return; }
    if (!t || t.working) return;
    const el = h('div', 'working', '<span class="spin"></span><span>Working</span><span class="t"></span>');
    t.working = { el, timer: setInterval(() => { $('.t', el).textContent = `${Math.round((Date.now() - t.started) / 1000)}s · Esc to stop`; }, 1000) };
    $('.t', el).textContent = '0s · Esc to stop';
    t.root.append(el);
  }
  function keepWorkingLast(v) { const w = v.turn?.working; if (w) v.turn.root.append(w.el); }

  function finishTurn(v, d) {
    const t = v.turn; if (!t) return;
    if (t.cur?.type === 'text') finishText(t.cur);
    setWorking(v, false);
    if (d?.usage) v.usage = { prompt: d.usage.prompt || 0, completion: d.usage.completion || 0 };
    const parts = [];
    if (d?.via) parts.push(`${esc(shortModel(d.via.model))} <span>· ${esc(provName(d.via.provider))}</span>`);
    const tok = (d?.usage?.prompt || 0) + (d?.usage?.completion || 0);
    if (tok) parts.push(`${fmtTokens(tok)} tokens`);
    if (!d?.history) parts.push(`${Math.max(1, Math.round((Date.now() - t.started) / 1000))}s`);
    if (d?.aborted) parts.push('stopped');
    const foot = h('div', 'turn-foot', parts.join(' · '));
    if (t.text.trim()) {
      const b = h('button', 'copy-ans', 'Copy'); b.type = 'button';
      b.onclick = () => { navigator.clipboard.writeText(t.text.trim()); b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1200); };
      foot.append(b);
    }
    t.root.after(foot);
    v.turn = null;
    markRegen(v, foot);
  }

  /** Only the last answer can be run again. */
  function markRegen(v, foot) {
    v.el.querySelectorAll('.turn-foot .regen-ans').forEach((b) => b.remove());
    if (!foot || v.busy) return;
    const last = [...v.el.querySelectorAll('.msg')].pop();
    const root = foot.previousElementSibling;
    if (!last || last !== root || !root.classList.contains('assistant')) return;
    const b = h('button', 'regen-ans', 'Regenerate'); b.type = 'button';
    b.onclick = () => regenerate(v);
    foot.append(b);
  }

  function userBubble(v, text) {
    const m = h('div', 'msg user');
    const b = h('div', 'bubble'); b.textContent = text;
    m._text = text; m.append(b);
    const acts = h('div', 'ub-acts');
    const e = h('button', 'ub-act', 'Edit'); e.type = 'button';
    e.onclick = () => editLast(v, m);
    acts.append(e); m.append(acts);
    v.el.querySelectorAll('.msg.user .ub-acts').forEach((a) => a.remove());
    v.el.append(m);
  }

  function editLast(v, m) {
    if (v.busy) { toast('Wait for the answer to finish'); return; }
    if (m.querySelector('.ub-editor')) return;
    const bubble = $('.bubble', m);
    const wrap = h('div', 'ub-editor');
    const ta = h('textarea', 'ub-edit'); ta.value = m._text || '';
    const row = h('div', 'ub-edit-row');
    const save = h('button', 'btn primary', 'Save & run'); save.type = 'button';
    const cancel = h('button', 'btn', 'Cancel'); cancel.type = 'button';
    row.append(save, cancel); wrap.append(ta, row);
    bubble.hidden = true; m.append(wrap); ta.focus();
    const close = () => { wrap.remove(); bubble.hidden = false; };
    cancel.onclick = close;
    save.onclick = () => { const text = ta.value.trim(); if (!text) return; wrap.remove(); regenerate(v, text, m); };
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); save.click(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    });
  }

  /** Run the last answer again, or edit the last user message and run that. */
  async function regenerate(v, text, ub) {
    if (!v || v.busy) return;
    ub = ub || [...v.el.querySelectorAll('.msg.user')].pop();
    if (!ub) return;
    const next = text === undefined ? (ub._text || '') : String(text).trim();
    if (!next) return;
    let n = ub.nextElementSibling;
    while (n) { const after = n.nextElementSibling; if (!n.classList.contains('crew-out')) n.remove(); n = after; }
    if (text !== undefined) { ub._text = next; const b = $('.bubble', ub); if (b) b.textContent = next; }
    v.el.querySelectorAll('.turn-foot .regen-ans').forEach((b) => b.remove());
    v.turn = null;
    v.busy = true;
    newTurn(v); setWorking(v, true);
    refreshChrome(); renderChats(); stick(true);
    try { await api('/api/chat/regenerate', { id: v.id, text }); }
    catch (e) { v.busy = false; setWorking(v, false); errorCard(v, e.message); finishTurn(v, {}); refreshChrome(); renderChats(); }
  }

  /** Rebuild a chat from its saved messages. */
  function renderHistory(v, messages) {
    v.el.replaceChildren(); v.tools.clear(); v.turn = null;
    const results = new Map();
    for (const m of messages) if (m.role === 'tool') results.set(m.tool_call_id, String(m.content ?? ''));
    let lastVia = null;
    const close = () => { if (v.turn) finishTurn(v, { via: lastVia, history: true }); lastVia = null; };
    for (const m of messages) {
      if (m.role === 'user') { close(); userBubble(v, String(m.content ?? '')); continue; }
      if (m.role !== 'assistant') continue;
      if (!v.turn) newTurn(v);
      if (m.via) lastVia = m.via;
      if (m.reasoning) addThink(v, m.reasoning);
      if (m.content) { addText(v, String(m.content)); }
      for (const c of m.tool_calls || []) {
        let args = {}; try { args = JSON.parse(c.function?.arguments || '{}'); } catch {}
        const target = args.path || args.command || args.pattern || args.url || args.description || '';
        const t = { id: c.id, name: c.function?.name || 'tool', target };
        addTool(v, t);
        const result = results.get(c.id) ?? '';
        const ok = !/^(Error|There is no tool|Plan mode is on|The user said no|Not allowed)/.test(result);
        const done = { ...t, ok, result };
        if (ok && t.name === 'edit_file') done.diff = { path: args.path, old: args.old_string, new: args.new_string };
        if (ok && t.name === 'write_file') done.diff = { path: args.path, old: '', new: args.content };
        toolDone(v, done);
      }
    }
    if (v.turn) {
      if (v.turn.cur?.type === 'text') finishText(v.turn.cur);
      v.turn.started = Date.now();
      if (!v.busy) finishTurn(v, { via: lastVia, history: true });
    }
    // Rendered history uses the static (non-streaming) Markdown.
    v.el.querySelectorAll('.answer.streaming').forEach((e) => e.classList.remove('streaming'));
  }

  // ---------- showing a chat ----------
  function stick(force) {
    const sc = $('#scroll');
    if (force || sc.scrollHeight - sc.scrollTop - sc.clientHeight < 160) sc.scrollTop = sc.scrollHeight;
    updateJump();
  }
  function updateJump() {
    const sc = $('#scroll');
    $('#jump').classList.toggle('on', sc.scrollHeight - sc.scrollTop - sc.clientHeight > 220);
  }

  function showHello() {
    let hello = $('#hello');
    if (!hello) {
      hello = h('div', 'hello'); hello.id = 'hello';
      $('#threads').prepend(hello);
    }
    const route = S.draft.route || [];
    const first = route[0];
    const starts = ['Explain this project', 'Find and fix a bug', 'Write tests for the main module', 'Review my last changes'];
    const setup = S.st && !S.st.providers.some((p) => p.ready && !p.local && !p.engine);
    hello.innerHTML = `
      ${window.wordmark()}
      ${first ? window.wiring(wireRows()) : '<p class="hello-sub">Pick a model to start. OpenCode\'s free models need no key.</p>'}
      ${setup ? '<p class="setup">No cloud keys yet. <button type="button" data-k>Add a free key</button> for NVIDIA NIM, OpenRouter, Groq, Gemini and more.</p>' : ''}
      <div class="starts">${starts.map((t) => `<button type="button">${esc(t)}</button>`).join('')}</div>
      <dl class="hints"><dt>@</dt><dd>add a file</dd><dt>ctrl k</dt><dd>models</dd><dt>shift tab</dt><dd>Ask, Auto, Plan</dd><dt>ctrl shift p</dt><dd>everything else</dd></dl>`;
    hello.querySelectorAll('.starts button').forEach((b) => { b.onclick = () => { $('#input').value = b.textContent; autosize(); $('#input').focus(); }; });
    const k = $('[data-k]', hello); if (k) k.onclick = () => openSettings('keys');
    hello.hidden = false;
  }

  async function selectChat(id) {
    closePops();
    $('#app').classList.remove('side-open');
    S.current = id;
    S.unread.delete(id);
    $('#hello')?.setAttribute('hidden', '');
    for (const v of S.views.values()) v.el.hidden = v.id !== id;
    if (!id) { showHello(); refreshChrome(); renderChats(); return; }
    const v = view(id);
    v.el.hidden = false;
    if (!v.loaded) {
      const c = S.chats.find((x) => x.id === id);
      if (c && !c.open) await api('/api/chat/open', { id });
      const hst = await api('/api/chat/history', { id });
      Object.assign(v, { route: hst.route, mode: hst.mode, busy: hst.busy, title: hst.title || 'New chat', loaded: true, usage: hst.usage || { prompt: 0, completion: 0 } });
      renderHistory(v, hst.messages);
      if (v.busy) { newTurn(v); setWorking(v, true); }
    }
    refreshChrome(); renderChats();
    stick(true);
    $('#input').focus();
  }

  function newChat() {
    S.draft.route = (S.st?.defaults.route || []).map((r) => ({ ...r }));
    S.draft.mode = S.st?.mode || 'ask';
    selectChat(null);
    $('#input').focus();
  }

  function renderChats() {
    const ul = $('#chat-list'); ul.replaceChildren();
    if (!S.chats.length) { ul.append(h('li', 'none', 'No chats yet')); return; }
    const q = (S.chatQuery || '').trim().toLowerCase();
    const list = q ? S.chats.filter((c) => String(c.title || 'New chat').toLowerCase().includes(q)) : S.chats;
    if (!list.length) { ul.append(h('li', 'none', 'No chat matches that')); return; }
    for (const c of list) {
      const li = h('li', 'chat-row');
      const v = S.views.get(c.id);
      const busy = v ? v.busy : c.busy;
      const b = h('button', 'chat-item' + (c.id === S.current ? ' on' : ''), `<span class="t">${esc(c.title || 'New chat')}</span>${busy ? '<span class="spin"></span>' : S.unread.has(c.id) ? '<span class="unread"></span>' : ''}`);
      b.type = 'button'; b.title = c.title || '';
      b.onclick = () => selectChat(c.id).catch((e) => toast(e.message));
      const acts = h('span', 'chat-acts');
      const ren = h('button', 'chat-act', ICON.edit); ren.type = 'button'; ren.title = 'Rename'; ren.setAttribute('aria-label', 'Rename chat');
      const del = h('button', 'chat-act', ICON.x); del.type = 'button'; del.title = 'Delete'; del.setAttribute('aria-label', 'Delete chat');
      ren.onclick = (e) => { e.stopPropagation(); startRename(li, c); };
      del.onclick = (e) => { e.stopPropagation(); deleteChat(c); };
      acts.append(ren, del);
      li.append(b, acts); ul.append(li);
    }
  }

  function startRename(li, c) {
    if (li.querySelector('.rename')) return;
    const inp = h('input', 'rename'); inp.value = c.title || 'New chat'; inp.maxLength = 80;
    li.classList.add('renaming'); li.replaceChildren(inp); inp.focus(); inp.select();
    let done = false;
    const finish = async (save) => {
      if (done) return; done = true;
      const title = inp.value.trim();
      if (save && title && title !== c.title) {
        try {
          await api('/api/chat/rename', { id: c.id, title });
          c.title = title;
          const v = S.views.get(c.id); if (v) v.title = title;
          toast('Chat renamed');
        } catch (e) { toast(e.message); }
      }
      renderChats(); refreshChrome();
    };
    inp.onkeydown = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
    };
    inp.onblur = () => finish(true);
  }

  async function deleteChat(c) {
    if (c.busy || S.views.get(c.id)?.busy) { toast('Stop the chat first'); return; }
    if (!confirm(`Delete "${c.title || 'New chat'}"? Its saved history will be removed.`)) return;
    try {
      await api('/api/chat/delete', { id: c.id });
      S.chats = S.chats.filter((x) => x.id !== c.id);
      S.views.get(c.id)?.el.remove(); S.views.delete(c.id);
      if (S.current === c.id) { S.current = null; newChat(); }
      renderChats(); refreshChrome();
      toast('Chat deleted');
    } catch (e) { toast(e.message); }
  }

  function refreshChrome() {
    const v = S.current ? view(S.current) : null;
    const title = v ? v.title : 'New chat';
    $('#chat-title').textContent = title;
    document.title = v ? `${title} · ${S.st?.app || 'Conduit'}` : (S.st?.app || 'Conduit');
    const mode = modeOf();
    $('#mode-label').textContent = MODES[mode][0];
    $('.mode-dot', $('#mode-btn')).className = 'mode-dot ' + mode;
    const r = routeOf();
    // The model that is answering now, or the first one before anything was sent.
    const first = r.find((x) => v?.via && routeKey(x) === routeKey(v.via)) || r[0];
    const sideRoute = $('#side-route');
    const rows = wireRows();
    const hot = rows.find((x) => x.live)?.wire || '#eeeeee';
    document.documentElement.style.setProperty('--live', hot);
    const picture = first ? window.wiring(rows, { small: true }) : 'No model picked';
    if (sideRoute.dataset.now !== picture) { sideRoute.innerHTML = picture; sideRoute.dataset.now = picture; }
    $('#model-label').textContent = first ? shortModel(first.model) : 'Pick a model';
    $('#model-btn').title = first ? `${first.model} on ${provName(first.provider)}${r.length > 1 ? `, ${r.length} models on the route` : ''} (Ctrl K)` : 'Pick a model (Ctrl K)';
    $('.mdot', $('#model-btn')).className = 'mdot' + (first && first.ready === false ? ' off' : '');
    $('#route-chip-label').textContent = first ? `${shortModel(first.model)}${r.length > 1 ? ` +${r.length - 1}` : ''}` : 'Pick a model';
    $('#route-chip').title = first ? `${first.model} on ${provName(first.provider)}${r.length > 1 ? `, ${r.length} models on the route` : ''} (Ctrl K)` : 'Pick a model (Ctrl K)';
    $('.mdot', $('#route-chip')).className = 'mdot' + (first && first.ready === false ? ' off' : '');
    const usage = v ? v.usage : null;
    const total = usage ? (usage.prompt || 0) + (usage.completion || 0) : 0;
    const chip = $('#usage-chip');
    chip.hidden = !total;
    if (total) {
      chip.textContent = `${fmtTokens(total)} tok`;
      chip.title = `This chat: prompt ${fmtTokens(usage.prompt || 0)}, reply ${fmtTokens(usage.completion || 0)}${v.context ? `, context ${fmtTokens(v.context)}` : ''}`;
    }
    $('#export-btn').disabled = !v;
    $('#preview-toggle').classList.toggle('on', !$('#preview').hidden);
    const busy = !!v?.busy;
    $('#progress').classList.toggle('on', busy);
    const send = $('#send');
    send.classList.toggle('stop', busy);
    send.title = busy ? 'Stop (Esc)' : 'Send (Enter)';
    send.disabled = !busy && !$('#input').value.trim();
    $('#foot').textContent = first
      ? `${MODES[mode][1]} · ${r.length > 1 ? `Falls back through ${r.length} models` : 'One model, no fallback'} · Shift+Tab to change mode`
      : 'Pick a model to start';
    const folder = S.st?.cwd || '';
    $('#folder-name').textContent = folder.split(/[\\/]/).filter(Boolean).pop() || folder;
    $('#folder-btn').title = `${folder}\nChange project folder`;
  }

  // ---------- sending ----------
  async function send() {
    const input = $('#input');
    const text = input.value.trim();
    if (!text) return;
    if (!routeOf().length) { openModelPicker(); toast('Pick a model first'); return; }
    rememberPrompt(text); S.histIdx = -1; S.histDraft = '';
    let id = S.current;
    try {
      if (!id) {
        const c = await api('/api/chat/new', { route: S.draft.route, mode: S.draft.mode });
        id = c.id;
        const v = view(id);
        Object.assign(v, { route: c.route, mode: c.mode, loaded: true, title: text.slice(0, 60) });
        S.chats.unshift({ id, title: v.title, open: true, busy: true });
        await selectChat(id);
      }
      const v = view(id);
      if (v.busy) return;
      input.value = ''; autosize();
      userBubble(v, text);
      if (v.title === 'New chat') v.title = text.slice(0, 60);
      v.busy = true;
      newTurn(v); setWorking(v, true);
      refreshChrome(); renderChats(); stick(true);
      await api('/api/chat/send', { id, text });
    } catch (e) {
      toast(e.message);
      const v = id && S.views.get(id);
      if (v?.busy) { v.busy = false; setWorking(v, false); errorCard(v, e.message); finishTurn(v, {}); refreshChrome(); renderChats(); }
    }
  }
  async function stop() {
    if (!S.current) return;
    try { await api('/api/chat/abort', { id: S.current }); } catch (e) { toast(e.message); }
  }

  // ---------- events ----------
  function connect() {
    // A plain request instead of EventSource, because EventSource can only send the token in the address.
    (async () => {
      for (;;) {
        try {
          const res = await fetch('/api/events', { headers: { 'x-conduit-token': token } });
          if (res.status === 401) { $('#foot').textContent = 'Conduit was restarted. Close this window and run conduit app again.'; return; }
          if (!res.ok) throw new Error(String(res.status));
          refreshChrome();
          const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
          let buf = '';
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += value;
            let i;
            while ((i = buf.indexOf('\n\n')) >= 0) {
              const line = buf.slice(0, i); buf = buf.slice(i + 2);
              if (!line.startsWith('data: ')) continue;
              let ev; try { ev = JSON.parse(line.slice(6)); } catch { continue; }
              try { onEvent(ev); } catch (e) { console.error(e); }
            }
          }
        } catch {}
        $('#foot').textContent = 'Lost the connection to the app. Retrying…';
        await new Promise((r) => setTimeout(r, 1500));
      }
    })();
  }
  function onEvent({ type, chat, data }) {
    if (type === 'chats') { S.chats = data; for (const c of data) { const v = S.views.get(c.id); if (v && c.title) v.title = c.title; } renderChats(); if (S.current) refreshChrome(); return; }
    if (type.startsWith('crew_')) return crewEvent(type, data);
    if (!chat) return;
    const v = S.views.get(chat);
    if (!v) return;
    switch (type) {
      case 'text': addText(v, data); break;
      case 'think': addThink(v, data); break;
      case 'tool': addTool(v, data); break;
      case 'tool_output': toolOutput(v, data); break;
      case 'tool_done': toolDone(v, data); break;
      case 'permission': permission(v, data); if (chat !== S.current) { S.unread.add(chat); renderChats(); } break;
      case 'notice': notice(v, esc(data.message || '')); break;
      case 'switch':
        if (data.from) v.down.set(routeKey(data.from), data.reason || 'skipped');
        if (data.to) { v.via = data.to; v.down.delete(routeKey(data.to)); if (v.turn) paintHead(v.turn.root, v.via); }
        refreshChrome();
        notice(v, `${data.from ? `<b>${esc(shortModel(data.from.model))}</b>: ${esc(data.reason || 'problem')}. ` : ''}Now on <b>${esc(shortModel(data.to?.model))}</b> on ${esc(provName(data.to?.provider))}`); break;
      case 'step': if (data?.via) { v.via = data.via; if (v.turn) paintHead(v.turn.root, v.via); refreshChrome(); } break;
      case 'usage': v.context = data?.context || 0; break;
      case 'done':
        { const root = v.turn?.root; v.busy = false; finishTurn(v, data);
        if (data?.via) { v.via = data.via; v.down.delete(routeKey(data.via)); if (root) paintHead(root, v.via); }
        if (chat !== S.current) S.unread.add(chat);
        refreshChrome(); renderChats(); break; }
      case 'error':
        v.busy = false; setWorking(v, false); errorCard(v, data.message); finishTurn(v, {});
        refreshChrome(); renderChats(); break;
    }
    if (chat === S.current) stick();
  }

  // ---------- other agents (hand-offs) ----------
  function crewEvent(type, d) {
    if (type === 'crew_start') {
      const v = S.current ? view(S.current) : null;
      const host = v ? v.el : null;
      if (!host) { toast(`Handed off to ${d.agent}`); return; }
      const name = S.st.crew.find((c) => c.id === d.agent)?.name || d.agent;
      const box = h('div', 'crew-out', `<div class="ch">${ICON.task}<span>${esc(name)}: ${esc(d.task)}</span><span class="grow"></span><span class="spin"></span><button class="mini" type="button">Stop</button></div><pre></pre>`);
      $('.mini', box).onclick = () => api('/api/hand/stop', {}).catch((e) => toast(e.message));
      host.append(box); S.crew.set(d.id, box); stick(true);
    } else if (type === 'crew_output') {
      const box = S.crew.get(d.id); if (!box) return;
      const pre = $('pre', box); pre.textContent += d.data; pre.scrollTop = pre.scrollHeight;
    } else if (type === 'crew_done') {
      const box = S.crew.get(d.id); if (!box) return;
      $('.spin', box)?.remove(); $('.mini', box)?.remove();
      $('.ch', box).append(h('span', 'badge', d.error ? esc(d.error) : `Finished${d.code ? ` (exit ${d.code})` : ''}`));
    }
  }

  // ---------- popovers ----------
  function closePops() { document.querySelectorAll('.pop').forEach((p) => { p.hidden = true; }); $('#model-btn').classList.remove('on'); $('#mode-btn').classList.remove('on'); }
  function placeAbove(pop, anchor, alignRight) {
    const main = $('.main').getBoundingClientRect();
    const r = anchor.getBoundingClientRect();
    pop.hidden = false;
    const w = pop.offsetWidth;
    let left = alignRight ? r.right - main.left - w : r.left - main.left;
    left = Math.max(12, Math.min(left, main.width - w - 12));
    pop.style.left = left + 'px';
    pop.style.bottom = (main.bottom - r.top + 8) + 'px';
    pop.style.top = 'auto';
  }

  function openModeMenu() {
    const pop = $('#mode-pop');
    if (!pop.hidden) return closePops();
    closePops();
    const cur = modeOf();
    pop.innerHTML = Object.entries(MODES).map(([k, [n, d]]) => `<button class="opt" type="button" data-m="${k}"><span class="mode-dot ${k}"></span><span><span class="ot">${n}</span><span class="od">${d}</span></span>${k === cur ? `<span class="check">${ICON.check}</span>` : ''}</button>`).join('');
    pop.querySelectorAll('[data-m]').forEach((b) => { b.onclick = () => { setMode(b.dataset.m); closePops(); $('#input').focus(); }; });
    placeAbove(pop, $('#mode-btn'));
    $('#mode-btn').classList.add('on');
  }
  async function setMode(m) {
    if (S.current) {
      const v = view(S.current); v.mode = m;
      try { await api('/api/chat/mode', { id: S.current, mode: m }); } catch (e) { toast(e.message); }
    } else S.draft.mode = m;
    if (S.st) S.st.mode = m;
    refreshChrome();
  }

  // Model picker
  let mpHl = -1;
  async function loadCatalog(force) {
    if (!force && S.catalog && Date.now() - S.catalogAt < 120_000) return S.catalog;
    const c = await api('/api/catalog');
    S.catalog = c.groups; S.catalogAt = Date.now();
    return S.catalog;
  }
  async function openModelPicker() {
    const pop = $('#model-pop');
    if (!pop.hidden) return closePops();
    closePops();
    $('#model-search').value = '';
    renderPicker();
    if (!S.catalog) $('#model-body').insertAdjacentHTML('beforeend', '<div class="mp-empty"><span class="spin"></span> Finding models…</div>');
    placeAbove(pop, $('#model-btn'), true);
    $('#model-btn').classList.add('on');
    $('#model-search').focus();
    try { await loadCatalog(); } catch (e) { $('#model-body').insertAdjacentHTML('beforeend', `<div class="mp-empty">${esc(e.message)}</div>`); return; }
    if (!pop.hidden) renderPicker();
  }

  const ORDER = ['opencode', 'nvidia', 'openrouter', 'gemini', 'groq', 'kilo', 'cloudflare', 'zai', 'pollinations', 'ollama', 'lmstudio'];
  function favList() { try { return new Set(JSON.parse(localStorage.getItem('conduit.favs') || '[]')); } catch { return new Set(); } }
  function toggleFav(key) {
    const f = favList();
    if (f.has(key)) f.delete(key); else f.add(key);
    try { localStorage.setItem('conduit.favs', JSON.stringify([...f])); } catch {}
  }
  function renderPicker() {
    const body = $('#model-body');
    const q = $('#model-search').value.trim().toLowerCase();
    const route = routeOf();
    const out = [];
    // The route: main model, then fallbacks.
    if (route.length && !q) {
      out.push(`<div class="mp-sec"><span class="name">Your route</span><span class="grow"></span><span>tries top to bottom</span></div><div class="route-list">`);
      route.forEach((r, i) => {
        out.push(`<div class="rrow"><span class="n">${i + 1}</span><span class="sdot" style="background:${r.ready === false ? '#555' : wireOf(r.provider)}"></span><span class="rp">${esc(provName(r.provider))}</span><span class="rm" title="${esc(r.model)}">${esc(r.model)}</span>
          <span class="rc"><button class="icon-btn" type="button" data-up="${i}" title="Move up" ${i ? '' : 'disabled'}>${ICON.up}</button><button class="icon-btn" type="button" data-down="${i}" title="Move down" ${i < route.length - 1 ? '' : 'disabled'}>${ICON.down}</button><button class="icon-btn" type="button" data-rm="${i}" title="Remove">${ICON.x}</button></span></div>`);
      });
      out.push('</div>');
    }
    const favs = favList();
    if (favs.size && !q) {
      const rowsF = [];
      for (const key of favs) {
        const [pid, ...rest] = key.split('\u0000');
        const model = rest.join('\u0000');
        const g = (S.catalog || []).find((x) => x.id === pid);
        if (!g || !g.ready || !g.models.includes(model)) continue;
        const inRoute = route.findIndex((r) => r.provider === pid && r.model === model);
        rowsF.push(`<div class="mrow" data-p="${pid}" data-m="${esc(model)}"><span class="mn" title="${esc(model)}">${esc(model)}</span><span class="rp">${esc(g.name)}</span><span class="grow"></span>${inRoute === 0 ? `<span class="check">${ICON.check}</span>` : inRoute > 0 ? `<span class="badge">fallback ${inRoute}</span>` : '<button class="mini fb" type="button" data-fb>+ Fallback</button>'}<button class="mini star on" type="button" data-star title="Remove favorite">★</button></div>`);
      }
      if (rowsF.length) out.push(`<div class="mp-sec"><span class="name">Favorites</span><span class="grow"></span></div>${rowsF.join('')}`);
    }
    const prov = new Map((S.st?.providers || []).map((p) => [p.id, p]));
    const groups = [...(S.catalog || [])].sort((a, b) => {
      const ia = ORDER.indexOf(a.id), ib = ORDER.indexOf(b.id);
      return (b.ready - a.ready) || ((ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib));
    });
    let rows = 0;
    for (const g of groups) {
      const p = prov.get(g.id) || {};
      let models = g.models || [];
      const nameHit = !q || g.name.toLowerCase().includes(q) || g.id.includes(q);
      if (q && !nameHit) models = models.filter((m) => m.toLowerCase().includes(q));
      if (q && !models.length && !nameHit) continue;
      const badge = g.engine ? (g.ready ? '<span class="badge free">Free · no key</span>' : '<span class="badge">Not installed</span>')
        : g.local ? (g.ready ? '<span class="badge free">Local</span>' : '<span class="badge">Not running</span>')
          : g.ready ? '<span class="badge free">Ready</span>' : '<span class="badge key">Needs a free key</span>';
      out.push(`<div class="mp-sec"><span class="name">${esc(g.name)}</span>${badge}<span class="grow"></span></div>`);
      if (!g.ready && !g.engine && !g.local && !p.keyless) {
        out.push(`<div class="keyline" data-prov="${g.id}"><input type="password" placeholder="Paste your ${esc(g.name)} key" autocomplete="off" spellcheck="false">${(p.extraEnv || []).map((x) => `<input data-extra="${x}" placeholder="${x}" autocomplete="off" spellcheck="false">`).join('')}<button class="btn" type="button" data-savekey>Save</button>${g.signup ? `<a class="mini" href="${esc(g.signup)}" target="_blank" rel="noreferrer" style="align-self:center;text-decoration:none">Get one</a>` : ''}</div>`);
      }
      if (!g.ready && (g.engine || g.local)) {
        out.push(`<div class="mrow locked"><span class="mn">${g.engine ? 'Install OpenCode to use its free models' : `Start ${esc(g.name)} to use local models`}</span>${g.signup ? `<a class="mini" href="${esc(g.signup)}" target="_blank" rel="noreferrer" style="text-decoration:none">Get it</a>` : ''}</div>`);
        continue;
      }
      const shown = q ? models : models.slice(0, g.id === 'openrouter' || g.id === 'nvidia' ? 40 : 30);
      for (const m of shown) {
        const inRoute = route.findIndex((r) => r.provider === g.id && r.model === m);
        const free = /:free$|-free$/.test(m) || g.engine || g.local;
        out.push(`<div class="mrow${g.ready ? '' : ' locked'}" data-p="${g.id}" data-m="${esc(m)}" ${g.ready ? '' : 'title="Add a key first"'}><span class="mn" title="${esc(m)}">${esc(m)}</span>${free && !g.local ? '<span class="badge free">free</span>' : ''}${inRoute === 0 ? `<span class="check">${ICON.check}</span>` : inRoute > 0 ? `<span class="badge">fallback ${inRoute}</span>` : g.ready ? '<button class="mini fb" type="button" data-fb>+ Fallback</button>' : ''}${g.ready ? `<button class="mini star${favs.has(g.id + '\u0000' + m) ? ' on' : ''}" type="button" data-star title="Favorite">★</button>` : ''}</div>`);
        rows++;
      }
      if (!q && models.length > shown.length) out.push(`<div class="mrow locked"><span class="mn">${models.length - shown.length} more, search to find them</span></div>`);
    }
    if (q && !rows && S.catalog) out.push(`<div class="mp-empty">No model matches “${esc(q)}”.</div>`);
    body.innerHTML = out.join('');
    $('#mp-note').textContent = S.current ? 'Changes apply to this chat' : 'Applies to the new chat';
    mpHl = -1;

    body.querySelectorAll('[data-up]').forEach((b) => { b.onclick = () => moveRoute(+b.dataset.up, -1); });
    body.querySelectorAll('[data-down]').forEach((b) => { b.onclick = () => moveRoute(+b.dataset.down, 1); });
    body.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = () => { const r = routeOf().slice(); r.splice(+b.dataset.rm, 1); setRoute(r); }; });
    body.querySelectorAll('.mrow[data-p]:not(.locked)').forEach((row) => {
      row.onclick = (e) => {
        e.stopPropagation();
        if (e.target.closest('[data-star]')) { toggleFav(row.dataset.p + '\u0000' + row.dataset.m); renderPicker(); return; }
        const pick = { provider: row.dataset.p, model: row.dataset.m };
        const rest = routeOf().filter((r) => !(r.provider === pick.provider && r.model === pick.model));
        if (e.target.closest('[data-fb]')) { setRoute([...routeOf(), pick]); return; }
        setRoute([pick, ...rest.slice(rest.length && routeOf()[0] && !(routeOf()[0].provider === pick.provider && routeOf()[0].model === pick.model) ? 1 : 0)]);
        closePops(); $('#input').focus();
      };
    });
    body.querySelectorAll('[data-savekey]').forEach((b) => {
      b.onclick = async () => {
        const line = b.closest('.keyline');
        const key = $('input[type=password]', line).value.trim();
        if (!key) return;
        const extra = {}; line.querySelectorAll('[data-extra]').forEach((i) => { extra[i.dataset.extra] = i.value.trim(); });
        b.disabled = true; b.textContent = 'Checking…';
        try {
          S.st = await api('/api/key', { provider: line.dataset.prov, key, extra });
          await loadCatalog(true);
          toast(`${provName(line.dataset.prov)} key saved`);
          renderPicker();
        } catch (e) { toast(e.message); b.disabled = false; b.textContent = 'Save'; }
      };
    });
    body.querySelectorAll('.keyline input').forEach((i) => { i.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('[data-savekey]', i.closest('.keyline')).click(); } }; });
  }
  function moveRoute(i, d) {
    const r = routeOf().slice(); const j = i + d;
    if (j < 0 || j >= r.length) return;
    [r[i], r[j]] = [r[j], r[i]];
    setRoute(r);
  }
  async function setRoute(route) {
    const clean = route.map(({ provider, model }) => ({ provider, model }));
    const readyOf = (p) => { const g = S.catalog?.find((x) => x.id === p); return g ? g.ready : true; };
    const withNames = clean.map((r) => ({ ...r, name: provName(r.provider), ready: readyOf(r.provider) }));
    if (S.current) {
      const v = view(S.current);
      try { const res = await api('/api/chat/route', { id: S.current, route: clean }); v.route = res.route; } catch (e) { toast(e.message); return; }
    } else { S.draft.route = withNames; showHello(); }
    refreshChrome();
    if (!$('#model-pop').hidden) renderPicker();
  }
  async function useForNewChats() {
    try {
      S.st = await api('/api/defaults', { route: routeOf().map(({ provider, model }) => ({ provider, model })) });
      toast('New chats will start with this route');
    } catch (e) { toast(e.message); }
  }
  function pickerKeys(e) {
    const rows = [...$('#model-body').querySelectorAll('.mrow[data-p]:not(.locked)')];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      mpHl = Math.max(0, Math.min(rows.length - 1, mpHl + (e.key === 'ArrowDown' ? 1 : -1)));
      rows.forEach((r, i) => r.classList.toggle('hl', i === mpHl));
      rows[mpHl]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') { e.preventDefault(); (rows[mpHl] || rows[0])?.click(); }
    else if (e.key === 'Escape') { closePops(); $('#input').focus(); }
  }

  // @ mentions
  let mention = null;
  async function checkMention() {
    const input = $('#input');
    const before = input.value.slice(0, input.selectionStart);
    const m = before.match(/(^|\s)@([\w./\\-]*)$/);
    const pop = $('#mention-pop');
    if (!m) { mention = null; pop.hidden = true; return; }
    const typed = m[2].replace(/\\/g, '/');
    const dir = typed.includes('/') ? typed.slice(0, typed.lastIndexOf('/')) : '';
    const part = typed.slice(typed.lastIndexOf('/') + 1).toLowerCase();
    mention = { start: before.length - typed.length - 1, typed };
    let entries = [];
    try { entries = (await api(`/api/files?dir=${encodeURIComponent(dir || '.')}`)).entries; } catch { entries = []; }
    entries = entries.filter((e) => e.name.toLowerCase().includes(part)).slice(0, 30);
    if (!entries.length) { pop.hidden = true; return; }
    pop.innerHTML = entries.map((e, i) => `<button class="opt${i ? '' : ' hl'}" type="button" data-path="${esc(e.path)}" data-dir="${e.dir ? 1 : ''}">${e.dir ? ICON.folder : ICON.file}<span class="ot">${esc(e.path)}${e.dir ? '/' : ''}</span></button>`).join('');
    pop.querySelectorAll('.opt').forEach((b) => { b.onmousedown = (ev) => { ev.preventDefault(); pickMention(b); }; });
    placeAbove(pop, $('#composer'));
    pop.style.left = ($('#composer').getBoundingClientRect().left - $('.main').getBoundingClientRect().left + 8) + 'px';
  }
  function pickMention(b) {
    const input = $('#input');
    const insert = '@' + b.dataset.path + (b.dataset.dir ? '/' : ' ');
    const end = input.selectionStart;
    input.value = input.value.slice(0, mention.start) + insert + input.value.slice(end);
    const pos = mention.start + insert.length;
    input.setSelectionRange(pos, pos);
    $('#mention-pop').hidden = true;
    if (b.dataset.dir) checkMention();
    autosize(); input.focus();
  }
  function mentionKeys(e) {
    const pop = $('#mention-pop'); if (pop.hidden) return false;
    const opts = [...pop.querySelectorAll('.opt')]; let i = opts.findIndex((o) => o.classList.contains('hl'));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); i = (i + (e.key === 'ArrowDown' ? 1 : opts.length - 1)) % opts.length; opts.forEach((o, k) => o.classList.toggle('hl', k === i)); opts[i].scrollIntoView({ block: 'nearest' }); return true; }
    if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickMention(opts[Math.max(0, i)]); return true; }
    if (e.key === 'Escape') { pop.hidden = true; return true; }
    return false;
  }

  // ---------- workspace panel (changes, files, terminal) ----------
  function pvTab(tab) {
    S.pv = tab;
    document.querySelectorAll('#pv-tabs [data-pv]').forEach((b) => b.classList.toggle('on', b.dataset.pv === tab));
  }
  function openPanel(tab = S.pv || 'files') {
    const p = $('#preview'); p.hidden = false; $('#app').classList.add('preview-open');
    pvTab(tab);
    if (tab === 'changes') showChanges();
    else if (tab === 'terminal') showTerminal();
    else showPanel();
    refreshChrome();
  }
  function closePanel() {
    $('#preview').hidden = true; $('#app').classList.remove('preview-open'); refreshChrome();
  }

  async function showPanel() {
    const p = $('#preview'); p.hidden = false; $('#app').classList.add('preview-open');
    pvTab('files');
    const folder = (S.st?.cwd || '').split(/[\\/]/).filter(Boolean).pop() || 'project';
    $('#pv-title').textContent = `Files · ${folder}`;
    const body = $('#pv-body'); body.replaceChildren();
    const ul = h('ul', 'tree'); body.append(ul);
    await fillTree(ul, '.');
  }

  async function showChanges() {
    const body = $('#pv-body');
    pvTab('changes');
    $('#pv-title').textContent = 'Git changes';
    body.innerHTML = '<div class="mp-empty"><span class="spin"></span> Checking changes…</div>';
    try {
      const g = await api('/api/git');
      if (S.pv !== 'changes') return;
      if (!g.repo) { body.innerHTML = `<div class="mp-empty">${esc(g.reason || 'This folder is not a git repository.')}</div>`; return; }
      $('#pv-title').textContent = `Changes · ${g.branch}`;
      if (!g.files.length) {
        body.innerHTML = '<div class="pv-tools"><span class="pv-count">Working tree is clean.</span><span class="grow"></span><button class="mini" type="button" id="git-refresh">Refresh</button></div>';
        $('#git-refresh').onclick = showChanges; return;
      }
      const ul = h('ul', 'glist');
      for (const f of g.files) {
        const li = h('li');
        const b = h('button', 'gitem'); b.type = 'button';
        b.innerHTML = `<span class="gstat ${esc(f.status)}">${esc(f.status)}</span><span class="gpath" title="${esc(f.path)}">${esc(f.path)}</span>${f.staged ? '<span class="badge">staged</span>' : ''}`;
        b.onclick = () => showDiff(f.path);
        li.append(b); ul.append(li);
      }
      body.replaceChildren();
      const bar = h('div', 'pv-tools', `<span class="pv-count">${g.files.length} changed file${g.files.length === 1 ? '' : 's'}</span><span class="grow"></span><button class="mini" type="button" id="git-refresh">Refresh</button>`);
      body.append(bar, ul);
      $('#git-refresh').onclick = showChanges;
    } catch (e) { body.innerHTML = `<div class="mp-empty">${esc(e.message)}</div>`; }
  }

  async function showDiff(path) {
    const body = $('#pv-body');
    $('#pv-title').textContent = path;
    body.innerHTML = '<div class="mp-empty"><span class="spin"></span> Loading diff…</div>';
    try {
      const d = await api('/api/git/diff', { path });
      if (S.pv !== 'changes') return;
      const lines = String(d.text || '').split('\n');
      const html = lines.map((l) => {
        const cls = d.untracked ? 'add' : /^\+/.test(l) ? 'add' : /^-/.test(l) ? 'del' : /^@@/.test(l) ? 'hunk' : /^(diff |index |--- |\+\+\+ )/.test(l) ? 'meta' : '';
        return `<span class="dline ${cls}">${esc(l) || ' '}</span>`;
      }).join('');
      body.innerHTML = `<div class="pv-tools"><button class="mini" type="button" id="diff-back">← Changes</button><span class="grow"></span>${d.untracked ? '<span class="badge">new file</span>' : '<button class="mini" type="button" id="diff-revert">Revert file</button>'}<button class="mini" type="button" id="diff-open">Open</button></div><pre class="difftext">${html || '<span class="dline meta">No textual diff.</span>'}</pre>`;
      $('#diff-back').onclick = showChanges;
      $('#diff-open').onclick = () => openFile(path, () => showDiff(path));
      const rv = $('#diff-revert');
      if (rv) rv.onclick = async () => {
        if (!confirm(`Revert all changes in ${path}? This cannot be undone.`)) return;
        try { await api('/api/git/revert', { path }); toast('File reverted'); showChanges(); }
        catch (e) { toast(e.message); }
      };
    } catch (e) { body.innerHTML = `<div class="mp-empty">${esc(e.message)}</div>`; }
  }

  function showTerminal() {
    const body = $('#pv-body');
    pvTab('terminal');
    const folder = (S.st?.cwd || '').split(/[\\/]/).filter(Boolean).pop() || 'project';
    $('#pv-title').textContent = `Terminal · ${folder}`;
    body.innerHTML = `<div class="term"><div class="pv-tools"><span class="pv-count">Runs in the project folder</span><span class="grow"></span><button class="mini" type="button" id="term-clear">Clear</button></div><pre class="term-out" id="term-out"></pre><form class="term-form" id="term-form"><span class="term-prompt">$</span><input id="term-in" autocomplete="off" spellcheck="false" placeholder="Run a command"></form></div>`;
    const out = $('#term-out'), inp = $('#term-in');
    out.textContent = S.termLog || '';
    out.scrollTop = out.scrollHeight;
    S.termIdx = -1; S.termDraft = '';
    const hist = () => { try { return JSON.parse(localStorage.getItem('conduit.term') || '[]'); } catch { return []; } };
    const write = (s) => { S.termLog = (S.termLog || '') + s; out.textContent = S.termLog; out.scrollTop = out.scrollHeight; };
    $('#term-clear').onclick = () => { S.termLog = ''; out.textContent = ''; inp.focus(); };
    $('#term-form').onsubmit = async (e) => {
      e.preventDefault();
      const cmd = inp.value.trim(); if (!cmd) return;
      const hst = hist().filter((x) => x !== cmd); hst.unshift(cmd);
      try { localStorage.setItem('conduit.term', JSON.stringify(hst.slice(0, 60))); } catch {}
      S.termIdx = -1; S.termDraft = '';
      inp.value = ''; inp.disabled = true;
      write(`$ ${cmd}\n`);
      try {
        const r = await api('/api/exec', { command: cmd });
        const text = String(r.output || '').replace(/\n$/, '');
        write(text || '(no output)');
        write(r.code === 0 ? '\n' : `\n[exit ${r.code}]\n`);
      } catch (err) { write(`[${err.message}]\n`); }
      inp.disabled = false; inp.focus();
    };
    inp.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      const hst = hist(); if (!hst.length) return;
      if (e.key === 'ArrowUp') {
        if (S.termIdx === -1) { S.termDraft = inp.value; S.termIdx = 0; } else if (S.termIdx < hst.length - 1) S.termIdx++; else return;
        e.preventDefault(); inp.value = hst[S.termIdx] || '';
      } else {
        if (S.termIdx === -1) return;
        e.preventDefault();
        if (S.termIdx > 0) { S.termIdx--; inp.value = hst[S.termIdx] || ''; }
        else { S.termIdx = -1; inp.value = S.termDraft || ''; }
      }
    });
    inp.focus();
  }
  async function fillTree(ul, dir) {
    let entries = [];
    try { entries = (await api(`/api/files?dir=${encodeURIComponent(dir)}`)).entries; } catch (e) { ul.append(h('li', 'muted', esc(e.message))); return; }
    for (const e of entries) {
      const li = h('li');
      const b = h('button', '', `${e.dir ? ICON.folder : ICON.file}<span>${esc(e.name)}</span>`); b.type = 'button';
      li.append(b); ul.append(li);
      if (e.dir) {
        let sub = null;
        b.onclick = async () => { if (sub) { sub.hidden = !sub.hidden; return; } sub = h('ul'); li.append(sub); await fillTree(sub, e.path); };
      } else b.onclick = () => openFile(e.path);
    }
  }
  async function openFile(rel, back) {
    if (!rel) return;
    const p = $('#preview'); p.hidden = false; $('#app').classList.add('preview-open');
    refreshChrome();
    const cwd = (S.st?.cwd || '').replace(/\\/g, '/');
    let rp = String(rel).replace(/\\/g, '/');
    if (cwd && rp.toLowerCase().startsWith(cwd.toLowerCase() + '/')) rp = rp.slice(cwd.length + 1);
    $('#pv-title').textContent = rp;
    const body = $('#pv-body');
    body.innerHTML = '<div class="mp-empty"><span class="spin"></span></div>';
    try {
      const f = await api(`/api/file?path=${encodeURIComponent(rp)}`);
      if (f.binary) { body.innerHTML = `<div class="mp-empty">Binary file, ${f.size} bytes</div>`; return; }
      const ext = rp.split('.').pop();
      const lines = window.highlight(f.text, ext).split('\n');
      body.innerHTML = `<div class="pv-tools"><button class="mini" type="button" id="pv-back">← ${back ? 'Back' : 'All files'}</button><span class="grow"></span><button class="mini" type="button" id="pv-edit-btn">Edit</button></div><pre class="pv-code">${lines.map((l, i) => `<span class="l"><i>${i + 1}</i><span>${l || ' '}</span></span>`).join('')}</pre>`;
      $('#pv-back').onclick = back || showPanel;
      $('#pv-edit-btn').onclick = () => editFile(rp, f.text, () => openFile(rp, back));
    } catch (e) { body.innerHTML = `<div class="mp-empty">${esc(e.message)}</div>`; }
  }

  function editFile(rp, text, reload) {
    const body = $('#pv-body');
    body.innerHTML = `<div class="pv-tools"><button class="mini" type="button" id="edit-cancel">Cancel</button><span class="grow"></span><span class="badge">Editing</span><button class="btn primary" type="button" id="edit-save">Save</button></div><textarea class="pv-edit" id="pv-edit" spellcheck="false"></textarea>`;
    const ta = $('#pv-edit'); ta.value = text;
    $('#edit-cancel').onclick = () => reload();
    $('#edit-save').onclick = async () => {
      const b = $('#edit-save'); b.disabled = true; b.textContent = 'Saving…';
      try { await api('/api/file/save', { path: rp, text: ta.value }); toast('File saved'); reload(); }
      catch (e) { toast(e.message); b.disabled = false; b.textContent = 'Save'; }
    };
    ta.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); $('#edit-save').click(); } });
    ta.focus();
  }

  // ---------- settings ----------
  function openSettings(tab = 'keys') {
    closePops();
    const d = $('#settings');
    if (!d.open) d.showModal();
    showTab(tab);
  }
  function showTab(tab) {
    document.querySelectorAll('#tabs [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    const body = $('#tab-body');
    const st = S.st;
    if (tab === 'keys') {
      const cloud = st.providers.filter((p) => !p.local && !p.engine);
      const other = st.providers.filter((p) => p.local || p.engine);
      const row = (p) => {
        let action;
        if (p.engine) action = `<span class="state">${p.ready ? 'Installed, no key needed' : 'Not installed'}</span>${p.ready ? '' : `<a href="${esc(p.signup)}" target="_blank" rel="noreferrer">Get it</a>`}`;
        else if (p.local) action = `<span class="state">${p.ready ? 'Running' : 'Not running'}</span>${p.ready ? '' : `<a href="${esc(p.signup)}" target="_blank" rel="noreferrer">Download</a>`}`;
        else if (p.keyless) action = '<span class="state">No key needed</span>';
        else if (p.fromEnv) action = '<span class="state">Key from environment</span>';
        else if (p.ready) action = `<span class="state">Key saved</span><button class="btn" type="button" data-forget="${p.id}">Remove</button>`;
        else action = `<input class="field" type="password" placeholder="API key" data-key="${p.id}" autocomplete="off" spellcheck="false">${(p.extraEnv || []).map((x) => `<input class="field" placeholder="${x}" data-extra-for="${p.id}" data-extra="${x}" autocomplete="off" spellcheck="false">`).join('')}<button class="btn" type="button" data-save="${p.id}">Save</button>${p.signup ? `<a href="${esc(p.signup)}" target="_blank" rel="noreferrer">Get a free key</a>` : ''}`;
        return `<li class="${(p.extraEnv || []).length && !p.ready ? 'wide' : ''}"><span class="sdot ${p.ready ? 'ok' : ''}"></span><div><div class="pn">${esc(p.name)}</div><div class="pf">${esc(p.free || '')}</div></div><div class="pa">${action}</div></li>`;
      };
      body.innerHTML = `<h2>Models &amp; keys</h2><p class="muted">Keys stay on this computer, in ${esc(st.config)}. Every provider here has a free tier.</p>
        <h3>Cloud providers</h3><ul class="plist">${cloud.map(row).join('')}</ul><h3>No key needed</h3><ul class="plist">${other.map(row).join('')}</ul>`;
      body.querySelectorAll('[data-save]').forEach((b) => {
        b.onclick = async () => {
          const id = b.dataset.save;
          const key = $(`[data-key="${id}"]`, body).value.trim(); if (!key) return;
          const extra = {}; body.querySelectorAll(`[data-extra-for="${id}"]`).forEach((i) => { extra[i.dataset.extra] = i.value.trim(); });
          try { S.st = await api('/api/key', { provider: id, key, extra }); S.catalog = null; toast(`${provName(id)} key saved`); showTab('keys'); showHelloIfNeeded(); } catch (e) { toast(e.message); }
        };
      });
      body.querySelectorAll('[data-key]').forEach((i) => { i.onkeydown = (e) => { if (e.key === 'Enter') $(`[data-save="${i.dataset.key}"]`, body).click(); }; });
      body.querySelectorAll('[data-forget]').forEach((b) => {
        b.onclick = async () => { try { S.st = await api('/api/key', { provider: b.dataset.forget, key: '' }); S.catalog = null; showTab('keys'); } catch (e) { toast(e.message); } };
      });
    } else if (tab === 'helper') {
      const cur = st.defaults.helper[0];
      body.innerHTML = `<h2>Helper model</h2><p class="muted">The main model can hand research to a helper running on a different model at the same time, for example Qwen 4 on NIM looking through the code while an OpenCode free model makes the edits. Helpers can only read.</p>
        <div class="box"><div class="rrow"><span class="sdot ${cur ? 'ok' : ''}"></span><span class="rp">${cur ? esc(provName(cur.provider)) : 'Same as the chat'}</span><span class="rm">${cur ? esc(cur.model) : 'Uses the chat\'s own models'}</span></div></div>
        <div style="display:flex;gap:8px;margin-top:10px"><select class="field" id="helper-pick"><option value="">Same as the chat</option></select><button class="btn primary" type="button" id="helper-save">Save</button></div>`;
      loadCatalog().then((groups) => {
        const sel = $('#helper-pick', body); if (!sel) return;
        for (const g of groups.filter((x) => x.ready && !x.engine)) {
          const og = document.createElement('optgroup'); og.label = g.name;
          for (const m of g.models.slice(0, 60)) { const o = new Option(m, `${g.id}\u0000${m}`); if (cur && cur.provider === g.id && cur.model === m) o.selected = true; og.append(o); }
          sel.append(og);
        }
      }).catch(() => {});
      $('#helper-save', body).onclick = async () => {
        const v = $('#helper-pick', body).value;
        const helper = v ? [{ provider: v.split('\u0000')[0], model: v.split('\u0000')[1] }] : [];
        try { S.st = await api('/api/defaults', { helper }); toast('Helper model saved'); showTab('helper'); } catch (e) { toast(e.message); }
      };
    } else if (tab === 'agents') {
      body.innerHTML = `<h2>Other agents</h2><p class="muted">Free coding agents installed on this computer. Hand a task to one and watch its output in the chat, or open it in its own terminal window.</p>
        <ul class="plist">${st.crew.map((c) => `<li><span class="sdot ${c.installed ? 'ok' : ''}"></span><div><div class="pn">${esc(c.name)}</div><div class="pf">${c.installed ? (c.headless ? 'Installed · can take tasks here' : 'Installed · opens in its own window') : 'Not installed'}</div></div><div class="pa">${c.installed ? `${c.headless ? `<button class="btn" type="button" data-hand="${c.id}">Hand off a task</button>` : ''}<button class="btn" type="button" data-open="${c.id}">Open window</button>` : `<a href="${esc(c.site)}" target="_blank" rel="noreferrer">Get it</a>`}</div></li>`).join('')}</ul>`;
      body.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => api('/api/open', { agent: b.dataset.open }).then(() => toast('Opened in a new window')).catch((e) => toast(e.message)); });
      body.querySelectorAll('[data-hand]').forEach((b) => { b.onclick = () => handOff(b.dataset.hand); });
    } else if (tab === 'project') {
      body.innerHTML = `<h2>Project</h2><p class="muted">Chats read and change files in this folder. Files outside it always need your OK.</p>
        <div style="display:flex;gap:8px"><input class="field" id="cwd-field" value="${esc(st.cwd)}" spellcheck="false"><button class="btn primary" type="button" id="cwd-save">Change</button></div>
        <h3>About</h3><p class="muted">${esc(st.app)} ${esc(st.version)} · settings in ${esc(st.config)}</p>`;
      $('#cwd-save', body).onclick = async () => {
        try {
          S.st = await api('/api/cwd', { path: $('#cwd-field', body).value });
          for (const v of S.views.values()) v.el.remove();
          S.views.clear(); S.chats = S.st.chats; S.catalog = null;
          $('#settings').close(); newChat(); renderChats(); toast('Project folder changed');
          if (!$('#preview').hidden) showPanel();
        } catch (e) { toast(e.message); }
      };
    }
  }
  function showHelloIfNeeded() { if (!S.current) showHello(); }

  function handOff(agent) {
    const d = $('#handoff');
    const name = S.st.crew.find((c) => c.id === agent)?.name || agent;
    $('#handoff-title').textContent = `Hand a task to ${name}`;
    $('#handoff-task').value = $('#input').value;
    d.returnValue = '';
    d.showModal();
    d.onclose = async () => {
      if (d.returnValue !== 'go') return;
      const task = $('#handoff-task').value.trim(); if (!task) return;
      $('#settings').close();
      if (!S.current) toast(`Handed off to ${name}`);
      try { await api('/api/hand', { agent, task }); } catch (e) { toast(e.message); }
    };
  }

  // ---------- prompt history, export, commands ----------
  function promptHist() { try { return JSON.parse(localStorage.getItem('conduit.prompts') || '[]'); } catch { return []; } }
  function rememberPrompt(text) {
    const a = promptHist().filter((x) => x !== text); a.unshift(text);
    try { localStorage.setItem('conduit.prompts', JSON.stringify(a.slice(0, 60))); } catch {}
  }
  function promptKeys(e) {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return false;
    if (e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return false;
    const input = $('#input');
    const hst = promptHist(); if (!hst.length) return false;
    if (e.key === 'ArrowUp') {
      if (S.histIdx === -1) {
        if (input.value.trim() || input.selectionStart !== 0) return false;
        S.histDraft = input.value; S.histIdx = 0;
      } else if (S.histIdx < hst.length - 1) S.histIdx++;
      else return false;
      e.preventDefault();
      input.value = hst[S.histIdx] || ''; autosize();
      input.setSelectionRange(input.value.length, input.value.length);
      return true;
    }
    if (S.histIdx === -1) return false;
    e.preventDefault();
    if (S.histIdx > 0) { S.histIdx--; input.value = hst[S.histIdx] || ''; }
    else { S.histIdx = -1; input.value = S.histDraft || ''; }
    autosize();
    input.setSelectionRange(input.value.length, input.value.length);
    return true;
  }

  async function exportChat() {
    if (!S.current) { toast('Open a chat first'); return; }
    try {
      const hst = await api('/api/chat/history', { id: S.current });
      const title = hst.title || 'chat';
      const out = [`# ${title}`, ''];
      const results = new Map();
      for (const m of hst.messages) if (m.role === 'tool') results.set(m.tool_call_id, String(m.content ?? ''));
      for (const m of hst.messages) {
        if (m.role === 'user') { out.push('## You', '', String(m.content ?? ''), ''); continue; }
        if (m.role !== 'assistant') continue;
        out.push(`## Conduit${m.via ? ` (${m.via.provider}/${m.via.model})` : ''}`, '');
        if (m.content) out.push(String(m.content), '');
        for (const c of m.tool_calls || []) {
          let args = {}; try { args = JSON.parse(c.function?.arguments || '{}'); } catch {}
          const target = args.path || args.command || args.pattern || args.url || args.description || '';
          const ok = !/^(Error|There is no tool|Plan mode is on|The user said no|Not allowed)/.test(results.get(c.id) ?? '');
          out.push(`- **${c.function?.name || 'tool'}** \`${target}\` — ${ok ? 'done' : 'blocked'}`);
        }
        if ((m.tool_calls || []).length) out.push('');
      }
      if (hst.usage) out.push('---', '', `Tokens: ${(hst.usage.prompt || 0) + (hst.usage.completion || 0)} (prompt ${hst.usage.prompt || 0}, reply ${hst.usage.completion || 0})`, '');
      const blob = new Blob([out.join('\n')], { type: 'text/markdown' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = (title.replace(/[^\w\- ]+/g, '').trim().slice(0, 50).replace(/\s+/g, '-').toLowerCase() || 'chat') + '.md';
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      toast('Chat exported as Markdown');
    } catch (e) { toast(e.message); }
  }

  function toggleSidebar() {
    if (innerWidth <= 980) $('#app').classList.toggle('side-open');
    else $('#app').classList.toggle('collapsed');
  }
  function paletteCommands() {
    const v = S.current && S.views.get(S.current);
    return [
      { label: 'New chat', hint: 'Ctrl N', run: () => newChat() },
      { label: 'Pick a model', hint: 'Ctrl K', run: () => openModelPicker() },
      { label: 'Change mode', hint: 'Shift Tab', run: () => { const k = Object.keys(MODES); setMode(k[(k.indexOf(modeOf()) + 1) % k.length]); } },
      { label: 'Show changes panel', hint: 'Git', run: () => openPanel('changes') },
      { label: 'Show files panel', hint: 'Project files', run: () => openPanel('files') },
      { label: 'Show terminal panel', hint: 'Run commands', run: () => openPanel('terminal') },
      { label: 'Close workspace panel', hint: '', run: () => closePanel(), off: $('#preview').hidden },
      { label: 'Toggle sidebar', hint: 'Ctrl B', run: () => toggleSidebar() },
      { label: 'Regenerate last answer', hint: '', run: () => v && regenerate(v), off: !v || v.busy },
      { label: 'Export this chat as Markdown', hint: '', run: () => exportChat(), off: !v },
      { label: 'Settings: models and keys', hint: '', run: () => openSettings('keys') },
      { label: 'Settings: helper model', hint: '', run: () => openSettings('helper') },
      { label: 'Settings: other agents', hint: '', run: () => openSettings('agents') },
      { label: 'Settings: project folder', hint: '', run: () => openSettings('project') },
    ].filter((c) => !c.off);
  }
  function openPalette() {
    closePops();
    S.palCmds = paletteCommands(); S.palHl = 0;
    const d = $('#palette');
    if (!d.open) d.showModal();
    $('#pal-input').value = '';
    renderPalette();
    $('#pal-input').focus();
  }
  function renderPalette() {
    const q = $('#pal-input').value.trim().toLowerCase();
    const list = S.palCmds.filter((c) => !q || c.label.toLowerCase().includes(q));
    S.palShown = list;
    if (S.palHl >= list.length) S.palHl = Math.max(0, list.length - 1);
    const el = $('#pal-list');
    el.innerHTML = list.length
      ? list.map((c, i) => `<button class="pal-item${i === S.palHl ? ' hl' : ''}" type="button" data-i="${i}"><span class="ot">${esc(c.label)}</span>${c.hint ? `<kbd>${esc(c.hint)}</kbd>` : ''}</button>`).join('')
      : '<div class="mp-empty">No command matches that.</div>';
    el.querySelectorAll('.pal-item').forEach((b) => {
      b.onmousemove = () => { S.palHl = +b.dataset.i; el.querySelectorAll('.pal-item').forEach((x, i) => x.classList.toggle('hl', i === S.palHl)); };
      b.onclick = () => runPalette(+b.dataset.i);
    });
  }
  function runPalette(i) {
    const c = S.palShown?.[i]; if (!c) return;
    $('#palette').close();
    setTimeout(() => c.run(), 0);
  }

  // ---------- composer ----------
  function autosize() {
    const t = $('#input'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 280) + 'px';
    const v = S.current && S.views.get(S.current);
    $('#send').disabled = !(v?.busy) && !t.value.trim();
  }

  function bind() {
    $('#composer').onsubmit = (e) => { e.preventDefault(); const v = S.current && S.views.get(S.current); if (v?.busy) stop(); else send(); };
    const input = $('#input');
    input.addEventListener('input', () => { S.histIdx = -1; autosize(); checkMention(); });
    input.addEventListener('keydown', (e) => {
      if (mentionKeys(e)) return;
      if (promptKeys(e)) return;
      // An empty Enter never submits: while a chat runs it answers the open permission card instead (handled below).
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (input.value.trim()) send(); }
    });
    input.addEventListener('blur', () => setTimeout(() => { $('#mention-pop').hidden = true; }, 120));
    $('#mode-btn').onclick = openModeMenu;
    $('#model-btn').onclick = openModelPicker;
    $('#route-chip').onclick = openModelPicker;
    $('#scroll').addEventListener('scroll', updateJump, { passive: true });
    document.addEventListener('pointermove', (e) => {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const art = $('#hello:not([hidden]) .hello-art'); if (!art) return;
      const rect = $('.main').getBoundingClientRect();
      const x = Math.max(-1, Math.min(1, (e.clientX - (rect.left + rect.width * .68)) / (rect.width * .52)));
      const y = Math.max(-1, Math.min(1, (e.clientY - (rect.top + rect.height * .42)) / (rect.height * .52)));
      art.style.setProperty('--px', x.toFixed(3)); art.style.setProperty('--py', y.toFixed(3));
    }, { passive: true });
    $('#jump').onclick = () => stick(true);
    $('#mention-btn').onclick = () => { const i = $('#input'); const pos = i.selectionStart; const pre = i.value.slice(0, pos); i.value = pre + (pre && !/\s$/.test(pre) ? ' @' : '@') + i.value.slice(pos); i.focus(); const np = pos + (pre && !/\s$/.test(pre) ? 2 : 1); i.setSelectionRange(np, np); checkMention(); };
    $('#model-search').addEventListener('input', renderPicker);
    $('#model-search').addEventListener('keydown', pickerKeys);
    $('#mp-default').onclick = useForNewChats;
    $('#new-chat').onclick = newChat;
    $('#settings-btn').onclick = () => openSettings('keys');
    $('#folder-btn').onclick = () => openSettings('project');
    $('#settings-close').onclick = () => $('#settings').close();
    document.querySelectorAll('#tabs [data-tab]').forEach((b) => { b.onclick = () => showTab(b.dataset.tab); });
    $('#collapse').onclick = () => $('#app').classList.add('collapsed');
    $('#expand').onclick = () => { if (innerWidth <= 980) $('#app').classList.toggle('side-open'); else $('#app').classList.remove('collapsed'); };
    $('#preview-toggle').onclick = () => { if ($('#preview').hidden) openPanel(S.pv || 'files'); else closePanel(); };
    $('#pv-close').onclick = closePanel;
    document.querySelectorAll('#pv-tabs [data-pv]').forEach((b) => { b.onclick = () => openPanel(b.dataset.pv); });
    $('#chat-search').addEventListener('input', (e) => { S.chatQuery = e.target.value; renderChats(); });
    $('#export-btn').onclick = exportChat;
    $('#palette-btn').onclick = openPalette;
    const pin = $('#pal-input');
    pin.addEventListener('input', () => { S.palHl = 0; renderPalette(); });
    pin.addEventListener('keydown', (e) => {
      const n = S.palShown?.length || 0;
      if (e.key === 'ArrowDown') { e.preventDefault(); S.palHl = (S.palHl + 1) % Math.max(1, n); renderPalette(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); S.palHl = (S.palHl - 1 + Math.max(1, n)) % Math.max(1, n); renderPalette(); }
      else if (e.key === 'Enter') { e.preventDefault(); runPalette(S.palHl); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); $('#palette').close(); }
    });
    $('#palette').addEventListener('click', (e) => { if (e.target === $('#palette')) $('#palette').close(); });
    $('#threads').addEventListener('click', (e) => {
      const b = e.target.closest('.copy');
      if (b) { navigator.clipboard.writeText(b.closest('.codeblock').querySelector('code').innerText); b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1200); }
    });
    document.addEventListener('mousedown', (e) => {
      if (!e.target.closest('.pop, #model-btn, #mode-btn')) { $('#model-pop').hidden = true; $('#mode-pop').hidden = true; $('#model-btn').classList.remove('on'); $('#mode-btn').classList.remove('on'); }
      if (innerWidth <= 980 && !e.target.closest('.side, #expand')) $('#app').classList.remove('side-open');
    });
    S.typedAt = 0;
    document.addEventListener('keydown', () => { S.typedAt = Date.now(); }, true);
    document.addEventListener('keydown', (e) => {
      if ($('#settings').open || $('#handoff').open || $('#palette').open) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.shiftKey && e.key.toLowerCase() === 'p') { e.preventDefault(); openPalette(); return; }
      if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); openModelPicker(); return; }
      if (mod && e.key.toLowerCase() === 'b') { e.preventDefault(); toggleSidebar(); return; }
      if (mod && e.key.toLowerCase() === 'n') { e.preventDefault(); newChat(); return; }
      if (e.key === 'Tab' && e.shiftKey && !e.target.closest('.pop')) { e.preventDefault(); const k = Object.keys(MODES); setMode(k[(k.indexOf(modeOf()) + 1) % k.length]); return; }
      const v = S.current && S.views.get(S.current);
      const perm = v && [...v.el.querySelectorAll('.perm')].pop();
      if (perm && !e.target.closest('.pop') && (e.target === document.body || e.target.closest('.perm') || (e.target === $('#input') && !$('#input').value))) {
        if (e.key === 'Enter' && Date.now() - perm.dataset.at < 700) { e.preventDefault(); return; }
        if (e.key === 'Enter') { e.preventDefault(); perm.querySelector('[data-a="yes"]').click(); return; }
        if (e.key === 'Escape') { e.preventDefault(); perm.querySelector('[data-a="no"]').click(); return; }
      }
      if (e.key === 'Escape') {
        if (document.querySelector('.pop:not([hidden])')) { closePops(); return; }
        if (v?.busy) { e.preventDefault(); stop(); }
      }
    });
  }

  // ---------- start ----------
  async function start() {
    bind();
    // The link carries a code that works once. Swap it for the token and take it out of the address bar.
    const code = location.hash.slice(1);
    if (code) {
      history.replaceState(null, '', '/');
      try { token = (await api('/api/login', { code })).token; sessionStorage.setItem('conduit.token', token); } catch (e) { if (!token) toast(e.message); }
    }
    if (!token) { document.body.innerHTML = '<div class="hello"><h1>Open Conduit from its terminal</h1><p>Run <code>conduit app</code>. It opens this window with a private link.</p></div>'; return; }
    try { S.st = await api('/api/state'); } catch (e) { document.body.innerHTML = `<div class="hello"><h1>Can't reach Conduit</h1><p>${esc(e.message)}. Start it again with <code>conduit app</code>.</p></div>`; return; }
    $('#app-name').textContent = S.st.app;
    S.chats = S.st.chats;
    connect();
    newChat();
    renderChats();
    loadCatalog().catch(() => {});
    setInterval(async () => { try { const st = await api('/api/state'); S.st = st; if (!S.current) showHello(); refreshChrome(); } catch {} }, 60_000);
  }
  start();
})();
