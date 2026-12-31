// The workspace around the chat: file tree, editor tabs, project search, git changes and the terminal.
// app.js owns the chat and calls createIde() once.
(() => {
  const I = {
    chev: '<svg class="tw" viewBox="0 0 20 20"><path d="M8 6l4 4-4 4"/></svg>',
    x: '<svg viewBox="0 0 20 20"><path d="M6 6l8 8M14 6l-8 8"/></svg>',
    trash: '<svg viewBox="0 0 20 20"><path d="M4 6h12M8 6V4h4v2M6 6l.7 10h6.6L14 6"/></svg>',
    undo: '<svg viewBox="0 0 20 20"><path d="M7 5 3.5 8.5 7 12M4 8.5h8a4 4 0 0 1 0 8H9"/></svg>',
  };
  const LINE = 20; // height of one line in the editor, the same in app.css
  const BIG = 150_000; // above this many characters the editor shows plain text, so typing stays fast

  /**
   * Choosing several rows works the same everywhere: click with Ctrl adds one, with Shift adds a range,
   * and the Select button turns every click into a tick.
   */
  function createPicker(onChange) {
    const p = {
      on: false, set: new Set(), anchor: null,
      /** Returns true when the click was about choosing, so the row should not open. */
      click(e, id, order) {
        if (e.shiftKey && p.anchor != null && order.includes(p.anchor)) {
          const [a, b] = [order.indexOf(p.anchor), order.indexOf(id)].sort((x, y) => x - y);
          for (const k of order.slice(a, b + 1)) p.set.add(k);
          p.on = true; onChange(); return true;
        }
        const add = p.on || e.ctrlKey || e.metaKey;
        if (add) { if (p.set.has(id)) p.set.delete(id); else p.set.add(id); p.on = true; }
        p.anchor = id;
        if (add) onChange();
        return add;
      },
      all(order) { p.on = true; const every = order.length && order.every((k) => p.set.has(k)); p.set = new Set(every ? [] : order); onChange(); },
      stop() { p.on = false; p.set.clear(); onChange(); },
      keep(order) { for (const k of p.set) if (!order.includes(k)) p.set.delete(k); },
    };
    return p;
  }

  function createIde({ $, h, esc, api, toast, ICON, state, addToPrompt, onLayout, trace, onRecall }) {
    const app = $('#app');
    // The mind is the first tab. It can't be closed, so the project is always one click away.
    const mind = { id: 0, kind: 'mind', path: '', el: $('#map'), dirty: false, focus() {}, load() {}, async save() { return true; } };
    const tabs = [mind]; let active = mind, seq = 0;
    let git = { repo: false, files: [], branch: '' };
    const saved = (() => { try { return JSON.parse(localStorage.getItem('conduit.layout') || '{}'); } catch { return {}; } })();
    const lay = { side: 'chats', sideOpen: true, view: 'split', sideW: 288, chatW: 450, termH: 220, term: false, talk: 'chat', ...saved };
    if (!['chat', 'split', 'code'].includes(lay.view)) lay.view = 'split';
    if (!['chats', 'files', 'changes'].includes(lay.side)) lay.side = 'chats';
    lay.sideW = Math.max(270, lay.sideW);
    const store = () => { try { localStorage.setItem('conduit.layout', JSON.stringify(lay)); } catch {} };
    const narrow = () => innerWidth <= 980;
    const base = (p) => String(p).split('/').pop();
    const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

    // ---------- small windows ----------
    /** Ask a question. Resolves to the value of the button, or null. */
    function ask({ title, text = '', buttons }) {
      const d = $('#ask');
      $('#ask-title').textContent = title; $('#ask-text').textContent = text;
      const row = $('#ask-row'); row.replaceChildren();
      return new Promise((ok) => {
        let value = null;
        for (const b of buttons) {
          const el = h('button', `btn ${b.kind || ''}`); el.type = 'button'; el.textContent = b.label;
          el.onclick = () => { value = b.value; d.close(); ok(value); };
          row.append(el);
        }
        d.onclose = () => ok(value);
        d.showModal();
        row.lastElementChild?.focus();
      });
    }

    function menu(e, items) {
      e.preventDefault();
      const m = $('#menu'); m.replaceChildren();
      for (const it of items.filter(Boolean)) {
        if (it === '-') { m.append(h('hr')); continue; }
        if (it.title) { const p = h('p'); p.textContent = it.title; m.append(p); continue; }
        const b = h('button', it.danger ? 'danger' : '', `<span>${esc(it.label)}</span>${it.key ? `<kbd>${esc(it.key)}</kbd>` : ''}${it.note ? `<small>${esc(it.note)}</small>` : ''}`); b.type = 'button';
        b.setAttribute('role', 'menuitem'); if (it.note) b.title = it.note;
        b.onclick = () => { closeMenu(); it.run(); };
        m.append(b);
      }
      m.hidden = false;
      const r = e.currentTarget?.getBoundingClientRect?.();
      const x = e.clientX || (r ? r.left + 20 : 20), y = e.clientY || (r ? r.bottom : 20);
      m.style.left = Math.min(x, innerWidth - m.offsetWidth - 8) + 'px';
      m.style.top = Math.max(8, Math.min(y, innerHeight - m.offsetHeight - 8)) + 'px';
      $('button', m)?.focus();
    }
    function closeMenu() { $('#menu').hidden = true; }

    /** The bar under a list while rows are chosen. */
    function selBar(el, p, order, actions) {
      el.hidden = !p.on; el.replaceChildren();
      if (!p.on) return;
      const every = order.length > 0 && order.every((k) => p.set.has(k));
      const all = h('button', 'mini', every ? 'Clear' : 'Select all'); all.type = 'button'; all.onclick = () => p.all(order);
      const n = h('span', 'sel-n'); n.textContent = `${p.set.size} selected`;
      const done = h('button', 'mini', 'Cancel'); done.type = 'button'; done.onclick = () => p.stop();
      const top = h('div', 'sel-row'); top.append(n, h('span', 'grow'), all, done);
      const row = h('div', 'sel-row');
      for (const a of actions) { const b = h('button', `btn ${a.kind || ''}`); b.type = 'button'; b.textContent = a.label; b.disabled = !p.set.size; b.onclick = a.run; row.append(b); }
      el.append(top, row);
    }

    async function undo(id) {
      try { const r = await api('/api/undo', { id }); toast(`Brought back ${r.count} item${r.count === 1 ? '' : 's'}`); refresh(true); } catch (e) { toast(e.message); }
    }
    const undoable = (msg, id) => toast(msg, id ? { label: 'Undo', run: () => undo(id) } : null);

    // ---------- layout ----------
    function applyLayout() {
      if (!app.isConnected) return; // opened without its private link, so there is only a message
      let view = lay.view;
      if (view === 'split' && innerWidth <= 760) view = 'chat'; // no room for both
      app.dataset.view = view;
      app.classList.toggle('no-side', !lay.sideOpen);
      app.style.setProperty('--side-w', lay.sideW + 'px');
      app.style.setProperty('--chat-w', lay.chatW + 'px');
      app.style.setProperty('--term-h', lay.termH + 'px');
      $('#termbox').hidden = !lay.term; app.dataset.talk = lay.talk;
      document.querySelectorAll('#talk [data-talk]').forEach((b) => { const on = b.dataset.talk === lay.talk; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      document.querySelectorAll('#side [data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== lay.side; });
      const sideShown = narrow() ? app.classList.contains('side-open') : lay.sideOpen;
      document.querySelectorAll('#rail [data-side]').forEach((b) => { const on = sideShown && b.dataset.side === lay.side; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      for (const [id, on] of [['#rail-term', lay.term && view !== 'chat'], ['#t-side', sideShown], ['#t-chat', view !== 'code']]) { $(id).classList.toggle('on', on); $(id).setAttribute('aria-pressed', on); }
      store(); onLayout?.(view);
    }
    function setView(v) { lay.view = v; applyLayout(); if (v === 'chat') $('#input').focus(); else active?.focus?.(); }
    /** Switch the right side between the chat and the team, and make sure it can be seen. */
    function talk(name) { lay.talk = name; if (app.dataset.view === 'code') lay.view = innerWidth <= 760 ? 'chat' : 'split'; applyLayout(); }
    /** Open a side panel. The button of the open panel closes it. */
    function side(name, toggle) {
      const find = name === 'search'; if (find) name = 'files';
      const shown = narrow() ? app.classList.contains('side-open') : lay.sideOpen;
      if (toggle && shown && lay.side === name) { lay.sideOpen = false; app.classList.remove('side-open'); return applyLayout(); }
      lay.side = name; lay.sideOpen = true; if (narrow()) app.classList.add('side-open');
      applyLayout();
      if (name === 'files') loadTree();
      if (name === 'changes') loadGit();
      if (find) { const i = $('#find-q'); i.focus(); i.select(); }
    }
    function toggleSide() {
      if (narrow()) app.classList.toggle('side-open'); else lay.sideOpen = !lay.sideOpen;
      applyLayout();
    }
    function terminal(show = !(lay.term && app.dataset.view !== 'chat')) { lay.term = show; if (show && app.dataset.view === 'chat') lay.view = innerWidth <= 760 ? 'code' : 'split'; applyLayout(); if (show) $('#term-in').focus(); }

    function dragger(el, get, set, dir) {
      const clamp = (n) => set(Math.round(n));
      el.onpointerdown = (e) => {
        e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add('on');
        const from = dir === 'y' ? e.clientY : e.clientX, start = get();
        el.onpointermove = (m) => { clamp(start + ((dir === 'y' ? m.clientY : m.clientX) - from) * (dir === 'x' ? 1 : -1)); applyLayout(); };
        el.onpointerup = el.onpointercancel = () => { el.onpointermove = null; el.classList.remove('on'); };
      };
      el.onkeydown = (e) => {
        const step = { ArrowLeft: dir === 'x' ? -20 : 20, ArrowRight: dir === 'x' ? 20 : -20, ArrowUp: 20, ArrowDown: -20 }[e.key];
        if (!step || (dir === 'y') !== /Up|Down/.test(e.key)) return;
        e.preventDefault(); clamp(get() + step); applyLayout();
      };
    }
    const between = (n, a, b) => Math.max(a, Math.min(b, n));

    // ---------- tabs ----------
    function renderTabs() {
      const bar = $('#tabs-bar'); bar.replaceChildren();
      for (const t of tabs) {
        if (t === mind) { const m = h('div', 'tab mind-tab' + (t === active ? ' on' : '')), b = h('button', 'tab-open', '<svg viewBox="0 0 20 20"><circle cx="5" cy="6" r="2"/><circle cx="14.5" cy="5" r="2"/><circle cx="11" cy="14.5" r="2.4"/><path d="M7 6l5.5-.7M6 7.8l3.8 4.8M14 7l-2 5"/></svg><span>Map</span>'); b.type = 'button'; b.title = 'The map of this project'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', t === active); b.onclick = () => show(t); m.append(b); bar.append(m); continue; }
        const el = h('div', 'tab' + (t === active ? ' on' : '') + (t.dirty ? ' dirty' : ''));
        const b = h('button', 'tab-open'); b.type = 'button'; b.title = t.path; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', t === active);
        b.innerHTML = `${t.kind === 'diff' ? '<span class="tab-kind">diff</span>' : ''}<span>${esc(base(t.path))}</span>`;
        b.onclick = () => show(t);
        const x = h('button', 'tab-x', t.dirty ? '<i class="dot"></i>' + I.x : I.x); x.type = 'button'; x.title = 'Close'; x.setAttribute('aria-label', `Close ${base(t.path)}`);
        x.onclick = () => close(t);
        el.onauxclick = (e) => { if (e.button === 1) { e.preventDefault(); close(t); } };
        el.oncontextmenu = (e) => menu(e, [
          { label: 'Close', run: () => close(t) },
          { label: 'Close others', run: () => closeMany(tabs.filter((k) => k !== t && k !== mind)) },
          { label: 'Close all', run: () => closeMany(tabs.slice()) }, '-',
          { label: 'Copy path', run: () => copy(t.path) },
        ]);
        el.append(b, x); bar.append(el);
        if (t === active) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    }
    function show(t) {
      if (active && active !== t) active.top = active.el.querySelector('.ed-scroll, .difftext')?.scrollTop || 0;
      const changed = active !== t; active = t;
      for (const k of tabs) k.el.hidden = k !== t;
      if (app.dataset.view === 'chat') lay.view = innerWidth <= 760 ? 'code' : 'split';
      if (narrow()) app.classList.remove('side-open');
      renderTabs(); applyLayout();
      for (const r of $('#tree').children) r.classList.toggle('on', r.dataset.path === t.path);
      if (changed && t.top) { const s = t.el.querySelector('.ed-scroll, .difftext'); if (s) s.scrollTop = t.top; }
      status();
    }
    async function close(t) {
      if (t === mind) return true;
      if (t.dirty) {
        show(t);
        const a = await ask({ title: `Save ${base(t.path)}?`, text: 'Your changes are lost if you close it without saving.', buttons: [{ label: 'Cancel', value: null }, { label: "Don't save", value: 'drop' }, { label: 'Save', value: 'save', kind: 'primary' }] });
        if (!a || (a === 'save' && !(await t.save()))) return false;
      }
      const i = tabs.indexOf(t); if (i < 0) return true;
      tabs.splice(i, 1); t.el.remove();
      if (active === t) { active = null; if (tabs.length) show(tabs[Math.min(i, tabs.length - 1)]); }
      renderTabs(); applyLayout(); status();
      return true;
    }
    async function closeMany(list) { for (const t of list) if (!(await close(t))) return false; return true; }
    function copy(text) { navigator.clipboard.writeText(text).then(() => toast('Copied')).catch(() => toast('Could not copy')); }

    /** Make a path from the agent relative to the project. */
    function relative(p) {
      const cwd = (state()?.cwd || '').replace(/\\/g, '/'); const s = String(p).replace(/\\/g, '/').replace(/^\.\//, '');
      return cwd && s.toLowerCase().startsWith(cwd.toLowerCase() + '/') ? s.slice(cwd.length + 1) : s;
    }

    // ---------- editor ----------
    async function openFile(p, line) {
      if (!p) return;
      const rp = relative(p);
      const had = tabs.find((t) => t.kind === 'file' && t.path === rp);
      if (had) { show(had); if (line) had.goto(line); else had.focus(); return; }
      let f; try { f = await api(`/api/file?path=${encodeURIComponent(rp)}`); } catch (e) { toast(e.message); return; }
      const again = tabs.find((t) => t.kind === 'file' && t.path === rp); if (again) return show(again);
      const t = fileTab(rp, f);
      tabs.push(t); $('#ed-bodies').append(t.el); show(t);
      if (line) t.goto(line); else t.focus();
    }

    function fileTab(rp, f) {
      const el = h('div', 'ed');
      const t = { id: ++seq, kind: 'file', path: rp, el, dirty: false, rev: f.rev, focus() {}, goto() {}, async save() { return true; }, load() {} };
      if (f.binary) { el.append(h('div', 'mp-empty', `This is not a text file (${Number(f.size).toLocaleString()} bytes), so it can't be shown here.`)); return t; }
      el.innerHTML = `
        <div class="ed-bar"><span class="ed-path"></span><span class="ed-note"></span><span class="grow"></span>
          <button class="mini" type="button" data-trace title="Chats and files connected to this one" hidden></button>
          <button class="mini" type="button" data-ask title="Add this file, or the lines you selected, to your message">Ask about this</button>
          <button class="mini" type="button" data-save title="Ctrl S">Save</button></div>
        <div class="ed-find" hidden><input placeholder="Find in this file" spellcheck="false" aria-label="Find in this file"><span></span><button class="mini" type="button" data-prev>Previous</button><button class="mini" type="button" data-next>Next</button><button class="icon-btn" type="button" data-x aria-label="Close find">${I.x}</button></div>
        <div class="ed-scroll"><pre class="ed-num" aria-hidden="true"></pre><div class="ed-code"><div class="ed-mark" hidden></div><pre class="ed-hl" aria-hidden="true"></pre><textarea wrap="off" spellcheck="false" autocapitalize="off" autocomplete="off"></textarea></div></div>`;
      const ta = $('textarea', el), hl = $('.ed-hl', el), num = $('.ed-num', el), sc = $('.ed-scroll', el), mark = $('.ed-mark', el), find = $('.ed-find', el), fi = $('input', find);
      ta.setAttribute('aria-label', `Editor for ${rp}`);
      let eol = '\n', clean = '', lines = 0, tabMoves = false;
      const note = (s) => { $('.ed-note', el).textContent = s; };
      const lang = () => t.path.split('.').pop();
      function paint() {
        const v = ta.value, plain = v.length > BIG;
        el.classList.toggle('plain', plain);
        // The last line needs something in it, or the box ends up one line short.
        if (plain) hl.textContent = v + ' '; else hl.innerHTML = window.highlight(v, lang()) + ' ';
        const n = v.split('\n').length;
        if (n !== lines) { lines = n; num.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n'); }
        const dirty = v !== clean;
        if (dirty !== t.dirty) { t.dirty = dirty; renderTabs(); }
        $('[data-save]', el).disabled = !dirty;
      }
      t.load = (x) => {
        eol = /\r\n/.test(x.text) ? '\r\n' : '\n'; t.rev = x.rev;
        clean = x.text.replace(/\r\n/g, '\n');
        const at = ta.selectionStart; ta.value = clean; ta.setSelectionRange(Math.min(at, clean.length), Math.min(at, clean.length));
        ta.readOnly = !!x.readOnly; note(x.readOnly ? 'Read only: this file is not UTF-8' : ''); paint();
      };
      t.stale = () => note('Changed on disk');
      t.focus = () => ta.focus({ preventScroll: true });
      t.setPath = (p) => { t.path = p; $('.ed-path', el).textContent = p; ta.setAttribute('aria-label', `Editor for ${p}`); };
      const lineAt = (pos) => ta.value.slice(0, pos).split('\n').length;
      t.where = () => { const pos = ta.selectionStart, before = ta.value.slice(0, pos); return `Line ${before.split('\n').length}, column ${pos - before.lastIndexOf('\n')}`; };
      function reveal(line) { mark.hidden = false; mark.style.top = (line - 1) * LINE + 'px'; sc.scrollTop = Math.max(0, (line - 1) * LINE - sc.clientHeight / 3); }
      t.goto = (line) => {
        let pos = 0; for (let i = 1; i < line; i++) { const k = ta.value.indexOf('\n', pos); if (k < 0) break; pos = k + 1; }
        t.focus(); ta.setSelectionRange(pos, pos); reveal(line); status();
      };
      t.save = async (force) => {
        if (!t.dirty && !force) return true;
        const text = ta.value;
        try {
          const r = await api('/api/file/save', { path: t.path, text: eol === '\n' ? text : text.replace(/\n/g, eol), rev: force ? undefined : t.rev });
          t.rev = r.rev; clean = text; note(''); paint(); toast(`Saved ${base(t.path)}`); loadGit(); return true;
        } catch (e) {
          if (!/changed on disk/.test(e.message)) { toast(e.message); return false; }
          const a = await ask({ title: `${base(t.path)} changed while you were editing`, text: 'Conduit or another program saved a newer version of this file.', buttons: [{ label: 'Cancel', value: null }, { label: 'Load the newer one', value: 'load' }, { label: 'Keep mine', value: 'mine', kind: 'primary' }] });
          if (a === 'mine') return t.save(true);
          if (a === 'load') { try { t.load(await api(`/api/file?path=${encodeURIComponent(t.path)}`)); } catch (x) { toast(x.message); } }
          return false;
        }
      };
      t.ask = () => {
        const a = ta.selectionStart, b = ta.selectionEnd;
        const from = lineAt(a), to = lineAt(Math.max(a, b - 1));
        addToPrompt(`@${t.path} ${a !== b ? `(line${from === to ? ` ${from}` : `s ${from} to ${to}`}) ` : ''}`);
        if (app.dataset.view === 'code') setView(narrow() ? 'chat' : 'split');
        $('#input').focus();
      };

      // Find
      const search = (step) => {
        const q = fi.value.toLowerCase(), text = ta.value.toLowerCase(); const out = $('span', find);
        if (!q) { out.textContent = ''; mark.hidden = true; return; }
        const all = []; for (let i = text.indexOf(q); i >= 0 && all.length < 5000; i = text.indexOf(q, i + q.length)) all.push(i);
        if (!all.length) { out.textContent = 'No matches'; mark.hidden = true; return; }
        let k = all.findIndex((i) => i >= ta.selectionStart); if (k < 0) k = 0;
        if (step) k = (all[k] === ta.selectionStart ? k + step : step > 0 ? k : k - 1);
        k = (k + all.length) % all.length;
        ta.setSelectionRange(all[k], all[k] + q.length); reveal(lineAt(all[k]));
        out.textContent = `${k + 1} of ${all.length}`;
      };
      t.find = () => { find.hidden = false; const s = ta.value.slice(ta.selectionStart, ta.selectionEnd); if (s && !s.includes('\n')) fi.value = s; fi.focus(); fi.select(); if (fi.value) search(0); };
      const endFind = () => { find.hidden = true; mark.hidden = true; ta.focus({ preventScroll: true }); };
      fi.oninput = () => search(0);
      find.onkeydown = (e) => { if (e.key === 'Enter' && e.target === fi) { e.preventDefault(); search(e.shiftKey ? -1 : 1); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endFind(); } };
      $('[data-prev]', find).onclick = () => search(-1); $('[data-next]', find).onclick = () => search(1); $('[data-x]', find).onclick = endFind;

      ta.addEventListener('input', () => { mark.hidden = true; paint(); });
      ta.addEventListener('blur', () => { tabMoves = false; });
      ta.addEventListener('keydown', (e) => {
        // Tab indents here. After Escape it moves on to the next control, so the keyboard is never trapped.
        if (e.key === 'Escape') { tabMoves = true; return; }
        if (ta.readOnly || e.isComposing) return;
        if (e.key === 'Tab' && !e.shiftKey && !tabMoves) { e.preventDefault(); document.execCommand('insertText', false, /^\t/m.test(ta.value) ? '\t' : '  '); }
        else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
          const s = ta.value.slice(ta.value.lastIndexOf('\n', ta.selectionStart - 1) + 1, ta.selectionStart);
          e.preventDefault(); document.execCommand('insertText', false, '\n' + s.match(/^[ \t]*/)[0] + (/[{([:]$/.test(s) ? (/^\t/m.test(ta.value) ? '\t' : '  ') : ''));
        }
        if (e.key !== 'Tab') tabMoves = false;
      });
      const tr = $('[data-trace]', el);
      /** The memory of this one file: who worked on it, and what it is connected to. */
      t.trace = () => { const x = trace?.(t.path), n = x ? x.chats.length + x.uses.length + x.used.length : 0; tr.hidden = !n; tr.textContent = x?.chats.length ? `${x.chats.length} chat${x.chats.length === 1 ? '' : 's'}` : `${n} linked`; tr.onclick = (e) => traceMenu(e, x); };
      t.trace();
      $('[data-save]', el).onclick = () => t.save(); $('[data-ask]', el).onclick = t.ask;
      t.setPath(rp); t.load(f);
      return t;
    }

    function traceMenu(e, x) {
      const files_ = (list) => list.slice(0, 8).map((p) => ({ label: p, run: () => openFile(p) }));
      const part = (title, list) => (list.length ? [{ title }, ...list] : []);
      menu(e, [...part('Chats about this file', x.chats.slice(0, 8).map((c) => ({ label: c.title, run: () => onRecall(c.id) }))), ...part('It uses', files_(x.uses)), ...part('Used by', files_(x.used))]);
    }

    // ---------- diffs ----------
    async function openDiff(p) {
      let t = tabs.find((x) => x.kind === 'diff' && x.path === p);
      if (!t) {
        t = { id: ++seq, kind: 'diff', path: p, el: h('div', 'ed'), dirty: false, focus() {}, async save() { return true; } };
        t.load = async () => {
          let d; try { d = await api('/api/git/diff', { path: p }); } catch (e) { t.el.replaceChildren(h('div', 'mp-empty', esc(e.message))); return; }
          const rows = String(d.text || '').split('\n').map((l) => {
            const cls = d.untracked || /^\+(?!\+\+ )/.test(l) ? 'add' : /^-(?!-- )/.test(l) ? 'del' : /^@@/.test(l) ? 'hunk' : /^(diff |index |--- |\+\+\+ |new file|deleted file)/.test(l) ? 'meta' : '';
            return `<span class="dline ${cls}">${esc(l) || ' '}</span>`;
          }).join('');
          t.el.innerHTML = `<div class="ed-bar"><span class="ed-path">${esc(p)}</span>${d.untracked ? '<span class="ed-note">New file</span>' : ''}<span class="grow"></span><button class="mini" type="button" data-open>Open file</button><button class="mini" type="button" data-drop>${d.untracked ? 'Delete file' : 'Discard changes'}</button></div><pre class="difftext">${d.text ? rows : '<span class="dline meta">No changes to show.</span>'}</pre>`;
          $('[data-open]', t.el).onclick = () => openFile(p); $('[data-drop]', t.el).onclick = () => discard([p]);
        };
        tabs.push(t); $('#ed-bodies').append(t.el); await t.load();
      }
      show(t);
    }

    // ---------- file tree ----------
    const dirs = new Map(), open = new Set(); let rows = [], cursor = null, editing = null;
    const files = createPicker(() => renderTree());
    async function loadDir(d) { dirs.set(d, (await api(`/api/files?dir=${encodeURIComponent(d || '.')}`)).entries); }
    async function loadTree() {
      const want = ['', ...open];
      await Promise.all(want.map((d) => loadDir(d).catch((e) => { dirs.delete(d); open.delete(d); if (!d) toast(e.message); })));
      if (!editing) renderTree();
    }
    function renderTree() {
      const box = $('#tree'), top = box.scrollTop, hadFocus = box.contains(document.activeElement); box.replaceChildren(); rows = [];
      const marks = new Map(git.files.map((f) => [f.path, f.status]));
      const walk = (d, depth) => { for (const e of dirs.get(d) || []) { rows.push({ ...e, depth }); if (e.dir && open.has(e.path)) walk(e.path, depth + 1); } };
      walk('', 0);
      const order = rows.map((r) => r.path); files.keep(order);
      if (editing?.make) box.append(nameRow('', editing.make.depth, editing.make.dir));
      for (const r of rows) {
        if (editing?.rename === r.path) { box.append(nameRow(r.name, r.depth, r.dir)); continue; }
        const mark = r.dir ? (git.files.some((f) => f.path.startsWith(r.path + '/')) ? 'M' : '') : marks.get(r.path) || '';
        const b = h('div', `frow${files.set.has(r.path) ? ' sel' : ''}${active?.path === r.path ? ' on' : ''}${mark ? ` g-${esc(mark)}` : ''}`);
        b.style.paddingLeft = 8 + r.depth * 14 + 'px'; b.tabIndex = r.path === (cursor ?? order[0]) ? 0 : -1; b.dataset.path = r.path; b.title = r.path;
        b.setAttribute('role', 'treeitem'); b.setAttribute('aria-level', r.depth + 1); b.setAttribute('aria-selected', files.set.has(r.path)); if (r.dir) b.setAttribute('aria-expanded', open.has(r.path));
        b.innerHTML = `${files.on ? '<i class="tick"></i>' : ''}${r.dir ? I.chev : '<i class="tw"></i>'}<span class="t">${esc(r.name)}</span>${mark && !r.dir ? `<span class="gm">${esc(mark)}</span>` : ''}`;
        b.onclick = (e) => { cursor = r.path; if (!files.click(e, r.path, order)) enter(r); };
        b.oncontextmenu = (e) => { cursor = r.path; fileMenu(e, r); };
        box.append(b);
        if (editing?.make && editing.make.after === r.path) { box.firstElementChild.remove(); box.append(nameRow('', editing.make.depth, editing.make.dir)); }
      }
      if (!rows.length && !editing) box.append(h('div', 'mp-empty', 'This folder is empty.'));
      $('#files-pick').classList.toggle('on', files.on);
      selBar($('#files-sel'), files, order, [{ label: 'Ask about', run: () => { addToPrompt([...files.set].map((p) => `@${p} `).join('')); files.stop(); } }, { label: `Delete ${files.set.size || ''}`.trim(), kind: 'danger', run: () => removeFiles([...files.set]) }]);
      box.scrollTop = top;
      const inp = $('.name-in', box); if (inp) { inp.focus(); const dot = inp.value.lastIndexOf('.'); inp.setSelectionRange(0, dot > 0 ? dot : inp.value.length); } else if (hadFocus) focusRow(cursor);
    }
    function focusRow(p) { const el = [...$('#tree').children].find((x) => x.dataset.path === p); if (el) { cursor = p; el.tabIndex = 0; el.focus(); } }
    async function enter(r) {
      if (!r.dir) return openFile(r.path);
      if (open.has(r.path)) open.delete(r.path); else { open.add(r.path); try { await loadDir(r.path); } catch (e) { toast(e.message); } }
      renderTree();
    }
    function fileMenu(e, r) {
      const many = files.set.size > 1 && files.set.has(r.path) ? [...files.set] : [r.path];
      const inside = r.dir ? r.path : dirOf(r.path);
      menu(e, [
        many.length === 1 && !r.dir && { label: 'Open', run: () => openFile(r.path) },
        { label: many.length > 1 ? `Ask about ${many.length} items` : 'Ask about this', run: () => addToPrompt(many.map((p) => `@${p} `).join('')) }, '-',
        { label: 'New file here', run: () => makeName(false, inside) }, { label: 'New folder here', run: () => makeName(true, inside) }, '-',
        many.length === 1 && { label: 'Rename', key: 'F2', run: () => { editing = { rename: r.path }; renderTree(); } },
        many.length === 1 && { label: 'Copy path', run: () => copy(r.path) },
        { label: many.length > 1 ? `Delete ${many.length} items` : 'Delete', key: 'Del', danger: true, run: () => removeFiles(many) },
      ]);
    }
    async function makeName(dir, inside = '') {
      side('files');
      if (inside && !open.has(inside)) { open.add(inside); await loadDir(inside).catch(() => {}); }
      editing = { make: { dir, inside, after: inside || null, depth: inside ? inside.split('/').length : 0 } };
      renderTree();
    }
    function nameRow(value, depth, dir) {
      const el = h('div', 'frow naming', dir ? I.chev : '<i class="tw"></i>'); el.style.paddingLeft = 8 + depth * 14 + 'px';
      const inp = h('input', 'name-in'); inp.value = value; inp.spellcheck = false; inp.placeholder = dir ? 'Folder name' : 'File name'; inp.setAttribute('aria-label', inp.placeholder);
      const job = editing; let done = false;
      const finish = async (go) => {
        if (done) return; done = true; editing = null;
        const name = inp.value.trim();
        if (go && name && name !== value) {
          try {
            if (job.rename) {
              const to = (dirOf(job.rename) ? dirOf(job.rename) + '/' : '') + name;
              const r = await api('/api/file/move', { from: job.rename, to });
              for (const t of tabs) if (t.path === job.rename || t.path.startsWith(job.rename + '/')) { const np = r.path + t.path.slice(job.rename.length); if (t.setPath) t.setPath(np); else t.path = np; }
              cursor = r.path; renderTabs();
            } else {
              const r = await api('/api/file/new', { path: (job.make.inside ? job.make.inside + '/' : '') + name, dir: job.make.dir });
              cursor = r.path; if (!job.make.dir) openFile(r.path);
            }
          } catch (e) { toast(e.message); }
        }
        await loadTree(); loadGit();
      };
      inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); finish(false); } };
      inp.onblur = () => finish(true);
      el.append(inp); return el;
    }
    async function removeFiles(paths) {
      if (!paths.length) return;
      const hit = tabs.filter((t) => t.dirty && paths.some((p) => t.path === p || t.path.startsWith(p + '/')));
      if (hit.length && (await ask({ title: `Delete with unsaved changes?`, text: `${hit.map((t) => base(t.path)).join(', ')} has changes you haven't saved. Undo brings back the saved version only.`, buttons: [{ label: 'Cancel', value: null }, { label: 'Delete', value: 1, kind: 'danger' }] })) !== 1) return;
      try {
        const r = await api('/api/file/delete', { paths });
        const lost = new Set(r.failed.map((f) => f.path));
        for (const t of tabs.slice()) if (paths.some((p) => !lost.has(p) && (t.path === p || t.path.startsWith(p + '/')))) { t.dirty = false; await close(t); }
        files.stop();
        undoable(`Deleted ${r.count} item${r.count === 1 ? '' : 's'}${r.failed.length ? `. ${r.failed.length} could not be deleted: ${r.failed[0].reason}` : ''}`, r.undo);
      } catch (e) { toast(e.message); }
      await loadTree(); loadGit();
    }
    function treeKeys(e) {
      if (e.target.tagName === 'INPUT') return;
      const i = rows.findIndex((r) => r.path === e.target.dataset?.path); const r = rows[i];
      const go = (k) => { if (rows[k]) { e.preventDefault(); if (r && e.shiftKey) { files.anchor ??= r.path; files.click({ shiftKey: true }, rows[k].path, rows.map((x) => x.path)); } focusRow(rows[k].path); } };
      if (e.key === 'ArrowDown') go(i + 1); else if (e.key === 'ArrowUp') go(i - 1);
      else if (!r) return;
      else if (e.key === 'ArrowRight' && r.dir && !open.has(r.path)) { e.preventDefault(); enter(r); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); if (r.dir && open.has(r.path)) enter(r); else if (dirOf(r.path)) focusRow(dirOf(r.path)); }
      else if (e.key === 'Enter') { e.preventDefault(); enter(r); }
      else if (e.key === ' ') { e.preventDefault(); files.click({ ctrlKey: true }, r.path, rows.map((x) => x.path)); }
      else if (e.key === 'F2') { e.preventDefault(); editing = { rename: r.path }; renderTree(); }
      else if (e.key === 'Delete') { e.preventDefault(); removeFiles(files.set.size ? [...files.set] : [r.path]); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); files.set.clear(); files.all(rows.map((x) => x.path)); }
      else if (e.key === 'Escape' && files.on) { e.preventDefault(); e.stopPropagation(); files.stop(); }
    }

    // ---------- git changes ----------
    const picks = createPicker(() => renderGit());
    async function loadGit() {
      try { git = await api('/api/git'); } catch (e) { git = { repo: false, files: [], reason: e.message }; }
      renderGit(); if (!editing) renderTree(); status();
    }
    function renderGit() {
      const box = $('#changes'); box.replaceChildren();
      const order = git.files.map((f) => f.path); picks.keep(order);
      const badge = $('#rail-n'); badge.hidden = !order.length; badge.textContent = order.length > 99 ? '99+' : order.length;
      $('#changes-pick').classList.toggle('on', picks.on); $('#changes-pick').disabled = !order.length;
      if (!git.repo) box.append(h('div', 'mp-empty', esc(git.reason || "This folder isn't a git repository, so there is nothing to compare with.")));
      else if (!order.length) box.append(h('div', 'mp-empty', 'No changes since the last commit.'));
      for (const f of git.files) {
        const row = h('div', `grow-row${picks.set.has(f.path) ? ' sel' : ''}`);
        const b = h('button', 'gitem', `${picks.on ? '<i class="tick"></i>' : ''}<span class="gstat ${esc(f.status)}">${esc(f.status)}</span><span class="t">${esc(base(f.path))}</span><span class="gdir">${esc(dirOf(f.path))}</span>`); b.type = 'button'; b.title = f.path;
        b.onclick = (e) => { if (!picks.click(e, f.path, order)) openDiff(f.path); };
        row.oncontextmenu = (e) => menu(e, [{ label: 'Show changes', run: () => openDiff(f.path) }, f.status !== 'D' && { label: 'Open file', run: () => openFile(f.path) }, '-', { label: 'Discard changes', danger: true, run: () => discard([f.path]) }]);
        row.append(b);
        if (!picks.on) { const u = h('button', 'icon-btn row-act', I.undo); u.type = 'button'; u.title = 'Discard changes'; u.setAttribute('aria-label', `Discard changes in ${base(f.path)}`); u.onclick = () => discard([f.path]); row.append(u); }
        box.append(row);
      }
      selBar($('#changes-sel'), picks, order, [{ label: `Discard ${picks.set.size || ''}`.trim(), kind: 'danger', run: () => discard([...picks.set]) }]);
    }
    async function discard(paths) {
      try {
        const r = await api('/api/git/discard', { paths });
        picks.stop();
        undoable(`Discarded changes in ${r.count} file${r.count === 1 ? '' : 's'}${r.failed.length ? `. ${r.failed.length} could not be changed` : ''}`, r.undo);
      } catch (e) { toast(e.message); }
      refresh(true);
    }

    // ---------- search ----------
    let findTimer = null, findNo = 0;
    const flags = { matchCase: false, regex: false };
    async function runFind() {
      const q = $('#find-q').value, box = $('#find-out'), no = ++findNo;
      box.hidden = !q; $('#tree').hidden = $('#files-row').hidden = !!q; // results stand where the tree was
      if (!q) { box.replaceChildren(); return; }
      let r; try { r = await api('/api/search', { q, ...flags }); } catch (e) { if (no === findNo) box.replaceChildren(h('div', 'mp-empty', esc(e.message))); return; }
      if (no !== findNo) return;
      box.replaceChildren();
      const by = new Map(); for (const x of r.hits) by.set(x.path, [...(by.get(x.path) || []), x]);
      box.append(h('div', 'find-sum', r.hits.length ? `${r.more ? 'First ' : ''}${r.hits.length} match${r.hits.length === 1 ? '' : 'es'} in ${by.size} file${by.size === 1 ? '' : 's'}` : 'No matches'));
      let re = null; try { re = new RegExp(flags.regex ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags.matchCase ? '' : 'i'); } catch {}
      for (const [p, hits] of by) {
        const head = h('div', 'find-file', `<span class="t">${esc(base(p))}</span><span class="gdir">${esc(dirOf(p))}</span>`); head.title = p; box.append(head);
        for (const x of hits) {
          // Patterns the user types run in the server with a time limit; here only plain words are marked.
          const m = !flags.regex && re ? x.text.match(re) : null;
          const from = m ? Math.max(0, m.index - 24) : 0;
          const b = h('button', 'find-hit', `<i>${x.line}</i><span>${m ? `${from ? '…' : ''}${esc(x.text.slice(from, m.index))}<mark>${esc(m[0])}</mark>${esc(x.text.slice(m.index + m[0].length))}` : esc(x.text)}</span>`); b.type = 'button';
          b.onclick = () => openFile(p, x.line); box.append(b);
        }
      }
    }

    // ---------- terminal ----------
    let termLog = '', running = false, stopped = false, histAt = -1, draft = '';
    const hist = () => { try { return JSON.parse(localStorage.getItem('conduit.term') || '[]'); } catch { return []; } };
    function write(s) {
      termLog = (termLog + s).slice(-400_000); const out = $('#term-out');
      const stick = out.scrollHeight - out.scrollTop - out.clientHeight < 40;
      out.textContent = termLog; if (stick) out.scrollTop = out.scrollHeight;
    }
    function setRunning(on) { running = on; $('#term-stop').hidden = !on; $('#term-in').placeholder = on ? 'Running. Stop it to run another command' : 'Run a command in the project folder'; $('#term-in').readOnly = on; $('#rail-term').classList.toggle('busy', on); }
    async function runCommand(cmd) {
      if (running) { toast('A command is already running'); return; }
      const hst = hist().filter((x) => x !== cmd); hst.unshift(cmd); try { localStorage.setItem('conduit.term', JSON.stringify(hst.slice(0, 60))); } catch {}
      histAt = -1; draft = ''; write(`$ ${cmd}\n`); setRunning(true);
      try { await api('/api/term/run', { command: cmd }); } catch (e) { write(`[${e.message}]\n`); setRunning(false); }
    }
    function onEvent(type, d) {
      if (type === 'term_output') write(d.data);
      else if (type === 'term_done') { if (termLog && !termLog.endsWith('\n')) write('\n'); if (d.error) write(`[${d.error}]\n`); else if (stopped) write('[stopped]\n'); else if (d.code) write(`[exit ${d.code}]\n`); stopped = false; setRunning(false); refresh(); }
    }

    // ---------- keeping up with the disk ----------
    let timer = null;
    /** Files may have changed: read the tree, git and open tabs again. Unsaved work in a tab is never replaced. */
    function refresh(now) {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        if (lay.side === 'files' || dirs.size) loadTree();
        loadGit();
        for (const t of tabs.slice()) {
          if (t === mind) continue;
          if (t.kind === 'diff') { t.load(); continue; }
          let f; try { f = await api(`/api/file?path=${encodeURIComponent(t.path)}`); } catch { if (!t.dirty) close(t); else t.stale?.(); continue; }
          if (f.rev === t.rev || f.binary) continue;
          if (t.dirty) t.stale(); else t.load(f);
        }
      }, now ? 0 : 400);
    }
    function status() {
      $('#st-branch').hidden = !git.repo; $('#st-branch').firstChild.textContent = git.repo ? `${git.branch}${git.files.length ? `, ${git.files.length} changed` : ''}` : '';
      $('#st-pos').textContent = active?.where && !active.el.hidden && app.dataset.view !== 'chat' ? active.where() : '';
    }
    /** Another project was opened. Returns false when the user wants to keep an unsaved file. */
    const closeAll = () => closeMany(tabs.slice());
    function reset() { dirs.clear(); open.clear(); files.stop(); picks.stop(); cursor = null; $('#find-q').value = ''; runFind(); refresh(true); }

    // ---------- wiring up ----------
    function keys(e) {
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      if (!mod || e.altKey) return false;
      const hit = (fn) => { e.preventDefault(); fn(); return true; };
      if (e.shiftKey && k === 'f') return hit(() => side('search'));
      if (e.shiftKey && k === 'e') return hit(() => side('files'));
      if (e.shiftKey && k === 'b') return hit(() => { side('chats'); show(mind); });
      if (e.shiftKey && k === 'g') return hit(() => side('changes'));
      if (e.key === '`' || e.code === 'Backquote') return hit(() => terminal());
      if (e.shiftKey) return false;
      if (k === 'b') return hit(toggleSide);
      if (k === 'j') return hit(() => setView(app.dataset.view === 'code' ? 'split' : 'code'));
      if (k === 's') return hit(() => { if (active?.dirty) active.save(); });
      if (k === 'w' && active !== mind && app.dataset.view !== 'chat') return hit(() => close(active));
      if (k === 'f' && active?.find && app.dataset.view !== 'chat' && !e.target.closest('.main')) return hit(() => active.find());
      return false;
    }
    document.querySelectorAll('#rail [data-side]').forEach((b) => { b.onclick = () => side(b.dataset.side); });
    $('#rail-term').onclick = () => terminal();
    $('#t-side').onclick = toggleSide;
    $('#t-chat').onclick = () => setView(app.dataset.view === 'code' ? (innerWidth <= 760 ? 'chat' : 'split') : 'code');
    document.querySelectorAll('#talk [data-talk]').forEach((b) => { b.onclick = () => talk(b.dataset.talk); });
    dragger($('#drag-side'), () => lay.sideW, (n) => { lay.sideW = between(n, 270, 520); }, 'x');
    dragger($('#drag-chat'), () => lay.chatW, (n) => { lay.chatW = between(n, 320, Math.max(320, innerWidth - 620)); }, 'x-');
    dragger($('#drag-term'), () => lay.termH, (n) => { lay.termH = between(n, 110, Math.max(110, innerHeight - 260)); }, 'y');
    $('#file-new').onclick = () => makeName(false); $('#folder-new').onclick = () => makeName(true);
    $('#files-pick').onclick = () => { if (files.on) files.stop(); else { files.on = true; renderTree(); } };
    $('#changes-pick').onclick = () => { if (picks.on) picks.stop(); else { picks.on = true; renderGit(); } };
    $('#changes-refresh').onclick = () => refresh(true);
    $('#tree').addEventListener('keydown', treeKeys);
    $('#tree').addEventListener('contextmenu', (e) => { if (e.target === $('#tree')) menu(e, [{ label: 'New file', run: () => makeName(false) }, { label: 'New folder', run: () => makeName(true) }]); });
    $('#find-q').oninput = () => { clearTimeout(findTimer); findTimer = setTimeout(runFind, 250); };
    $('#find-q').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(findTimer); runFind(); } };
    for (const [id, f] of [['#find-case', 'matchCase'], ['#find-re', 'regex']]) $(id).onclick = () => { flags[f] = !flags[f]; $(id).classList.toggle('on', flags[f]); $(id).setAttribute('aria-pressed', flags[f]); runFind(); };
    $('#term-form').onsubmit = (e) => { e.preventDefault(); const i = $('#term-in'), cmd = i.value.trim(); if (!cmd || running) return; i.value = ''; runCommand(cmd); };
    $('#term-stop').onclick = () => { stopped = true; api('/api/term/stop', {}).catch((e) => toast(e.message)); };
    $('#term-clear').onclick = () => { termLog = ''; $('#term-out').textContent = ''; $('#term-in').focus(); };
    $('#term-close').onclick = () => terminal(false);
    $('#term-in').onkeydown = (e) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      const hst = hist(), i = $('#term-in'); if (!hst.length) return; e.preventDefault();
      if (histAt < 0) draft = i.value;
      histAt = between(histAt + (e.key === 'ArrowUp' ? 1 : -1), -1, hst.length - 1);
      i.value = histAt < 0 ? draft : hst[histAt];
    };
    $('#st-branch').onclick = () => side('changes');
    document.addEventListener('selectionchange', () => { if (document.activeElement?.closest?.('.ed')) status(); });
    document.addEventListener('mousedown', (e) => { if (!e.target.closest('#menu')) closeMenu(); });
    $('#menu').onkeydown = (e) => {
      const all = [...$('#menu').querySelectorAll('button')], i = all.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus(); }
    };
    addEventListener('resize', applyLayout);
    addEventListener('focus', () => refresh());
    addEventListener('beforeunload', (e) => { if (tabs.some((t) => t.dirty)) { e.preventDefault(); e.returnValue = ''; } });
    setRunning(false); renderTabs(); applyLayout();

    return { talk, showMind: () => show(mind), get mindOpen() { return active === mind && app.dataset.view !== 'chat'; }, get current() { return active.kind === 'file' ? active.path : ''; }, retrace() { for (const t of tabs) t.trace?.(); }, openFile, openDiff, side, toggleSide, terminal, setView, newFile: () => makeName(false), refresh, reset, closeAll, onEvent, keys, ask, menu, selBar, undoable, get view() { return app.dataset.view; } };
  }

  window.createIde = createIde;
  window.createPicker = createPicker;
})();
