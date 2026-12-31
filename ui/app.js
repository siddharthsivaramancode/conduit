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
    outline: ['Outline', 'list'], check: ['Check', 'test'], task: ['Helper', 'task'], todo: ['Plan', 'list'], todowrite: ['Plan', 'list'],
  };
  const MODES = {
    ask: ['Ask', 'Asks before it edits files or runs commands'],
    auto: ['Auto', 'Edits and runs commands without asking'],
    plan: ['Plan', 'Reads only, then writes a plan'],
  };

  const S = {
    st: null, chats: [], current: null, views: new Map(), catalog: null, catalogAt: 0,
    draft: { route: [], mode: 'ask' }, unread: new Set(), crew: new Map(),
    unfold: new Set(), chatQuery: '', histIdx: -1, histDraft: '', palHl: 0, palCmds: [], palShown: [],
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
  /** A short message. With an action it stays longer, so there is time to press Undo. */
  function toast(msg, action) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    if (action) { const b = h('button', 'mini'); b.type = 'button'; b.textContent = action.label; b.onclick = () => { t.hidden = true; action.run(); }; t.append(b); }
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, action ? 10_000 : 3200);
  }

  // ---------- names ----------
  /** What Claude Code says about one of its models: name, note, effort levels. */
  const claudeInfo = (m) => S.catalog?.find((g) => g.id === 'claude')?.info?.[m];
  /** The same for any model that comes with a membership. */
  const infoOf = (provider, m) => S.catalog?.find((g) => g.id === provider)?.info?.[m];
  const planModel = (m) => S.catalog?.find((g) => g.engine === 'member' && g.info?.[m])?.info[m].name || S.st?.providers.find((p) => p.engine === 'member' && p.id === m)?.name;
  const EFFORT = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' };
  const plainRoute = (route) => route.map(({ provider, model, effort }) => ({ provider, model, ...(effort ? { effort } : {}) }));
  const shortModel = (m) => m === 'default' ? 'Claude Code' : /^(opus|sonnet|haiku|fable)$/.test(m) || claudeInfo(m) ? claudeInfo(m)?.name || m[0].toUpperCase() + m.slice(1) : planModel(m) || String(m || '').split('/').pop().replace(/:free$/, '').replace(/-free$/, '');
  const provName = (id) => S.st?.providers.find((p) => p.id === id)?.name || id;
  const wireOf = (id) => S.st?.providers.find((p) => p.id === id)?.wire || '#eeeeee';
  /** What Conduit found out about a model: { state: ok, slow, down or gone, ms }. */
  const healthOf = (provider, model) => S.catalog?.find((g) => g.id === provider)?.health?.[model];
  const BAD = { slow: 'too slow right now', down: 'having problems', gone: 'not on your account', credit: 'needs credit there' };
  const firstGood = (route) => route.find((r) => r.twin || !BAD[healthOf(r.provider, r.model)?.state]) || route[0];
  /** Why a model on the route will not answer itself. The same model elsewhere may stand in for it. */
  const troubleOf = (r) => { const bad = BAD[healthOf(r.provider, r.model)?.state]; return !bad ? '' : r.twin ? `through ${provName(r.twin.provider)}` : bad; };
  const routeKey = (r) => `${r.provider}/${r.model}`;
  /** The route as rows for the wiring diagram: which model is live, and which were skipped and why. */
  function wireRows(max = 5) {
    const v = S.current ? view(S.current) : null, route = routeOf();
    const live = v?.via && route.some((r) => routeKey(r) === routeKey(v.via)) ? routeKey(v.via) : route[0] && routeKey(firstGood(route));
    return route.slice(0, max).map((r) => ({ name: provName(r.provider), model: shortModel(r.model), wire: wireOf(r.provider), live: routeKey(r) === live, down: v?.down.get(routeKey(r)) || troubleOf(r), ok: !!r.twin }));
  }
  const routeOf = () => (S.current ? view(S.current).route : S.draft.route) || [];
  const modeOf = () => (S.current ? view(S.current).mode : S.draft.mode) || 'ask';
  const fmtTokens = (n) => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k' : String(n));

  // ---------- the workspace around the chat ----------
  let brain = null;
  const ide = window.createIde({
    $, h, esc, api, toast, ICON, state: () => S.st,
    addToPrompt(text) { const i = $('#input'); i.value += (i.value && !/\s$/.test(i.value) ? ' ' : '') + text; autosize(); if (ide.view === 'code') ide.setView('split'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); },
    onLayout() { closePops(); brain?.layout(); },
    trace: (p) => brain?.trace(p), onRecall: (id) => brain.recall(id),
  });
  brain = window.createBrain({ $, h, esc, api, toast, ide, state: () => S.st, wireOf, openChat: (id) => selectChat(id), onList: () => renderChats(), chatOf: (id) => S.chats.find((c) => c.id === id), rowOf: (id) => { const e = $(`#chat-list [data-id="${CSS.escape(id)}"]`); if (!e?.offsetParent) return null; const r = e.getBoundingClientRect(), l = $('#chat-list').getBoundingClientRect(), y = r.top + r.height / 2; return y > l.top && y < l.bottom ? e : null; }, addToPrompt: (t) => { const i = $('#input'); i.value = t + i.value; autosize(); i.focus(); } });

  // ---------- chat views ----------
  function view(id) {
    let v = S.views.get(id);
    if (!v) {
      v = { id, el: h('div', 'thread'), turn: null, busy: false, route: [], mode: 'ask', title: 'New chat', tools: new Map(), loaded: false, usage: { prompt: 0, completion: 0 }, context: 0, via: null, down: new Map(), queue: [], held: false };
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
    const b = block(v, 'text'); working(v);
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
      $('.open-file', d).onclick = () => ide.openFile(diff.path);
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
    t = { ...t, target: rel(t.target) }; working(v);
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
      const bad = String(t.result || '').match(/^Syntax error in this file now, line (\d+): (.+)\. Fix it/m);
      meta.innerHTML = `${bad ? `<span class="broke" title="${esc(bad[2])}">Broken at line ${bad[1]}</span>` : ''}<span class="plus">+${s.add}</span><span class="minus">−${s.del}</span>`;
    } else if (!t.ok) meta.textContent = /Plan mode|said no|not allowed|denied/i.test(t.result) ? 'Blocked' : 'Failed';
    else meta.textContent = summary(t);
    if (!$('.detail', rec.el).hidden) fillDetail(rec);
  }
  function summary(t) {
    const r = String(t.result || '');
    if (t.name === 'check') return 'Passed';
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

  /** Several models failing in a row is one event for the reader, so it stays one line. The reasons are in its tooltip. */
  function switched(v, d) {
    const t = v.turn || newTurn(v), last = [...t.root.querySelectorAll('.notice, .tool, .answer')].pop(), same = last && last === t.swap?.el;
    const from = [...(same ? t.swap.from : []), ...(d.from ? [{ ...d.from, why: d.reason || 'problem' }] : [])], names = [...new Set(from.map((r) => shortModel(r.model)))];
    const say = `${names.length ? `${names.length < 3 ? names.map((n) => `<b>${esc(n)}</b>`).join(' and ') : `<b>${esc(names[0])}</b> and ${names.length - 1} more`} could not answer${names.length === 1 ? `: ${esc(from.at(-1).why)}` : ''}. ` : ''}Now on <b>${esc(shortModel(d.to?.model))}</b> through ${esc(provName(d.to?.provider))}`;
    if (same) last.lastChild.innerHTML = say; else notice(v, say);
    const el = same ? last : [...t.root.querySelectorAll('.notice')].pop(); el.title = from.map((r) => `${shortModel(r.model)} on ${provName(r.provider)}: ${r.why}`).join('\n'); t.swap = { el, from };
  }

  function permission(v, p) {
    const t = v.turn || newTurn(v);
    if (t.cur?.type === 'text') finishText(t.cur);
    t.cur = null;
    if (v.el.querySelector(`.perm[data-pid="${CSS.escape(p.id)}"]`)) return;
    const card = h('div', 'perm');
    const a = p.args || {};
    let title = 'Allow this?', preview = '';
    if (p.tool === 'edit_file' || p.tool === 'write_file') {
      title = `${p.tool === 'edit_file' ? 'Edit' : p.old !== undefined ? 'Replace' : 'Write'} <code>${esc(p.target)}</code>?`;
      const r = window.linediff.html(p.tool === 'edit_file' ? a.old_string : p.old || '', p.tool === 'edit_file' ? a.new_string : a.content);
      preview = `<div class="diffbox"><div class="dh">${ICON.file}<span>${esc(p.target)}</span><span class="plus">+${r.add}</span><span class="minus">−${r.del}</span></div>${r.html}</div>`;
    } else if (p.kind === 'run') { title = p.tool === 'check' ? 'Check the changes with this command?' : 'Run this command?'; preview = `<pre>${esc(a.command || p.target)}</pre>`; }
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
  /** Turn a question into one line that says how it was answered, here, in another window, or by stopping. */
  function settle(card, a) {
    if (!card?.classList.contains('perm')) return;
    const what = card.querySelector('.ph span').innerHTML.replace(/\?$/, '');
    card.className = 'perm-done' + (a === 'no' ? ' no' : '');
    card.innerHTML = `${ICON.shield}<span>${a === 'no' ? 'Not allowed' : 'Allowed'}: ${what}${a === 'always' ? ' (for the rest of this chat)' : ''}</span>`;
  }
  async function answer(v, pid, a, card) {
    settle(card, a);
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
    const el = h('div', 'working', '<span class="spin"></span><span class="wl">Working</span><span class="t"></span>');
    t.working = { el, timer: setInterval(() => { $('.t', el).textContent = `${Math.round((Date.now() - t.started) / 1000)}s · Esc to stop`; }, 1000) };
    $('.t', el).textContent = '0s · Esc to stop';
    t.root.append(el);
  }
  function keepWorkingLast(v) { const w = v.turn?.working; if (w) v.turn.root.append(w.el); }

  const working = (v, text = 'Working') => { const w = v.turn?.working && $('.wl', v.turn.working.el); if (w && w.textContent !== text) w.textContent = text; };

  /** What an answer changed, with one button that puts it all back. */
  function changedRow(v, d) {
    const n = d.changed.length, el = h('div', 'changed', `<span>${n} file${n === 1 ? '' : 's'} changed</span>${d.changed.slice(0, 4).map((f) => `<button class="mini" type="button" data-f="${esc(f)}" title="Open ${esc(f)}">${esc(f.split(/[\\/]/).pop())}</button>`).join('')}${n > 4 ? `<span>and ${n - 4} more</span>` : ''}<span class="grow"></span><button class="mini" type="button" data-undo>Undo</button>`);
    el.querySelectorAll('[data-f]').forEach((b) => { b.onclick = () => ide.openFile(b.dataset.f); });
    const u = $('[data-undo]', el); u.title = 'Put these files back to how they were before this answer';
    u.onclick = async () => {
      u.disabled = true;
      try {
        const r = await api('/api/chat/undo', { id: v.id, turn: d.turn });
        u.remove(); el.firstChild.textContent = r.undone.length ? `Undone: ${r.undone.length} file${r.undone.length === 1 ? '' : 's'}` : 'Not undone';
        if (r.kept.length) toast(`Left ${r.kept.map((f) => f.split(/[\\/]/).pop()).join(', ')} alone, because it changed again since`);
        ide.refresh();
      } catch (e) { u.disabled = false; toast(e.message); }
    };
    return el;
  }

  function finishTurn(v, d) {
    const t = v.turn; if (!t) return;
    if (t.cur?.type === 'text') finishText(t.cur);
    setWorking(v, false);
    if (d?.usage) v.usage = { prompt: d.usage.prompt || 0, completion: d.usage.completion || 0 };
    const parts = [];
    if (d?.via) parts.push(esc(shortModel(d.via.model)) + ((d.via.provider === 'claude' && d.via.model === 'default') || d.via.provider === d.via.model ? '' : ` <span>· ${esc(provName(d.via.provider))}</span>`));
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
    if (!d?.history && v.context > 60_000) {
      const b = h('button', 'copy-ans', 'Shorten chat'); b.type = 'button'; b.title = 'This chat is getting long. Turn the earlier part into notes, so it fits small models and uses less of your limits';
      b.onclick = () => compactChat(v); foot.append(b);
    }
    t.root.after(foot);
    if (d?.changed?.length) foot.after(changedRow(v, d));
    v.el.querySelectorAll('.perm').forEach((c) => settle(c, 'no'));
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
    b.title = 'Undo what this answer changed and run your message again';
    b.onclick = () => regenerate(v);
    const o = h('button', 'regen-ans', 'Try another model'); o.type = 'button';
    o.title = 'Undo what this answer changed and give the same message to a different model';
    o.onclick = (e) => otherModel(v, e);
    foot.append(b, o);
  }
  /** Models worth a second opinion: the rest of the route first, then one from every other provider that is ready. */
  async function otherModel(v, e) {
    const at = { preventDefault() {}, clientX: e.clientX, clientY: e.clientY, currentTarget: e.currentTarget };
    try { await loadCatalog(); } catch (x) { return toast(x.message); }
    if (v.busy) return;
    const used = v.via || v.route[0], list = [], add = (r) => { const k = routeKey(r); if (used && k === routeKey(used)) return; if (!list.some((x) => routeKey(x) === k)) list.push(r); };
    const groups = (S.catalog || []).filter((g) => g.ready), okay = (g, m) => !g.community?.includes(m) && !BAD[g.health?.[m]?.state];
    for (const r of v.route) { const g = groups.find((x) => x.id === r.provider); if (g && okay(g, r.model)) add({ provider: r.provider, model: r.model }); }
    for (const g of groups) { const m = g.models.find((x) => okay(g, x) && !(used?.provider === g.id && used.model === x)); if (m && !list.some((x) => x.provider === g.id)) add({ provider: g.id, model: m }); }
    if (!list.length) return toast('No other model is ready. Add a key or link a membership in Settings');
    ide.menu(at, [{ title: 'Same message, only this once' }, ...list.slice(0, 9).map((r) => ({ label: shortModel(r.model), note: provName(r.provider), run: () => regenerate(v, undefined, undefined, r) }))]);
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
  async function regenerate(v, text, ub, first) {
    if (!v || v.busy || v.asking) return;
    ub = ub || [...v.el.querySelectorAll('.msg.user')].pop();
    if (!ub) return;
    const next = text === undefined ? (ub._text || '') : String(text).trim();
    if (!next) return;
    let plan; v.asking = true;
    try { plan = await api('/api/chat/regenerate', { id: v.id, check: true }); } catch (e) { return toast(e.message); } finally { v.asking = false; }
    if (v.busy) return;
    if (plan.touched.length && !(await ide.ask({ title: 'Run it again?', text: `${plan.touched.join(', ')} changed again after this answer, so ${plan.touched.length === 1 ? 'it stays as it is' : 'those files stay as they are'} now. Everything else the answer changed is put back.`, buttons: [{ label: 'Cancel', value: false }, { label: 'Run again', value: true, kind: 'primary' }] }))) return;
    if (plan.lost) toast('File changes from before Conduit was last opened stay as they are');
    else if (plan.ran) toast('Files are put back. What its commands did is not undone');
    let n = ub.nextElementSibling;
    while (n) { const after = n.nextElementSibling; if (!n.classList.contains('crew-out')) n.remove(); n = after; }
    if (text !== undefined) { ub._text = next; const b = $('.bubble', ub); if (b) b.textContent = next; }
    v.el.querySelectorAll('.turn-foot .regen-ans').forEach((b) => b.remove());
    v.turn = null;
    v.busy = true;
    newTurn(v); setWorking(v, true);
    refreshChrome(); renderChats(); stick(true);
    try { await api('/api/chat/regenerate', { id: v.id, text, first }); ide.refresh(); }
    catch (e) { v.busy = false; setWorking(v, false); errorCard(v, e.message); finishTurn(v, {}); refreshChrome(); renderChats(); }
  }

  /** Turn everything before the last exchange into short notes, so a long chat fits small models again. */
  async function compactChat(v) {
    if (!v || v.busy) return toast(v ? 'Wait for the answer to finish' : 'Open a chat first');
    v.busy = true; const t = newTurn(v); setWorking(v, true); working(v, 'Writing notes on the earlier messages');
    refreshChrome(); renderChats(); if (v.id === S.current) stick(true);
    let done = null, why = '';
    try { done = await api('/api/chat/compact', { id: v.id }); } catch (e) { why = e.message; }
    v.busy = false; setWorking(v, false); t.root.remove(); if (v.turn === t) v.turn = null;
    if (done) { v.context = 0; v.loaded = false; if (S.current === v.id) await selectChat(v.id); toast('Chat shortened. The full version is kept in your chats'); } else toast(why);
    refreshChrome(); renderChats(); renderQueue(); next(v);
  }

  /** Rebuild a chat from its saved messages. */
  function renderHistory(v, messages, turns = []) {
    v.el.replaceChildren(); v.tools.clear(); v.turn = null;
    const results = new Map();
    for (const m of messages) if (m.role === 'tool') results.set(m.tool_call_id, String(m.content ?? ''));
    let lastVia = null, asked = null;
    const end = () => finishTurn(v, { via: lastVia, history: true, ...turns.find((t) => asked && t.turn === asked) });
    const close = () => { if (v.turn) end(); lastVia = null; };
    for (const m of messages) {
      if (m.auto || /^\(I undid/.test(m.content)) {
        if (/^\(I undid/.test(m.content)) { close(); v.el.append(h('div', 'changed', '<span>You undid file changes here</span>')); }
        else if (m.summary) {
          const d = h('details', 'think kept'); d.innerHTML = `<summary>${ICON.chev}<span>Earlier messages, as notes</span></summary><div class="tbody"></div>`;
          $('.tbody', d).textContent = m.content.replace(/^\([^\n]*\)\n/, ''); v.el.append(d);
        } else if (m.check && v.turn) {
          const id = `check-${v.tools.size}`, body = m.content.match(/<check-output>\n([\s\S]*)\n<\/check-output>/)?.[1];
          addTool(v, { id, name: 'check', target: m.check.command }); toolDone(v, { id, name: 'check', target: m.check.command, ok: m.check.ok, result: body || 'It passed.' });
        }
        continue;
      }
      if (m.role === 'user') { close(); asked = m.turn; userBubble(v, String(m.content ?? '')); continue; }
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
      if (!v.busy) end();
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
    const starts = ['Explain this project', 'Find and fix a bug', 'Review my last changes'];
    const setup = S.st && !S.st.providers.some((p) => p.ready && !p.local && !p.engine);
    hello.innerHTML = `
      ${first ? `<p class="hello-sub">Your message goes to the lit one. If it can't answer, the next one takes over.</p>${window.wiring(wireRows())}` : '<p class="hello-sub">Pick a model to start. OpenCode\'s free models need no key once OpenCode is installed.</p>'}
      ${setup ? '<p class="setup">No cloud keys yet. <button type="button" data-k>Add a free key</button> for NVIDIA NIM, OpenRouter, Groq, Gemini and more.</p>' : ''}
      <div class="starts">${starts.map((t) => `<button type="button">${esc(t)}</button>`).join('')}</div>`;
    hello.querySelectorAll('.starts button').forEach((b) => { b.onclick = () => { $('#input').value = b.textContent; autosize(); $('#input').focus(); }; });
    const k = $('[data-k]', hello); if (k) k.onclick = () => openSettings('keys');
    hello.hidden = false;
  }

  async function selectChat(id) {
    closePops();
    $('#app').classList.remove('side-open');
    if (id) ide.talk('chat');
    S.current = id;
    S.unread.delete(id);
    $('#hello')?.setAttribute('hidden', '');
    for (const v of S.views.values()) v.el.hidden = v.id !== id;
    if (!id) { showHello(); refreshChrome(); renderChats(); renderQueue(); return; }
    const v = view(id);
    v.el.hidden = false;
    if (!v.loaded) {
      const c = S.chats.find((x) => x.id === id);
      if (c && !c.open) await api('/api/chat/open', { id });
      const hst = await api('/api/chat/history', { id });
      Object.assign(v, { route: hst.route, mode: hst.mode, busy: hst.busy, title: hst.title || 'New chat', loaded: true, usage: hst.usage || { prompt: 0, completion: 0 } });
      renderHistory(v, hst.messages, hst.turns);
      if (v.busy) { if (!v.turn) newTurn(v); setWorking(v, true); }
      for (const p of hst.asks || []) permission(v, p);
    }
    renderQueue();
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

  const picker = window.createPicker(() => renderChats());
  function dayGroup(t) {
    const day = (d) => new Date(d).setHours(0, 0, 0, 0), ago = Math.round((day(Date.now()) - day(t)) / 86_400_000);
    return ago <= 0 ? 'Today' : ago === 1 ? 'Yesterday' : ago < 7 ? 'This week' : ago < 31 ? 'This month' : 'Older';
  }
  function renderChats() {
    const ul = $('#chat-list'), top = ul.scrollTop;
    if (ul.querySelector('.rename')) return;
    ul.replaceChildren();
    const q = (S.chatQuery || '').trim().toLowerCase(), known = new Map(brain.chats.map((c) => [c.id, c]));
    const rows = S.chats.filter((c) => !q || known.has(c.id) || String(c.title || 'New chat').toLowerCase().includes(q))
      .map((c) => ({ ...c, chat: c, updated: known.get(c.id)?.updated || c.updated || Date.now(), wire: known.has(c.id) ? brain.colour(known.get(c.id)) : c.via ? wireOf(c.via.provider) : '#c4c4c4' }));
    const mine = new Set(rows.map((c) => c.id));
    // Claude Code's own chats, and on a search the Conduit chats of other folders, can be read but not deleted here.
    for (const c of brain.chats) if (!mine.has(c.id)) rows.push({ ...c, read: true, wire: brain.colour(c) });
    const list = rows.sort((a, b) => b.updated - a.updated).slice(0, 400), order = list.filter((c) => !c.read).map((c) => c.id); picker.keep(order);
    if (!list.length && !brain.more) ul.append(h('li', 'none', !brain.loaded ? 'Reading your chats' : q ? 'No chat mentions that' : 'No chats yet. Ask for something on the right.'));
    let group = '';
    for (const c of list) {
      const g = dayGroup(c.updated);
      if (g !== group) { group = g; ul.append(h('li', 'day', g)); }
      const sel = picker.set.has(c.id), v = S.views.get(c.id), busy = v ? v.busy : c.busy;
      const li = h('li', 'chat-row' + (sel ? ' sel' : '')); li.dataset.id = c.id; li.style.setProperty('--w', c.wire);
      li.onmouseenter = () => brain.light(c.id); li.onmouseleave = () => brain.light(null);
      const b = h('button', 'chat-item' + (c.id === (brain.picked || S.current) ? ' on' : ''), `${picker.on && !c.read ? '<i class="tick"></i>' : `<i class="src ${c.source === 'claude' ? 'claude' : ''}"></i>`}<span class="t">${esc(c.title || 'New chat')}</span>${c.asking ? '<span class="asks">Needs you</span>' : busy ? '<span class="spin"></span>' : S.unread.has(c.id) ? '<span class="unread"></span>' : `<span class="m">${esc(brain.ago(c.updated))}</span>`}`);
      b.type = 'button'; b.title = `${c.title || 'New chat'}\n${c.source === 'claude' ? 'Claude Code' : 'Conduit'}${c.read && !c.here && c.folder ? `, ${c.folder}` : ''}`;
      ul.append(li); li.append(b);
      if (c.read) { b.disabled = picker.on; b.onclick = () => { ide.showMind(); brain.pick(c.id); }; continue; }
      if (picker.on) b.setAttribute('aria-pressed', sel);
      b.onclick = (e) => { if (!picker.click(e, c.id, order)) { if (brain.picked) brain.pick(brain.picked); selectChat(c.id).catch((x) => toast(x.message)); } };
      b.onkeydown = (e) => { if (e.key === 'Delete') { e.preventDefault(); deleteChats(picker.set.size ? [...picker.set] : [c.id]); } else if (e.key === 'Escape' && picker.on) { e.stopPropagation(); picker.stop(); } };
      li.oncontextmenu = (e) => {
        const many = picker.set.size > 1 && sel ? [...picker.set] : [c.id];
        ide.menu(e, [many.length === 1 && { label: 'Rename', run: () => startRename(li, c.chat) }, { label: 'Select several', run: () => { picker.on = true; picker.set.add(c.id); picker.anchor = c.id; renderChats(); } }, '-', { label: many.length > 1 ? `Delete ${many.length} chats` : 'Delete', danger: true, run: () => deleteChats(many) }]);
      };
      if (!picker.on) {
        const acts = h('span', 'chat-acts');
        const ren = h('button', 'chat-act', ICON.edit); ren.type = 'button'; ren.title = 'Rename'; ren.setAttribute('aria-label', 'Rename chat');
        const del = h('button', 'chat-act', ICON.x); del.type = 'button'; del.title = 'Delete'; del.setAttribute('aria-label', 'Delete chat');
        ren.onclick = (e) => { e.stopPropagation(); startRename(li, c.chat); };
        del.onclick = (e) => { e.stopPropagation(); deleteChats([c.id]); };
        acts.append(ren, del); li.append(acts);
      }
    }
    if (brain.more) ul.append(h('li', 'none', `Reading ${brain.more} more`));
    $('#chats-pick').classList.toggle('on', picker.on); $('#chats-pick').disabled = !S.chats.length;
    ide.selBar($('#chats-sel'), picker, order, [{ label: `Delete ${picker.set.size || ''}`.trim(), kind: 'danger', run: () => deleteChats([...picker.set]) }]);
    ul.scrollTop = top; brain.wake(); renderClaude();
  }

  // ---------- Claude Code ----------
  async function loadClaude() { try { S.claude = await api('/api/claude'); } catch {} renderClaude(); }
  /** One line under the chats: what is missing, or a way in. */
  function renderClaude() {
    const c = S.claude, box = $('#cc'); box.hidden = !c?.installed || picker.on; if (box.hidden) return;
    const [say, label, run] = !c.signedIn ? ['Claude Code is not signed in. Run "claude" in a terminal, sign in, then check again.', 'Check again', loadClaude]
      : c.chats && c.board ? ['', 'New Claude chat', claudeChat]
        : ['Chat with Claude on your own plan. Connecting lists your Claude Code chats, which stay on this computer, and gives Claude the team board.', 'Connect Claude Code', connectClaude];
    box.replaceChildren(); if (say) { const p = h('p'); p.textContent = say; box.append(p); }
    const b = h('button', 'btn'); b.type = 'button'; b.append(h('i', 'src claude'), label); b.disabled = !!S.claudeBusy; b.onclick = run; box.append(b);
  }
  async function connectClaude() {
    S.claudeBusy = true; renderClaude();
    try { S.claude = await api('/api/claude/connect', {}); toast(!S.claude.signedIn ? 'Sign in first: run "claude" in a terminal' : S.claude.board ? 'Claude Code is connected' : 'Its chats are connected, but the team board could not be linked'); brain.load(); } catch (e) { toast(e.message); }
    S.claudeBusy = false; renderClaude(); if ($('#settings').open) showTab('keys');
  }
  function claudeChat() {
    if (S.claude && !S.claude.installed) return toast('Claude Code is not installed on this computer');
    newChat(); setRoute([{ provider: 'claude', model: 'default' }, ...S.draft.route.filter((r) => r.provider !== 'claude')]); ide.talk('chat'); $('#input').focus();
  }

  function startRename(li, c) {
    if (li.querySelector('.rename')) return;
    const inp = h('input', 'rename'); inp.value = c.title || 'New chat'; inp.maxLength = 80;
    li.classList.add('renaming'); li.replaceChildren(inp); li.oncontextmenu = null; inp.focus(); inp.select();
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
      inp.classList.remove('rename'); renderChats(); refreshChrome();
    };
    inp.onkeydown = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
    };
    inp.onblur = () => finish(true);
  }

  /** Delete one chat or many. No question first, because Undo brings them back. */
  async function deleteChats(ids) {
    if (!ids.length) return;
    try {
      const r = await api('/api/chat/delete', { ids });
      const stay = new Set(ids.filter((id) => S.views.get(id)?.busy));
      const gone = new Set(ids.filter((id) => !stay.has(id)));
      S.chats = S.chats.filter((x) => !gone.has(x.id));
      for (const id of gone) { S.views.get(id)?.el.remove(); S.views.delete(id); }
      picker.stop();
      if (gone.has(S.current)) { S.current = null; newChat(); }
      renderChats(); refreshChrome();
      ide.undoable(`Deleted ${r.count} chat${r.count === 1 ? '' : 's'}${r.busy ? `. ${r.busy} still working, so kept` : ''}`, r.undo);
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
    const first = r.find((x) => v?.via && routeKey(x) === routeKey(v.via)) || firstGood(r);
    const rows = wireRows();
    const hot = rows.find((x) => x.live)?.wire || '#eeeeee';
    document.documentElement.style.setProperty('--live', hot);
    $('#model-label').textContent = first ? shortModel(first.model) + (first.effort ? `, ${EFFORT[first.effort].toLowerCase()}` : '') : 'Pick a model';
    $('#model-btn').title = first ? `${first.model} on ${provName(first.provider)}${r.length > 1 ? `, ${r.length} models on the route` : ''} (Ctrl K)` : 'Pick a model (Ctrl K)';
    $('.mdot', $('#model-btn')).className = 'mdot' + (first && first.ready === false ? ' off' : '');
    brain.base(S.current); brain.busy(S.chats.filter((c) => S.views.get(c.id)?.busy ?? c.busy).map((c) => c.id));
    const usage = v ? v.usage : null;
    const total = usage ? (usage.prompt || 0) + (usage.completion || 0) : 0;
    const chip = $('#usage-chip');
    chip.hidden = !total;
    if (total) {
      chip.textContent = `${fmtTokens(total)} tok`;
      chip.title = `This chat: prompt ${fmtTokens(usage.prompt || 0)}, reply ${fmtTokens(usage.completion || 0)}${v.context ? `, context ${fmtTokens(v.context)}` : ''}`;
    }
    $('#export-btn').disabled = !v;
    const busy = !!v?.busy, more = busy && !!$('#input').value.trim();
    $('#progress').classList.toggle('on', busy);
    const send = $('#send');
    send.classList.toggle('stop', busy && !more);
    send.title = more ? 'Send when this answer is done (Enter)' : busy ? 'Stop (Esc)' : 'Send (Enter)'; send.setAttribute('aria-label', send.title);
    send.disabled = !busy && !$('#input').value.trim();
    $('#foot').textContent = first ? MODES[mode][1] : 'Pick a model to start';
    const folder = S.st?.cwd || '';
    $('#folder-name').textContent = folder.split(/[\\/]/).filter(Boolean).pop() || folder;
    $('#folder-btn').title = `${folder}\nChange project folder`;
  }

  // ---------- sending ----------
  async function send() {
    const input = $('#input');
    const text = input.value.trim();
    if (!text) return;
    if (/^\/compact$/i.test(text)) { input.value = ''; autosize(); return compactChat(S.current && S.views.get(S.current)); }
    const cmd = text.match(/^\/(model|effort)(?:\s+(.+))?$/i);
    if (cmd) { // one at a time, in the order typed
      input.value = ''; autosize(); if (!S.catalog) toast('Finding models…');
      const mine = S.cmds = (S.cmds || Promise.resolve()).then(() => (cmd[1].toLowerCase() === 'model' ? modelByName(cmd[2] || '') : effortByName(cmd[2] || ''))).catch((e) => toast(e.message)).then(() => { if (S.cmds === mine) S.cmds = null; });
      return mine;
    }
    // A message typed straight after "/model" goes to the model that was asked for.
    if (S.cmds) { if (S.held) return; S.held = true; while (S.cmds) await S.cmds; S.held = false; if (input.value.trim() !== text) return; }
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
      input.value = ''; autosize();
      if (v.busy) { v.queue.push(text); renderQueue(); refreshChrome(); return; } // sent when this answer is done
      await deliver(v, text);
    } catch (e) { toast(e.message); }
  }
  async function deliver(v, text) {
    userBubble(v, text);
    if (v.title === 'New chat') v.title = text.slice(0, 60);
    v.busy = true; v.held = false;
    newTurn(v); setWorking(v, true);
    refreshChrome(); renderChats(); renderQueue(); if (v.id === S.current) stick(true);
    try { await api('/api/chat/send', { id: v.id, text }); } catch (e) {
      toast(e.message);
      v.busy = false; setWorking(v, false); errorCard(v, e.message); finishTurn(v, {}); v.held = true; refreshChrome(); renderChats(); renderQueue();
    }
  }
  /** Messages typed while an answer is running. After a stop or an error they wait, because the plan may have changed. */
  function renderQueue() {
    const box = $('#queue'), v = S.current && S.views.get(S.current), list = v?.queue || [];
    box.hidden = !list.length; box.replaceChildren();
    if (!list.length) return;
    const head = h('div', 'qh', `<span>${v.held ? 'Waiting, because the last answer did not finish' : 'Next, when this answer is done'}</span><span class="grow"></span>`);
    if (v.held && !v.busy) { const b = h('button', 'mini', 'Send now'); b.type = 'button'; b.onclick = () => next(v, true); head.append(b); }
    box.append(head);
    list.forEach((text, i) => {
      const row = h('div', 'qrow', '<span class="qt"></span><button class="mini" type="button">Edit</button><button class="mini" type="button">Remove</button>'), [edit, del] = row.querySelectorAll('button');
      $('.qt', row).textContent = text;
      edit.onclick = () => { v.queue.splice(i, 1); const inp = $('#input'); inp.value = text + (inp.value ? '\n' + inp.value : ''); autosize(); inp.focus(); renderQueue(); };
      del.onclick = () => { v.queue.splice(i, 1); renderQueue(); };
      box.append(row);
    });
  }
  function next(v, now) { if (v.queue.length && !v.busy && (now || !v.held)) deliver(v, v.queue.shift()); }
  async function stop() {
    if (!S.current) return;
    try { await api('/api/chat/abort', { id: S.current }); } catch (e) { toast(e.message); }
  }

  // ---------- events ----------
  function connect() {
    // A plain request instead of EventSource, because EventSource can only send the token in the address.
    let lost = false;
    (async () => {
      for (;;) {
        try {
          const res = await fetch('/api/events', { headers: { 'x-conduit-token': token } });
          if (res.status === 401) { $('#foot').textContent = 'Conduit was restarted. Close this window and run conduit app again.'; return; }
          if (!res.ok) throw new Error(String(res.status));
          // Whatever happened while the line was down is read again from the chat itself.
          if (lost) { lost = false; for (const x of S.views.values()) x.loaded = false; if (S.current) selectChat(S.current).catch(() => {}); }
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
        lost = true;
        $('#foot').textContent = 'Lost the connection to the app. Retrying…';
        await new Promise((r) => setTimeout(r, 1500));
      }
    })();
  }
  function onEvent({ type, chat, data }) {
    if (type === 'chats') { S.chats = data; for (const c of data) { const v = S.views.get(c.id); if (v && c.title) v.title = c.title; } renderChats(); if (S.current) refreshChrome(); return; }
    if (type.startsWith('crew_')) { if (type === 'crew_done') { ide.refresh(); brain.reload(); } return crewEvent(type, data); }
    if (type.startsWith('team_')) return brain.onEvent(type, data);
    if (type.startsWith('term_')) return ide.onEvent(type, data);
    if (!chat) return;
    const v = S.views.get(chat);
    if (!v) return;
    switch (type) {
      case 'text': addText(v, data); break;
      case 'think': addThink(v, data); break;
      case 'tool': addTool(v, data); break;
      case 'tool_output': toolOutput(v, data); break;
      case 'tool_done': toolDone(v, data); if (/edit|write|shell|bash|patch/.test(data.name || '')) ide.refresh(); break;
      case 'permission': permission(v, data); if (chat !== S.current) { S.unread.add(chat); renderChats(); } break;
      case 'answered': settle(v.el.querySelector(`.perm[data-pid="${CSS.escape(data.id)}"]`), data.answer); break;
      case 'wait': if (!v.turn) newTurn(v); setWorking(v, true); working(v, `Every model is at its limit. Trying ${shortModel(data.via?.model)} again in ${data.seconds}s`); break;
      case 'notice': notice(v, esc(data.message || '')); break;
      case 'switch':
        if (data.from) v.down.set(routeKey(data.from), data.reason || 'skipped');
        if (data.to) { v.via = data.to; v.down.delete(routeKey(data.to)); if (v.turn) paintHead(v.turn.root, v.via); }
        refreshChrome();
        // The next model writes this part again, so the broken half goes.
        if (data.partial && v.turn?.cur?.type === 'text') { const c = v.turn.cur; cancelAnimationFrame(c.pending); v.turn.text = v.turn.text.slice(0, -c.raw.length); c.el.remove(); v.turn.cur = null; }
        working(v); switched(v, data); break;
      case 'step': if (data?.via) { v.via = data.via; if (v.turn) paintHead(v.turn.root, v.via); refreshChrome(); } break;
      case 'usage': v.context = data?.context || 0; break;
      case 'done':
        { const root = v.turn?.root; v.busy = false; finishTurn(v, data);
        if (data?.via) { v.via = data.via; v.down.delete(routeKey(data.via)); if (root) paintHead(root, v.via); }
        if (chat !== S.current) S.unread.add(chat);
        v.held = !!data?.aborted; refreshChrome(); renderChats(); renderQueue(); ide.refresh(); brain.reload(); setTimeout(() => next(v), 0); break; }
      case 'error':
        v.busy = false; setWorking(v, false); errorCard(v, data.message); finishTurn(v, { changed: data.changed, turn: data.turn });
        v.held = true; refreshChrome(); renderChats(); renderQueue(); break;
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
    } else { S.draft.mode = m; if (S.st) S.st.mode = m; api('/api/defaults', { mode: m }).catch((e) => toast(e.message)); } // chosen before a chat starts, so it is the usual mode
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
  /** "/model opus" picks the closest name. Anything unclear opens the menu with that search. */
  async function modelByName(name) {
    const q = name.trim().toLowerCase();
    if (q) {
      try { await loadCatalog(); } catch (e) { return toast(e.message); }
      const all = [...(S.catalog || [])].filter((g) => g.ready).sort((a, b) => (b.id === 'claude') - (a.id === 'claude')).flatMap((g) => g.models.filter((m) => !g.community?.includes(m) && !BAD[g.health?.[m]?.state]).map((m) => ({ provider: g.id, model: m, say: (g.info?.[m]?.name || m).toLowerCase() })));
      const exact = all.find((x) => x.model.toLowerCase() === q || x.say === q), near = all.filter((x) => x.say.includes(q) || x.model.toLowerCase().includes(q)), hit = exact || (near.length === 1 ? near[0] : null);
      if (hit) { if (await pickModel(hit)) toast(`Using ${shortModel(hit.model)}`); return; }
    }
    if ($('#model-pop').hidden) await openModelPicker();
    $('#model-search').value = name.trim(); renderPicker();
  }
  function effortByName(name) {
    const q = name.trim().toLowerCase(), k = Object.keys(EFFORT).find((e) => e === q || EFFORT[e].toLowerCase() === q), first = routeOf()[0];
    if (!infoOf(first?.provider, first?.model)?.efforts?.length) return toast('This model has no effort setting');
    if (!k && !/^(usual|default|auto)$/.test(q)) return openModelPicker();
    return setEffort(k || '');
  }
  /** Put a model first on the route. The one it replaces goes, the fallbacks stay. */
  async function pickModel({ provider, model }) {
    const now = routeOf(), same = (r) => r.provider === provider && r.model === model, rest = now.filter((r) => !same(r));
    const effort = now[0]?.provider === provider && infoOf(provider, model)?.efforts?.includes(now[0].effort) ? now[0].effort : now.find(same)?.effort;
    return setRoute([{ provider, model, ...(effort ? { effort } : {}) }, ...rest.slice(rest.length && now[0] && !same(now[0]) ? 1 : 0)]);
  }
  async function setEffort(effort) {
    const [first, ...rest] = routeOf(); if (!first) return;
    if (effort && !((await loadCatalog().catch(() => null)) && infoOf(first.provider, first.model)?.efforts?.includes(effort))) return toast(`${shortModel(first.model)} has no ${EFFORT[effort].toLowerCase()} effort`);
    return setRoute([{ provider: first.provider, model: first.model, ...(effort ? { effort } : {}) }, ...rest]);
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
    checkModels();
  }
  /** Ask the server to try the models whose state is not known yet. Every open menu shows the result. */
  async function checkModels(force) {
    if (S.checking) return;
    const due = (S.catalog || []).filter((g) => g.probe && (force || g.stale)); if (!due.length) return;
    S.checking = true; const paint = () => { if (!$('#model-pop').hidden) renderPicker(); };
    paint();
    try { await Promise.all(due.map((g) => api('/api/models/check', { provider: g.id }))); await loadCatalog(true); } catch (e) { toast(e.message); }
    S.checking = false; paint(); refreshChrome(); if (!S.current) showHello();
  }

  const ORDER = ['claude', 'chatgpt', 'copilot', 'antigravity', 'kimi', 'opencode', 'nvidia', 'openrouter', 'gemini', 'groq', 'kilo', 'cloudflare', 'zai', 'pollinations', 'ollama', 'lmstudio'];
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
      out.push(`<div class="mp-sec"><span class="name">Your route</span><span>tries top to bottom</span></div><div class="route-list">`);
      const all = S.unfold.has('route') || route.length < 5;
      route.slice(0, all ? 99 : 3).forEach((r, i) => {
        out.push(`<div class="rrow"><span class="n">${i + 1}</span><span class="sdot" style="background:${r.ready === false ? '#555' : wireOf(r.provider)}"></span><span class="rp">${esc(provName(r.provider))}</span><span class="rm" title="${esc(r.model)}">${esc(shortModel(r.model))}</span>${/^community\//i.test(r.model) ? '<span class="hw">run by a stranger</span>' : troubleOf(r) ? `<span class="hw">${esc(troubleOf(r))}</span>` : ''}
          <span class="rc"><button class="icon-btn" type="button" data-up="${i}" title="Move up" ${i ? '' : 'disabled'}>${ICON.up}</button><button class="icon-btn" type="button" data-down="${i}" title="Move down" ${i < route.length - 1 ? '' : 'disabled'}>${ICON.down}</button><button class="icon-btn" type="button" data-rm="${i}" title="Remove">${ICON.x}</button></span></div>`);
      });
      out.push('</div>', route.length < 5 ? '' : `<button class="mp-more" type="button" data-unfold="route">${all ? 'Show fewer' : `${route.length - 3} more fallbacks`}</button>`);
      const lv = infoOf(route[0].provider, route[0].model)?.efforts || [];
      if (lv.length) out.push(`<div class="effort" role="group" aria-label="Effort"><span>Effort</span>${['', ...lv].map((e) => `<button type="button" data-effort="${e}" aria-pressed="${(route[0].effort || '') === e}">${e ? EFFORT[e] : 'Usual'}</button>`).join('')}</div>`);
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
        rowsF.push(`<div class="mrow" data-p="${pid}" data-m="${esc(model)}"><span class="mn" title="${esc(model)}">${esc(g.info?.[model]?.name || model)}</span><span class="rp">${esc(g.name)}</span><span class="grow"></span>${inRoute === 0 ? `<span class="check">${ICON.check}</span>` : inRoute > 0 ? `<span class="badge">fallback ${inRoute}</span>` : '<button class="mini fb" type="button" data-fb>+ Fallback</button>'}<button class="mini star on" type="button" data-star title="Remove favorite">★</button></div>`);
      }
      if (rowsF.length) out.push(`<div class="mp-sec"><span class="name">Favorites</span><span class="grow"></span></div>${rowsF.join('')}`);
    }
    const prov = new Map((S.st?.providers || []).map((p) => [p.id, p]));
    const groups = [...(S.catalog || [])].sort((a, b) => {
      const ia = ORDER.indexOf(a.id), ib = ORDER.indexOf(b.id);
      return (b.ready - a.ready) || ((ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib));
    });
    let rows = 0; const missing = [], strangers = [];
    const row = (g, m) => {
      const at = route.findIndex((r) => r.provider === g.id && r.model === m), hs = g.health?.[m], bad = BAD[hs?.state], info = g.info?.[m], label = info?.name || m; rows++;
      return `<div class="mrow${bad ? ' bad' : ''}" data-p="${g.id}" data-m="${esc(m)}"><span class="mn${info ? ' said' : ''}" title="${esc(m)}">${esc(label)}${info?.note ? `<small>${esc(info.note)}</small>` : ''}</span>${bad ? `<span class="hw">${bad}</span>` : hs?.ms ? `<span class="hs">${hs.ms < 950 ? 'fast' : `${Math.round(hs.ms / 1000)}s`}</span>` : ''}${at === 0 ? `<span class="check">${ICON.check}</span>` : at > 0 ? `<span class="badge">fallback ${at}</span>` : '<button class="mini fb" type="button" data-fb>+ Fallback</button>'}<button class="mini star${favs.has(g.id + '\u0000' + m) ? ' on' : ''}" type="button" data-star title="Favorite">★</button></div>`;
    };
    /** A few rows, and the rest behind one line, so the menu stays short enough to read. */
    const fold = (key, list, n, say, g) => (!list.length ? '' : list.slice(0, S.unfold.has(key) || q ? 400 : n).map((x) => row(x.g || g, x.m || x)).join('') + (list.length > n && !q ? `<button class="mp-more" type="button" data-unfold="${key}">${S.unfold.has(key) ? 'Show fewer' : say(list.length - n)}</button>` : ''));
    for (const g of groups) {
      const p = prov.get(g.id) || {}, nameHit = !q || g.name.toLowerCase().includes(q) || g.id.includes(q);
      const models = (g.models || []).filter((m) => nameHit || m.toLowerCase().includes(q) || g.info?.[m]?.name.toLowerCase().includes(q));
      if (!models.length && !nameHit) continue;
      if (!g.ready) { missing.push([g, p]); continue; }
      for (const m of models) if (g.community?.includes(m)) strangers.push({ g, m });
      const own = models.filter((m) => !g.community?.includes(m)), good = own.filter((m) => !BAD[g.health?.[m]?.state]), broke = own.filter((m) => BAD[g.health?.[m]?.state]);
      if (!own.length) continue;
      const say = g.probe && S.checking ? 'Trying each one, up to a minute' : g.id === 'claude' ? 'uses your Claude plan' : g.engine === 'member' ? `uses your ${esc(g.name)} plan` : g.local ? 'on this computer' : '';
      out.push(`<div class="mp-sec"><span class="name">${esc(g.name)}</span>${g.probe && S.checking ? '<span class="spin"></span>' : ''}<span>${say}</span><span class="grow"></span>${g.probe && !S.checking ? '<button class="mini" type="button" data-check>Check again</button>' : ''}</div>`);
      out.push(fold(g.id, good, g.info ? good.filter((m) => !g.info[m]?.old).length : 6, (n) => (g.info ? `${n} older` : `${n} more`), g), fold(g.id + '!', broke, 0, (n) => `${n} not answering right now`, g));
    }
    if (strangers.length) out.push('<div class="mp-sec"><span class="name">Run by strangers</span><span>Pollinations users host these. The names may not be true, and the host can read what you send.</span></div>', fold('strangers', strangers, 0, (n) => `Show ${n}`));
    if (missing.length) out.push('<div class="mp-sec"><span class="name">Not set up</span></div>');
    for (const [g, p] of missing) out.push(g.engine || g.local
      ? `<div class="mrow locked"><span class="mn">${esc(g.name)}, ${g.engine === 'member' ? 'not linked' : g.engine ? 'not installed' : 'not running'}</span>${g.engine === 'member' ? '<button class="mini" type="button" data-link>Link</button>' : g.signup ? `<a class="mini" href="${esc(g.signup)}" target="_blank" rel="noreferrer">Get it</a>` : ''}</div>`
      : `<div class="keyline" data-prov="${g.id}"><input type="password" placeholder="Paste your ${esc(g.name)} key" autocomplete="off" spellcheck="false">${(p.extraEnv || []).map((x) => `<input data-extra="${x}" placeholder="${x}" autocomplete="off" spellcheck="false">`).join('')}<button class="btn" type="button" data-savekey>Save</button>${g.signup ? `<a class="mini" href="${esc(g.signup)}" target="_blank" rel="noreferrer">Get one</a>` : ''}</div>`);
    if (q && !rows && S.catalog) out.push(`<div class="mp-empty">No model matches “${esc(q)}”.</div>`);
    body.innerHTML = out.join('');
    $('#mp-note').textContent = S.current ? 'Changes apply to this chat' : 'Applies to the new chat';
    mpHl = -1;

    body.querySelectorAll('[data-link]').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); openSettings('keys'); }; });
    body.querySelectorAll('[data-check]').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); checkModels(true); }; });
    body.querySelectorAll('[data-unfold]').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); const k = b.dataset.unfold, top = body.scrollTop; if (S.unfold.has(k)) S.unfold.delete(k); else S.unfold.add(k); renderPicker(); body.scrollTop = top; }; });
    body.querySelectorAll('[data-effort]').forEach((b) => { b.onclick = async (e) => { e.stopPropagation(); await setEffort(b.dataset.effort); $(`[data-effort="${b.dataset.effort}"]`, body)?.focus(); }; });
    body.querySelectorAll('[data-up]').forEach((b) => { b.onclick = () => moveRoute(+b.dataset.up, -1); });
    body.querySelectorAll('[data-down]').forEach((b) => { b.onclick = () => moveRoute(+b.dataset.down, 1); });
    body.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = () => { const r = routeOf().slice(); r.splice(+b.dataset.rm, 1); setRoute(r); }; });
    body.querySelectorAll('.mrow[data-p]:not(.locked)').forEach((row) => {
      row.onclick = (e) => {
        e.stopPropagation();
        if (e.target.closest('[data-star]')) { toggleFav(row.dataset.p + '\u0000' + row.dataset.m); renderPicker(); return; }
        const pick = { provider: row.dataset.p, model: row.dataset.m };
        if (e.target.closest('[data-fb]')) { setRoute([...routeOf(), pick]); return; }
        pickModel(pick);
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
    const clean = plainRoute(route);
    const readyOf = (p) => { const g = S.catalog?.find((x) => x.id === p); return g ? g.ready : true; };
    const withNames = clean.map((r) => ({ ...r, name: provName(r.provider), ready: readyOf(r.provider) }));
    if (S.current) {
      const v = view(S.current);
      try { const res = await api('/api/chat/route', { id: S.current, route: clean }); v.route = res.route; } catch (e) { toast(e.message); return false; }
    } else { S.draft.route = withNames; showHello(); }
    refreshChrome();
    if (!$('#model-pop').hidden) renderPicker();
    return true;
  }
  async function useForNewChats() {
    try {
      S.st = await api('/api/defaults', { route: plainRoute(routeOf()) });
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
    const no = checkMention.no = (checkMention.no || 0) + 1; // a slow reply must not replace a newer one
    if (!m) { mention = null; pop.hidden = true; return; }
    const typed = m[2].replace(/\\/g, '/');
    const dir = typed.includes('/') ? typed.slice(0, typed.lastIndexOf('/')) : '';
    const part = typed.slice(typed.lastIndexOf('/') + 1).toLowerCase();
    mention = { start: before.length - typed.length - 1, typed, files: Date.now() - (S.atFiles || 0) < 20_000 };
    let entries = [];
    if (part) {
      if (!mention.files) { try { S.palFiles = (await api('/api/filelist')).files; } catch {} if (no !== checkMention.no) return; }
      mention.files = true; S.atFiles = Date.now();
      entries = (S.palFiles || []).map((p) => [p, fit(p, typed.toLowerCase())]).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([p]) => ({ path: p, name: p }));
    } else try { entries = (await api(`/api/files?dir=${encodeURIComponent(dir || '.')}`)).entries; } catch { entries = []; }
    if (no !== checkMention.no) return;
    entries = entries.slice(0, 30);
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

  // ---------- settings ----------
  function openSettings(tab = 'keys') {
    closePops();
    const d = $('#settings');
    if (!d.open) { S.members = null; S.linking = null; d.showModal(); }
    showTab(tab);
  }
  /** The memberships in Settings: linked, or the steps that are left. */
  async function drawMembers() {
    const ul = $('#members'); if (!ul) return;
    try { if (!S.members) S.members = (await api('/api/members')).members; } catch (e) { ul.innerHTML = `<li><span></span><div class="pf">${esc(e.message)}</div></li>`; return; }
    const cmd = (say, c) => `<li><span>${say}</span><code>${esc(c)}</code><button class="mini" type="button" data-copy="${esc(c)}">Copy</button></li>`;
    ul.innerHTML = S.members.map((m) => {
      const open = S.linking === m.id && !m.linked, busy = S.linkBusy === m.id;
      const say = m.linked ? `Linked${m.plan ? `, ${esc(m.plan[0].toUpperCase() + m.plan.slice(1))} plan` : ''}` : m.asked && m.installed && !m.signedIn ? 'Signed out' : '';
      const used = m.linked && m.limit ? `, ${m.limit.used}% used${m.limit.resets ? `, resets ${new Date(m.limit.resets).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}` : '';
      return `<li><span class="sdot ${m.linked ? 'ok' : ''}"></span><div><div class="pn">${esc(m.name)}</div><div class="pf">${esc(m.about)}${used}</div></div>
        <div class="pa">${say ? `<span class="state">${say}</span>` : ''}${m.linked ? `<button class="btn" type="button" data-use="${m.id}">Use it</button><button class="btn" type="button" data-unlink="${m.id}">Unlink</button>` : `<button class="btn" type="button" data-open="${m.id}" aria-expanded="${open}">${open ? 'Close' : 'Link'}</button>`}</div>
        ${open ? `<div class="mem-steps"><ol>${m.installed ? '' : m.install ? cmd(`Install ${esc(m.program)}. Run this in a terminal.`, m.install) : `<li><span>Install ${esc(m.program)} from <a href="${esc(m.site)}" target="_blank" rel="noreferrer">its website</a>.</span></li>`}${cmd(`Sign in. Run this in a terminal${m.then ? `, then type ${esc(m.then)}` : ''}, and follow what it says.`, m.login)}<li><span>Come back here.</span><button class="btn primary" type="button" data-go="${m.id}" ${busy ? 'disabled' : ''}>${busy ? 'Asking…' : 'Check and link'}</button></li></ol>
          ${S.linkError ? `<p class="mem-err" role="alert">${esc(S.linkError)}</p>` : ''}<p class="pf">Checking sends no message, so it uses none of your plan. <a href="${esc(m.site)}" target="_blank" rel="noreferrer">About ${esc(m.program)}</a></p></div>` : ''}</li>`;
    }).join('');
    const on = (k, fn) => ul.querySelectorAll(`[data-${k}]`).forEach((b) => { b.onclick = () => fn(b.dataset[k], b); });
    const took = (r) => { S.members = r.members; S.st = r.state; S.catalog = null; refreshChrome(); showHelloIfNeeded(); };
    on('open', (id) => { S.linking = S.linking === id ? null : id; S.linkError = ''; drawMembers(); });
    on('copy', (c, b) => { navigator.clipboard.writeText(c).then(() => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1200); }).catch(() => toast('Could not copy')); });
    on('go', async (id) => {
      S.linkBusy = id; S.linkError = ''; drawMembers();
      try { const r = await api('/api/members/link', { id }); took(r); S.linking = null; toast(`${r.member.name} is linked`, { label: 'Use it', run: () => useMember(id) }); } catch (e) { S.linkError = e.message; try { S.members = (await api('/api/members')).members; } catch {} }
      S.linkBusy = null; drawMembers();
    });
    on('use', useMember);
    on('unlink', async (id) => { try { took(await api('/api/members/unlink', { id })); toast(`Conduit no longer uses ${provName(id)}. You are still signed in there.`); } catch (e) { toast(e.message); } drawMembers(); });
  }
  async function useMember(id) { if (await pickModel({ provider: id, model: id }) === false) return; $('#settings').close(); toast(`Using ${provName(id)}`); $('#input').focus(); }

  function showTab(tab) {
    document.querySelectorAll('#tabs [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    const body = $('#tab-body');
    const st = S.st;
    if (tab === 'keys') {
      const cloud = st.providers.filter((p) => !p.local && !p.engine);
      const other = st.providers.filter((p) => p.local || p.engine === 'opencode'), claude = st.providers.filter((p) => p.engine === 'claude');
      const row = (p) => {
        let action;
        if (p.id === 'claude' && p.ready) action = `<span class="state">${!S.claude?.signedIn ? 'Not signed in' : S.claude.chats && S.claude.board ? 'Connected' : 'Installed'}</span>${S.claude?.chats ? '<button class="btn" type="button" data-cc="off">Stop listing its chats</button>' : '<button class="btn" type="button" data-cc="on">Connect</button>'}`;
        else if (p.engine) action = `<span class="state">${p.ready ? 'Installed, no key needed' : 'Not installed'}</span>${p.ready ? '' : `<a href="${esc(p.signup)}" target="_blank" rel="noreferrer">Get it</a>`}`;
        else if (p.local) action = `<span class="state">${p.ready ? 'Running' : 'Not running'}</span>${p.ready ? '' : `<a href="${esc(p.signup)}" target="_blank" rel="noreferrer">Download</a>`}`;
        else if (p.keyless) action = '<span class="state">No key needed</span>';
        else if (p.fromEnv) action = '<span class="state">Key from environment</span>';
        else if (p.ready && S.replacing !== p.id) action = `<span class="state">Key saved</span><button class="btn" type="button" data-replace="${p.id}">Replace</button><button class="btn" type="button" data-forget="${p.id}">Remove</button>`;
        else action = `<input class="field" type="password" placeholder="${p.ready ? 'New key' : 'API key'}" data-key="${p.id}" autocomplete="off" spellcheck="false">${(p.extraEnv || []).map((x) => `<input class="field" placeholder="${x}" data-extra-for="${p.id}" data-extra="${x}" autocomplete="off" spellcheck="false">`).join('')}<button class="btn" type="button" data-save="${p.id}">Save</button>${p.signup ? `<a href="${esc(p.signup)}" target="_blank" rel="noreferrer">${p.ready ? 'Get another key' : 'Get a free key'}</a>${p.ready ? `<button class="mini" type="button" data-keep>Cancel</button>` : ''}` : ''}`;
        return `<li class="${(p.extraEnv || []).length && !p.ready ? 'wide' : ''}"><span class="sdot ${p.ready && (p.id !== 'claude' || S.claude?.signedIn) ? 'ok' : ''}"></span><div><div class="pn">${esc(p.name)}</div><div class="pf">${esc(p.free || '')}</div></div><div class="pa">${action}</div></li>`;
      };
      body.innerHTML = `<h2>Models &amp; keys</h2><p class="muted">Keys stay on this computer, in ${esc(st.config)}. Every provider here has a free tier.</p>
        <h3 id="mem-h">Memberships</h3><p class="muted">Use a plan you already have. Each one works through the company's own program, which keeps your sign-in. Conduit never sees it.</p>
        <ul class="plist">${claude.map(row).join('')}</ul><ul class="plist" id="members"></ul>
        <h3>Cloud providers</h3><ul class="plist">${cloud.map(row).join('')}</ul><h3>No key needed</h3><ul class="plist">${other.map(row).join('')}</ul>`;
      drawMembers();
      body.querySelectorAll('[data-save]').forEach((b) => {
        b.onclick = async () => {
          const id = b.dataset.save;
          const key = $(`[data-key="${id}"]`, body).value.trim(); if (!key) return;
          const extra = {}; body.querySelectorAll(`[data-extra-for="${id}"]`).forEach((i) => { extra[i.dataset.extra] = i.value.trim(); });
          try { S.st = await api('/api/key', { provider: id, key, extra }); S.catalog = null; S.replacing = null; toast(`${provName(id)} key saved`); showTab('keys'); showHelloIfNeeded(); } catch (e) { toast(e.message); }
        };
      });
      const again = (id) => { S.replacing = id; const top = body.scrollTop; showTab('keys'); body.scrollTop = top; if (id) $(`[data-key="${id}"]`, body)?.focus(); };
      body.querySelectorAll('[data-replace]').forEach((b) => { b.onclick = () => again(b.dataset.replace); });
      body.querySelectorAll('[data-keep]').forEach((b) => { b.onclick = () => again(null); });
      const cc = $('[data-cc]', body); if (cc) cc.onclick = async () => { if (cc.dataset.cc === 'on') return connectClaude(); try { await api('/api/brain/claude', { on: false }); await loadClaude(); brain.load(); showTab('keys'); } catch (e) { toast(e.message); } };
      body.querySelectorAll('[data-key]').forEach((i) => { i.onkeydown = (e) => { if (e.key === 'Enter') $(`[data-save="${i.dataset.key}"]`, body).click(); }; });
      body.querySelectorAll('[data-forget]').forEach((b) => {
        b.onclick = async () => { try { S.st = await api('/api/key', { provider: b.dataset.forget, key: '' }); S.catalog = null; showTab('keys'); } catch (e) { toast(e.message); } };
      });
    } else if (tab === 'test') {
      drawTests();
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
        <h3>Check after edits</h3><div id="check-box"></div>
        <h3>About</h3><p class="muted">${esc(st.app)} ${esc(st.version)} · settings in ${esc(st.config)}</p>`;
      $('#cwd-save', body).onclick = () => openProject($('#cwd-field', body).value);
      drawCheck();
    }
  }
  /** The command Conduit runs after a model changes files, for this project only. */
  async function drawCheck() {
    let c; try { c = await api('/api/check'); } catch (e) { return toast(e.message); }
    const box = $('#check-box'); if (!box) return;
    box.innerHTML = `<p class="muted">When a model has changed files, Conduit runs this command and hands back whatever fails, up to two times. In Ask mode it asks before each run. A test command runs this project's own code.</p>
      <div style="display:flex;gap:8px"><input class="field" id="check-field" placeholder="npm test" aria-label="Command that checks this project" maxlength="500" spellcheck="false"><button class="btn primary" type="button" id="check-save">Save</button>${c.command ? '<button class="btn" type="button" id="check-off">Turn off</button>' : ''}</div>
      ${c.suggest.length && !c.command ? `<div class="check-from"><span>Found in package.json</span>${c.suggest.map((s) => `<button class="mini" type="button" data-s="${esc(s)}">${esc(s)}</button>`).join('')}</div>` : ''}
      ${c.changed ? '<p class="muted">The scripts in package.json changed since you saved this. Conduit asks again before it runs. Save to accept the new ones.</p>' : ''}`;
    const f = $('#check-field', box); f.value = c.command;
    const save = async (command) => { try { await api('/api/check', { command }); toast(command ? 'Saved. Conduit checks its edits here' : 'Turned off for this project'); drawCheck(); } catch (e) { toast(e.message); } };
    $('#check-save', box).onclick = () => { const t = f.value.trim(); if (!t) return f.focus(); save(t); };
    f.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#check-save', box).click(); } };
    if ($('#check-off', box)) $('#check-off', box).onclick = () => save('');
    box.querySelectorAll('[data-s]').forEach((b) => { b.onclick = () => { f.value = b.dataset.s; f.focus(); }; });
  }
  async function openProject(path) {
    try {
      if (!(await ide.closeAll())) return;
      S.st = await api('/api/cwd', { path });
      for (const v of S.views.values()) v.el.remove();
      S.views.clear(); S.chats = S.st.chats; S.catalog = null; S.palFiles = null; S.atFiles = 0;
      $('#settings').close(); newChat(); renderChats(); toast('Project folder changed');
      ide.reset(); brain.reset();
    } catch (e) { toast(e.message); }
  }
  async function projectMenu(e) {
    const at = { preventDefault() {}, currentTarget: e.currentTarget };
    let list = []; try { list = (await api('/api/projects')).projects; } catch (x) { toast(x.message); }
    ide.menu(at, [...(list.length ? [{ title: 'Recent projects' }, ...list.map((p) => ({ label: p.split(/[\\/]/).pop() || p, note: p, run: () => openProject(p) })), '-'] : []), { label: 'Open another folder', run: () => openSettings('project') }]);
  }

  // ---------- testing everything ----------
  /** Every model on the route, every other key, Claude Code, Git and the terminal, a few at a time. Results show as they come. */
  async function runTests() {
    if (S.testing) return;
    S.testing = true; S.tests = []; drawTests();
    try {
      S.tests = (await api('/api/test')).items; await loadCatalog().catch(() => {});
      for (const g of S.catalog || []) if (g.probe) S.tests.push({ id: `scan:${g.id}`, group: 'Other keys', name: `All ${g.name} models`, on: 'up to a minute', wire: wireOf(g.id), scan: g.id });
      drawTests();
      const queue = S.tests.slice().sort((a, b) => !!b.scan - !!a.scan);
      await Promise.all([1, 2, 3, 4].map(async () => {
        for (let t; (t = queue.shift());) {
          t.busy = true; drawTests();
          try {
            if (t.scan) { const r = await api('/api/models/check', { provider: t.scan }); t.r = { ok: r.ok > 0, note: `${r.ok} of ${r.total} answer right now` }; } else t.r = await api('/api/test', { id: t.id });
          } catch (e) { t.r = { ok: false, note: e.message }; }
          t.busy = false; drawTests();
        }
      }));
      await loadCatalog(true); S.st = await api('/api/state'); if (!S.current) { S.draft.route = S.draft.route.map((r) => ({ ...r, twin: S.st.defaults.route.find((x) => routeKey(x) === routeKey(r))?.twin })); showHello(); } refreshChrome();
    } catch (e) { toast(e.message); }
    S.testing = false; drawTests();
  }
  function drawTests() {
    const body = $('#tab-body'); if (!$('#settings').open || !$('#tabs [data-tab="test"]').classList.contains('on')) return;
    const list = S.tests || [], done = list.filter((t) => t.r), good = done.filter((t) => t.r.ok).length, bad = done.filter((t) => t.r.ok === false), top = body.scrollTop;
    const say = S.testing ? (list.length ? `${done.length} of ${list.length} tested` : 'Getting ready') : list.length ? (bad.length ? `${good} work, ${bad.length} ${bad.length === 1 ? 'does' : 'do'} not` : 'Everything that is set up works') : 'Sends one short question to each model on your route and to each key, asks Claude Code once, and checks Git and the terminal.';
    let group = '';
    body.innerHTML = `<h2>Test everything</h2><div class="t-top"><p role="status">${esc(say)}</p><button class="btn primary" type="button" id="test-go" ${S.testing ? 'disabled' : ''}>${list.length && !S.testing ? 'Test again' : S.testing ? 'Testing' : 'Start'}</button></div>
      <ul class="t-list">${list.map((t) => { const head = t.group !== group ? `<li class="t-group">${esc(group = t.group)}</li>` : '', r = t.r; return `${head}<li class="t-row ${!r ? 'wait' : r.ok ? 'ok' : r.ok === null ? 'so' : 'no'}"><span class="t-mark">${t.busy ? '<i class="spin"></i>' : !r ? '' : r.ok ? ICON.check : r.ok === null ? ICON.swap : ICON.x}</span><span class="t-name">${esc(t.name)}<small>${esc(t.on || '')}</small></span><span class="t-note">${r ? esc([r.note, r.twin].filter(Boolean).join('. ')) : ''}</span>${r?.refused ? `<button class="mini" type="button" data-fix="${esc(t.provider)}">Replace key</button>` : `<span class="t-ms">${r?.ok && r.ms ? (r.ms < 950 ? 'fast' : `${Math.round(r.ms / 1000)}s`) : ''}</span>`}</li>`; }).join('')}</ul>`;
    body.scrollTop = top; $('#test-go').onclick = runTests;
    body.querySelectorAll('[data-fix]').forEach((b) => { b.onclick = () => { S.replacing = b.dataset.fix; showTab('keys'); const i = $(`[data-key="${b.dataset.fix}"]`, body); i?.scrollIntoView({ block: 'center' }); i?.focus(); }; });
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
        if (m.auto) continue;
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

  function paletteCommands() {
    const v = S.current && S.views.get(S.current);
    return [
      { label: 'New chat', hint: 'Ctrl N', run: () => newChat() },
      { label: 'Pick a model', hint: 'Ctrl K', run: () => openModelPicker() },
      { label: 'Change mode', hint: 'Shift Tab', run: () => { const k = Object.keys(MODES); setMode(k[(k.indexOf(modeOf()) + 1) % k.length]); } },
      { label: 'Open a file', hint: 'Ctrl P', run: () => openPalette('files') },
      { label: 'New file', hint: '', run: () => ide.newFile() },
      { label: 'Map of this project', hint: 'Ctrl Shift B', run: () => ide.showMind() },
      { label: 'Search every chat', hint: '', run: () => { ide.side('chats'); $('#chat-search').focus(); } },
      { label: 'Test everything', hint: '', run: () => { openSettings('test'); runTests(); } },
      { label: 'New chat with Claude Code', hint: '', run: () => claudeChat() },
      { label: 'Team: give agents a job', hint: '', run: () => ide.talk('team') },
      { label: 'Check which models answer', hint: '', run: () => { openModelPicker(); checkModels(true); } },
      { label: 'Files', hint: 'Ctrl Shift E', run: () => ide.side('files') },
      { label: 'Search in all files', hint: 'Ctrl Shift F', run: () => ide.side('search') },
      { label: 'Changes since the last commit', hint: 'Ctrl Shift G', run: () => ide.side('changes') },
      { label: 'Terminal', hint: 'Ctrl `', run: () => ide.terminal() },
      { label: 'Select chats to delete', hint: '', run: () => { ide.side('chats'); picker.on = true; renderChats(); }, off: !S.chats.length },
      { label: 'Layout: chat only', hint: '', run: () => ide.setView('chat') },
      { label: 'Layout: everything', hint: '', run: () => ide.setView('split') },
      { label: 'Layout: map and code only', hint: 'Ctrl J', run: () => ide.setView('code') },
      { label: 'Show or hide the side panel', hint: 'Ctrl B', run: () => ide.toggleSide() },
      { label: 'Regenerate last answer', hint: '', run: () => v && regenerate(v), off: !v || v.busy },
      { label: 'Shorten this chat into notes', hint: '/compact', run: () => compactChat(v), off: !v || v.busy },
      { label: 'Check edits with a command', hint: '', run: () => openSettings('project') },
      { label: 'Export this chat as Markdown', hint: '', run: () => exportChat(), off: !v },
      { label: 'Settings: models and keys', hint: '', run: () => openSettings('keys') },
      { label: 'Settings: helper model', hint: '', run: () => openSettings('helper') },
      { label: 'Settings: other agents', hint: '', run: () => openSettings('agents') },
      { label: 'Settings: project folder', hint: '', run: () => openSettings('project') },
    ].filter((c) => !c.off);
  }
  /** One box for files and commands. Typing > switches to commands. */
  function openPalette(kind) {
    closePops();
    S.palCmds = paletteCommands(); S.palHl = 0;
    const d = $('#palette');
    if (!d.open) d.showModal();
    $('#pal-input').value = kind === 'files' ? '' : '>';
    renderPalette();
    $('#pal-input').focus();
    S.palFiles ||= [];
    api('/api/filelist').then((r) => { S.palFiles = r.files; if (d.open) renderPalette(); }).catch(() => {});
  }
  /** How well a path fits what was typed: every letter in order, better when together and in the file name. */
  function fit(path, q) {
    const p = path.toLowerCase(), name = p.slice(p.lastIndexOf('/') + 1);
    if (name.startsWith(q)) return 4000 - p.length;
    if (name.includes(q)) return 3000 - p.length;
    if (p.includes(q)) return 2000 - p.length;
    let i = 0; for (const ch of p) if (ch === q[i]) i++;
    return i === q.length ? 1000 - p.length : 0;
  }
  function renderPalette() {
    const raw = $('#pal-input').value.trim(), cmds = raw.startsWith('>');
    const q = (cmds ? raw.slice(1).trim() : raw).toLowerCase().replace(/\\/g, '/');
    const list = cmds
      ? S.palCmds.filter((c) => !q || c.label.toLowerCase().includes(q))
      : (S.palFiles || []).map((p) => [p, q ? fit(p, q) : 1]).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 60).map(([p]) => ({ label: p.slice(p.lastIndexOf('/') + 1), hint: p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '', dir: true, run: () => ide.openFile(p) }));
    S.palShown = list;
    if (S.palHl >= list.length) S.palHl = Math.max(0, list.length - 1);
    const el = $('#pal-list');
    el.innerHTML = list.length
      ? list.map((c, i) => `<button class="pal-item${i === S.palHl ? ' hl' : ''}" type="button" data-i="${i}"><span class="ot">${esc(c.label)}</span>${c.hint ? (c.dir ? `<span class="gdir">${esc(c.hint)}</span>` : `<kbd>${esc(c.hint)}</kbd>`) : ''}</button>`).join('')
      : `<div class="mp-empty">${cmds ? 'No command matches that.' : 'No file matches that. Type &gt; for commands.'}</div>`;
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
    if (v?.busy) { $('#send').classList.toggle('stop', !t.value.trim()); $('#send').title = t.value.trim() ? 'Send when this answer is done (Enter)' : 'Stop (Esc)'; }
  }

  function bind() {
    $('#composer').onsubmit = (e) => { e.preventDefault(); const v = S.current && S.views.get(S.current); if (v?.busy && !$('#input').value.trim()) stop(); else send(); };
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
    $('#scroll').addEventListener('scroll', updateJump, { passive: true });
    $('#jump').onclick = () => stick(true);
    $('#model-search').addEventListener('input', renderPicker);
    $('#model-search').addEventListener('keydown', pickerKeys);
    $('#mp-default').onclick = useForNewChats;
    $('#new-chat').onclick = newChat;
    $('#chats-pick').onclick = () => { if (picker.on) picker.stop(); else { picker.on = true; renderChats(); } };
    $('#quick-btn').onclick = () => openPalette('files');
    $('#settings-btn').onclick = () => openSettings('keys');
    $('#folder-btn').onclick = projectMenu;
    $('#settings-close').onclick = () => $('#settings').close();
    document.querySelectorAll('#tabs [data-tab]').forEach((b) => { b.onclick = () => showTab(b.dataset.tab); });
    let typing; $('#chat-search').addEventListener('input', (e) => { S.chatQuery = e.target.value; renderChats(); clearTimeout(typing); typing = setTimeout(() => brain.search(e.target.value.trim()), 250); });
    $('#chat-list').addEventListener('scroll', () => brain.wake(), { passive: true });
    $('#export-btn').onclick = exportChat;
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
      if (innerWidth <= 980 && !e.target.closest('.side, #t-side, .menu, .toast') && $('#app').classList.contains('side-open')) ide.toggleSide();
    });
    S.typedAt = 0;
    document.addEventListener('keydown', () => { S.typedAt = Date.now(); }, true);
    document.addEventListener('keydown', (e) => {
      if ($('#settings').open || $('#handoff').open || $('#palette').open || $('#ask').open) return;
      if (ide.keys(e)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.shiftKey && e.key.toLowerCase() === 'p') { e.preventDefault(); openPalette(); return; }
      if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); openModelPicker(); return; }
      if (mod && !e.shiftKey && e.key.toLowerCase() === 'p') { e.preventDefault(); openPalette('files'); return; }
      if (mod && e.key.toLowerCase() === 'n') { e.preventDefault(); newChat(); return; }
      if (e.key === 'Tab' && e.shiftKey && (e.target === document.body || e.target === $('#input'))) { e.preventDefault(); const k = Object.keys(MODES); setMode(k[(k.indexOf(modeOf()) + 1) % k.length]); return; }
      const v = S.current && S.views.get(S.current);
      const perm = v && [...v.el.querySelectorAll('.perm')].pop();
      if (perm && !e.target.closest('.pop') && (e.target === document.body || e.target.closest('.perm') || (e.target === $('#input') && !$('#input').value))) {
        if (e.key === 'Enter' && Date.now() - perm.dataset.at < 700) { e.preventDefault(); return; }
        if (e.key === 'Enter') { e.preventDefault(); perm.querySelector('[data-a="yes"]').click(); return; }
        if (e.key === 'Escape') { e.preventDefault(); perm.querySelector('[data-a="no"]').click(); return; }
      }
      // Escape in the editor or a side panel is about that place, not about stopping the chat.
      if (e.key === 'Escape' && (e.target === document.body || e.target.closest('.main'))) {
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
    renderChats(); ide.refresh(true); brain.layout(); brain.load(); loadClaude();
    loadCatalog().then(() => { refreshChrome(); if (!S.current) showHello(); checkModels(); }).catch(() => {});
    setInterval(async () => { try { const st = await api('/api/state'); S.st = st; if (!S.current) showHello(); refreshChrome(); } catch {} }, 60_000);
  }
  start();
})();
