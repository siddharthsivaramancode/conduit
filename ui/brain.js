// The mind and the team: a map of the project's files, the chats wired to the files they touched, and the agents moving
// between them (drawn by graph.js). The team panel hands out jobs and shows the shared notes.
(() => {
  const CLAUDE = '#EFE6D5';
  const VERB = { read: 'reading', edit: 'editing', search: 'searching', run: 'running', web: 'on the web', other: 'working' };

  function ago(t) {
    const s = (Date.now() - t) / 1000;
    if (s < 60) return 'now'; if (s < 3600) return Math.floor(s / 60) + 'm'; if (s < 86400) return Math.floor(s / 3600) + 'h';
    if (s < 86400 * 30) return Math.floor(s / 86400) + 'd'; return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function createBrain({ $, h, esc, api, toast, ide, state, wireOf, openChat, addToPrompt }) {
    const B = { chats: [], claude: { found: false, on: false }, q: '', scope: 'here', src: 'all', picked: null, hover: null, team: { agents: [], jobs: [], board: [] }, chosen: new Set(), edit: false, open: false, loaded: false };
    const map = $('#map'), cursors = $('#map-cursors');
    const live = new Map(); // agent id -> { el, file, timer }
    const extra = new Map(); // files an agent touched since the last load
    const colour = (c) => (c.source === 'claude' ? CLAUDE : c.via ? wireOf(c.via.provider) : '#9a9a9a');
    const line = (el, text) => { el.textContent = text; return el; };

    // ---------- loading ----------
    let turn = 0;
    async function load() {
      const mine = ++turn;
      for (let i = 0; i < 60; i++) {
        let r; try { r = await api('/api/brain?q=' + encodeURIComponent(B.q)); } catch (e) { toast(e.message); return; }
        if (mine !== turn) return;
        B.chats = r.chats; B.claude = r.claude; B.more = r.more; B.loaded = true; draw();
        if (!r.more) return;
      }
    }
    async function loadTeam() { try { B.team = await api('/api/team'); if (!B.chosen.size) { const a = B.team.agents.find((x) => x.ready && !x.slow && x.id !== 'claude') || B.team.agents.find((x) => x.ready); if (a) B.chosen.add(a.id); } drawTeam(); } catch (e) { toast(e.message); } }
    async function show() { B.open = true; graph.size(); drawLive(); load(); loadTeam(); if (!B.files) { await loadMap(); drawMap(); } }

    // ---------- the list ----------
    const shown = () => B.chats.filter((c) => (B.scope === 'all' || c.here || c.files.length) && (B.src === 'all' || c.source === B.src));
    function drawList() {
      const list = $('#brain-list'), items = shown().slice(0, 200); list.replaceChildren();
      for (const c of items) {
        const b = h('button', 'bc'); b.type = 'button'; b.dataset.id = c.id; b.classList.toggle('on', c.id === B.picked); b.style.setProperty('--w', colour(c));
        b.append(h('i', c.source), line(h('span', 't'), c.title), line(h('span', 'm'), ago(c.updated)));
        b.title = `${c.source === 'claude' ? 'Claude Code' : 'Conduit'}, ${c.folder}`;
        b.onclick = () => pick(c.id); b.onmouseenter = () => light(c.id); b.onmouseleave = () => light(null);
        const li = h('li'); li.append(b); list.append(li);
      }
      if (!items.length) list.append(line(h('li', 'none'), !B.loaded ? 'Reading your chats' : B.q ? 'No chat mentions that' : 'No chats in this project yet'));
      $('#brain-n').textContent = B.more ? `Reading ${B.more} more` : `${shown().length} chat${shown().length === 1 ? '' : 's'}`;
      document.querySelectorAll('#brain-src button').forEach((b) => { const on = b.dataset.src === B.src; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      $('#brain-scope').checked = B.scope === 'all';
      const link = $('#brain-claude'); link.hidden = !B.claude.found;
      $('#brain-claude-text').textContent = B.claude.on ? 'Claude Code is connected. Its chats and live steps show here.' : 'See your Claude Code chats here too. They are read on this computer and sent nowhere.';
      $('#brain-claude-btn').textContent = B.claude.on ? 'Disconnect' : 'Connect Claude Code';
    }

    // ---------- the map ----------
    const graph = window.createGraph({
      box: map, canvas: $('#mind'),
      onFile: (p) => ide.openFile(p),
      onChat: (id) => { if (id ? id !== B.picked : B.picked) pick(id || B.picked); },
      onMenu: (e, n) => ide.menu(e, n.type === 'file' ? [{ label: 'Open', run: () => ide.openFile(n.path) }, { label: 'Ask about this', run: () => { ide.talk('chat'); addToPrompt(`@${n.path} `); } }] : [{ label: 'Read this chat', run: () => { if (B.picked !== n.chat.id) pick(n.chat.id); } }]),
      onMove: (now) => { cursors.classList.toggle('now', !!now); for (const l of live.values()) place(l); if (now) { clearTimeout(moving); moving = setTimeout(() => cursors.classList.remove('now'), 120); } },
    });
    let moving = 0;
    async function loadMap() { try { const m = await api('/api/brain/map'); B.files = m.files; B.links = m.links; B.hidden = m.more; } catch (e) { toast(e.message); } }
    function drawMap() {
      if (!B.files) return;
      const chats = shown().slice(0, 60).map((x) => ({ ...x, wire: colour(x) }));
      graph.set({ files: [...new Set([...B.files, ...extra.keys()])], links: B.links, chats });
      graph.pick(B.picked); graph.open(ide.current); graph.find(B.q ? new Set(chats.map((x) => x.id)) : null);
      const empty = !graph.count().files; $('#map-empty').hidden = !empty; $('#map-empty').textContent = 'This folder is empty. Ask for something on the right and the map grows as files appear.';
      drawLive(); for (const l of live.values()) place(l); ide.retrace();
    }
    const light = (id) => graph.light(id);

    // ---------- live agents ----------
    /** "nemotron-3.5-lightning-30b-a3b" is a lot to carry around on a cursor. */
    const nick = (n) => n.replace(/-\d+b\b.*$/i, '').replace(/-(preview|latest|instruct)$/i, '');
    function act(a) {
      let l = live.get(a.id);
      if (a.kind === 'gone') { if (l) { l.el.classList.add('gone'); clearTimeout(l.timer); l.timer = setTimeout(() => { l.el.remove(); live.delete(a.id); drawLive(); }, 4000); } return; }
      if (!l) {
        l = { el: h('div', 'agent-cur'), file: '' }; l.el.innerHTML = '<svg viewBox="0 0 16 18"><path d="M1.5 1.5 14 9.2 8.3 10.6 5.4 16z"/></svg><span></span>';
        live.set(a.id, l); cursors.append(l.el);
      }
      clearTimeout(l.timer); l.timer = setTimeout(() => act({ id: a.id, kind: 'gone' }), 90_000);
      l.el.classList.remove('gone'); l.el.style.setProperty('--w', a.wire); l.name = a.name; l.kind = a.kind;
      line(l.el.lastChild, `${nick(a.name)} ${VERB[a.kind] || 'working'}`);
      const from = l.file; if (a.file) l.file = a.file;
      drawLive();
      if (a.file && !graph.has(a.file)) { extra.set(a.file, 1); if (B.open) drawMap(); }
      if (B.open) place(l);
      if (a.file) graph.fire(a.file, from, a.wire, a.kind === 'edit');
    }
    function place(l) {
      const s = l.file && graph.spot(l.file), same = [...live.values()].filter((x) => x.file === l.file), i = same.indexOf(l), w = map.clientWidth, t = map.clientHeight;
      const x = s ? s.x + 7 : w / 2 + i * 26, y = s ? s.y + 5 + i * 25 : 52 + i * 26;
      l.el.style.transform = `translate(${Math.round(Math.max(4, Math.min(x, w - l.el.offsetWidth - 6)))}px, ${Math.round(Math.max(4, Math.min(y, t - 40)))}px)`;
    }
    function drawLive() {
      const n = [...live.values()].filter((l) => !l.el.classList.contains('gone')).length, x = graph.count();
      $('#map-live').textContent = !B.files ? 'Reading the project' : `${n ? `${n} agent${n === 1 ? '' : 's'} working` : 'Quiet'}, ${x.files} files${B.hidden ? ` of ${x.files + B.hidden}` : ''}, ${x.chats} chat${x.chats === 1 ? '' : 's'}`;
      map.classList.toggle('busy', n > 0);
      const b = $('#rail-live'); b.hidden = !n; b.textContent = n;
    }

    // ---------- one chat ----------
    async function pick(id) {
      B.picked = B.picked === id ? null : id; const box = $('#brain-card');
      document.querySelectorAll('#brain-list .bc').forEach((b) => b.classList.toggle('on', b.dataset.id === B.picked));
      graph.pick(B.picked);
      if (!B.picked) { box.hidden = true; return; }
      let c; try { c = await api('/api/brain/chat?id=' + encodeURIComponent(id)); } catch (e) { toast(e.message); return; }
      if (B.picked !== id) return;
      box.replaceChildren(); box.hidden = false;
      const head = h('div', 'bk-head'), x = h('button', 'icon-btn', '<svg viewBox="0 0 20 20"><path d="M6 6l8 8M14 6l-8 8"/></svg>'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.onclick = () => pick(id);
      head.append(line(h('h2'), c.title), x);
      const meta = line(h('p', 'bk-meta'), `${c.source === 'claude' ? 'Claude Code' : 'Conduit'}, ${ago(c.updated)}, ${c.files.length} file${c.files.length === 1 ? '' : 's'}`);
      const body = h('div', 'bk-body'); if (c.first) body.append(line(h('p', 'bk-ask'), c.first)); if (c.last) body.append(h('div', 'answer', window.md(c.last)));
      const act = h('div', 'bk-row');
      const use = line(h('button', 'btn primary'), 'Use in chat'); use.type = 'button';
      use.onclick = () => {
        ide.talk('chat');
        addToPrompt(`Notes from an earlier chat, "${c.title}":\nI asked: ${c.first}\nIt ended with: ${c.last.slice(0, 1500)}\n${c.files.length ? `Files: ${c.files.filter((f) => f.inside).slice(0, 20).map((f) => f.path).join(', ')}\n` : ''}\n`);
        toast('Added below. It goes to the model when you press send.');
      };
      act.append(use);
      if (c.source === 'conduit') { const o = line(h('button', 'btn'), 'Open chat'); o.type = 'button'; o.onclick = () => { const here = B.chats.find((y) => y.id === id)?.here; if (!here) return toast('That chat belongs to another project folder'); ide.talk('chat'); openChat(id); }; act.append(o); }
      box.append(head, meta, body, act);
    }

    // ---------- the team ----------
    function drawTeam() {
      const who = $('#team-agents'); who.replaceChildren();
      for (const a of B.team.agents) {
        const b = h('button', 'ag'); b.type = 'button'; b.disabled = !a.ready; b.style.setProperty('--w', a.wire); const on = B.chosen.has(a.id); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
        b.append(h('i'), line(h('b'), a.name), line(h('span', a.slow ? 'warn' : ''), !a.ready ? 'not installed' : a.slow ? 'too slow' : '')); b.title = `${a.name}. ${a.note}`;
        b.onclick = () => { if (on) B.chosen.delete(a.id); else { if (B.edit) B.chosen.clear(); B.chosen.add(a.id); } drawTeam(); }; who.append(b);
      }
      const picked = B.team.agents.filter((a) => B.chosen.has(a.id));
      $('#team-edit').checked = B.edit;
      const only = picked.length === 1 ? picked[0] : null;
      $('#team-note').textContent = !B.edit ? 'They can read this project and answer. Nothing is changed.' : only?.edits === 'asks first' ? 'It asks you before each change.' : only?.edits === 'files only' ? 'Claude can change files here without asking. It gets no terminal or web.' : only ? `${only.name} may change files and run commands without asking.` : 'One agent at a time can change files.';
      $('#team-go').textContent = picked.length > 1 ? `Give to ${picked.length} agents` : 'Give job'; $('#team-go').disabled = !picked.length;
      drawJobs(); drawBoard();
    }
    function drawJobs() {
      const box = $('#team-jobs'); box.replaceChildren();
      for (const j of B.team.jobs.slice(-6).reverse()) {
        const el = h('div', `job s-${j.state}`); el.style.setProperty('--w', j.wire); const busy = /working|asking/.test(j.state);
        const top = h('div', 'job-top'); top.append(h('i'), line(h('b'), j.name), line(h('span'), { working: 'Working', asking: 'Needs your OK', done: 'Done', failed: 'Failed', stopped: 'Stopped' }[j.state]));
        if (j.chat) { const o = line(h('button', 'mini'), j.state === 'asking' ? 'Answer' : 'Open'); o.type = 'button'; o.onclick = () => { ide.talk('chat'); openChat(j.chat); }; top.append(o); }
        if (busy) { const s = line(h('button', 'mini'), 'Stop'); s.type = 'button'; s.onclick = () => api('/api/team/stop', { id: j.id }).catch((e) => toast(e.message)); top.append(s); }
        el.append(top, line(h('p'), j.task)); if (j.last) el.append(line(h('p', 'job-last'), j.last)); box.append(el);
      }
    }
    function drawBoard() {
      const box = $('#team-board'), stick = box.scrollHeight - box.scrollTop - box.clientHeight < 60; box.replaceChildren();
      for (const n of B.team.board) {
        const el = h('article', `note ${/^(clash|result)$/.test(n.kind) ? n.kind : ''} ${n.from === 'You' ? 'me' : ''}`); el.style.setProperty('--w', B.team.agents.find((a) => a.name === n.from)?.wire || '#8f8f8f');
        const top = h('div', 'note-top'); top.append(h('i'), line(h('b'), n.from), line(h('span'), ago(n.at)));
        el.append(top, h('div', 'answer', window.md(String(n.text)))); box.append(el);
      }
      if (!B.team.board.length) box.append(line(h('p', 'none'), 'Nothing yet. Results, warnings and notes land here, and every agent reads them before its next job.'));
      $('#team-clear').hidden = !B.team.board.length;
      if (stick) box.scrollTop = box.scrollHeight;
    }
    async function give() {
      const i = $('#team-task'), task = i.value.trim(); if (!task) return i.focus();
      const ids = [...B.chosen]; let ok = 0;
      for (const agent of ids) { try { await api('/api/team/run', { agent, task, edit: B.edit }); ok++; } catch (e) { toast(e.message); } }
      if (ok) { i.value = ''; B.edit = false; drawTeam(); }
    }

    let again = 0;
    function draw() { drawList(); if (B.open) drawMap(); }
    // ---------- wiring ----------
    let t; $('#brain-q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { B.q = e.target.value.trim(); load(); }, 250); };
    document.querySelectorAll('#brain-src button').forEach((b) => { b.onclick = () => { B.src = b.dataset.src; draw(); }; });
    $('#brain-scope').onchange = (e) => { B.scope = e.target.checked ? 'all' : 'here'; draw(); };
    $('#brain-claude-btn').onclick = async () => { try { await api('/api/brain/claude', { on: !B.claude.on }); B.src = 'all'; load(); } catch (e) { toast(e.message); } };
    $('#team-edit').onchange = (e) => { B.edit = e.target.checked; if (B.edit && B.chosen.size > 1) B.chosen = new Set([[...B.chosen][0]]); drawTeam(); };
    $('#team-form').onsubmit = (e) => { e.preventDefault(); give(); };
    $('#team-task').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); give(); } };
    $('#team-say').onclick = async () => { const i = $('#team-task'); if (!i.value.trim()) return i.focus(); try { await api('/api/team/post', { text: i.value }); i.value = ''; } catch (e) { toast(e.message); } };
    $('#team-clear').onclick = async () => { if (await ide.ask({ title: 'Clear the board?', text: 'Every note on it is deleted. The chats stay.', buttons: [{ label: 'Cancel', value: false }, { label: 'Clear board', value: true, kind: 'danger' }] })) api('/api/team/clear', {}).catch((e) => toast(e.message)); };
    $('#team-link').onclick = () => { const cmd = 'claude mcp add --scope user conduit -- conduit mcp'; navigator.clipboard.writeText(cmd).then(() => toast('Copied. Run it in a terminal once.')).catch(() => toast(cmd)); };
    new ResizeObserver(() => { if (B.open) graph.size(); }).observe(map);
    $('#map-in').onclick = () => graph.zoom(1.35); $('#map-out').onclick = () => graph.zoom(.74); $('#map-fit').onclick = () => graph.fit();

    return {
      layout() { if (!state()) return; const on = ide.mindOpen; graph.open(ide.current); if (on && !B.open) show(); else if (!on) B.open = false; },
      /** What the map knows about one file, for the editor. */
      trace: (path) => graph.trace(path),
      recall(id) { ide.showMind(); if (B.picked !== id) pick(id); },
      onEvent(type, d) {
        if (type === 'team_act') act(d);
        else if (type === 'team_jobs') { B.team.jobs = d; drawJobs(); }
        else if (type === 'team_board') { B.team.board = d; drawBoard(); if (B.open) load(); }
      },
      /** Files or chats may have changed. */
      reload() { clearTimeout(again); again = setTimeout(async () => { if (!B.open) { B.files = null; return; } await loadMap(); drawMap(); load(); }, 700); },
      reset() { B.chats = []; B.files = null; B.picked = null; B.loaded = false; B.chosen.clear(); extra.clear(); for (const l of live.values()) l.el.remove(); live.clear(); drawLive(); $('#brain-card').hidden = true; if (B.open) show(); },
    };
  }
  window.createBrain = createBrain;
})();
