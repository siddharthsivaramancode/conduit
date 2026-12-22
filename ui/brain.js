// The brain: a board of the project's files, the chats wired to the files they touched, and the agents moving between them.
// Next to it, the team panel hands out jobs and shows the shared notes.
(() => {
  const NS = 'http://www.w3.org/2000/svg';
  const CLAUDE = '#EFE6D5', PADS = 14, FILES = 110;
  const VERB = { read: 'reading', edit: 'editing', search: 'searching', run: 'running', web: 'on the web', other: 'working' };

  function ago(t) {
    const s = (Date.now() - t) / 1000;
    if (s < 60) return 'now'; if (s < 3600) return Math.floor(s / 60) + 'm'; if (s < 86400) return Math.floor(s / 3600) + 'h';
    if (s < 86400 * 30) return Math.floor(s / 86400) + 'd'; return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function createBrain({ $, h, esc, api, toast, ide, state, wireOf, openChat, addToPrompt }) {
    const B = { chats: [], claude: { found: false, on: false }, q: '', scope: 'here', src: 'all', picked: null, hover: null, team: { agents: [], jobs: [], board: [] }, chosen: new Set(), edit: false, open: false, loaded: false };
    const map = $('#map'), wires = $('#map-wires'), cursors = $('#map-cursors');
    const live = new Map(); // agent id -> { el, file, timer }
    const extra = new Map(); // files an agent touched since the last load
    const rows = new Map(); // file path -> its row on the board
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
    async function loadTeam() { try { B.team = await api('/api/team'); if (!B.chosen.size) { const a = B.team.agents.find((x) => x.ready); if (a) B.chosen.add(a.id); } drawTeam(); } catch (e) { toast(e.message); } }
    function show() { B.open = true; load(); loadTeam(); }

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

    // ---------- the board ----------
    function drawMap() {
      const chats = shown().filter((c) => c.files.length), pads = chats.slice(0, PADS);
      if (B.picked && !pads.some((c) => c.id === B.picked)) { const p = chats.find((c) => c.id === B.picked); if (p) pads[pads.length >= PADS ? PADS - 1 : pads.length] = p; }
      const score = new Map();
      for (const f of extra.keys()) score.set(f, 1e6);
      pads.forEach((c, i) => c.files.forEach((f) => score.set(f.path, (score.get(f.path) || 0) + 20 - i + (f.kind === 'edit' ? 4 : 0))));
      for (const c of chats.slice(PADS)) for (const f of c.files) score.set(f.path, (score.get(f.path) || 0) + .1);
      const files = [...score].sort((a, b) => b[1] - a[1]).slice(0, FILES).map(([f]) => f);
      const dirs = new Map();
      for (const f of files.sort()) { const d = f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : ''; if (!dirs.has(d)) dirs.set(d, []); dirs.get(d).push(f); }

      const left = $('#map-pads'); left.replaceChildren(); pads.forEach((c) => {
        const b = h('button', 'pad'); b.type = 'button'; b.dataset.id = c.id; b.style.setProperty('--w', colour(c)); b.append(line(h('span', 't'), c.title), h('i', c.source));
        b.onclick = () => pick(c.id); b.onmouseenter = b.onfocus = () => light(c.id); b.onmouseleave = b.onblur = () => light(null); left.append(b);
      });
      const board = $('#map-board'); board.replaceChildren(); rows.clear();
      const count = Math.max(1, Math.min(4, Math.floor((map.clientWidth - 250) / 220))), cols = Array.from({ length: count }, () => ({ el: h('div', 'mcol'), n: 0 }));
      for (const [d, list] of [...dirs].sort((a, b) => b[1].length - a[1].length)) {
        const chip = h('section', 'chip'); chip.append(line(h('h3'), d || 'Top folder'));
        for (const f of list) {
          const r = h('button', 'pin'); r.type = 'button'; r.title = `Open ${f}`; r.append(h('i'), line(h('span'), f.split('/').pop()));
          r.onclick = () => ide.openFile(f); r.onmouseenter = () => light(null, f); r.onmouseleave = () => light(null); rows.set(f, r); chip.append(r);
        }
        const c = cols.reduce((a, b) => (b.n < a.n ? b : a)); c.n += list.length + 2; c.el.append(chip);
      }
      board.append(...cols.map((c) => c.el));
      $('#map-empty').hidden = files.length > 0;
      $('#map-empty').textContent = B.loaded ? 'Chats that read or change files here will be wired to those files. Give an agent a job on the right to start.' : 'Reading your chats';
      route(pads); for (const l of live.values()) place(l);
    }
    /** Draw a double-line wire from each chat to each file, behind the chips. */
    function route(pads) {
      wires.replaceChildren();
      const o = map.querySelector('.map-in').getBoundingClientRect(), padEls = new Map([...$('#map-pads').children].map((e) => [e.dataset.id, e]));
      wires.setAttribute('width', o.width); wires.setAttribute('height', o.height);
      pads.forEach((c, i) => {
        const p = padEls.get(c.id)?.getBoundingClientRect(); if (!p) return;
        const g = document.createElementNS(NS, 'g'); g.dataset.id = c.id; g.style.setProperty('--w', colour(c));
        const x0 = p.right - o.left, y0 = p.top + p.height / 2 - o.top; let d = '';
        for (const f of c.files) {
          const t = rows.get(f.path)?.getBoundingClientRect(); if (!t) continue;
          const x1 = t.left - o.left + 6, y1 = t.top + t.height / 2 - o.top, gx = x1 - 13 - (i % 5) * 4, r = Math.min(7, Math.abs(y1 - y0) / 2), s = Math.sign(y1 - y0);
          d += r < 1 ? `M${x0} ${y0}H${x1}` : `M${x0} ${y0}H${gx - r}Q${gx} ${y0} ${gx} ${y0 + s * r}V${y1 - s * r}Q${gx} ${y1} ${gx + r} ${y1}H${x1}`;
        }
        for (const k of ['pipe', 'bore']) { const e = document.createElementNS(NS, 'path'); e.setAttribute('d', d || 'M0 0'); e.setAttribute('class', k); g.append(e); }
        wires.append(g);
      });
      light(null);
    }
    /** Bring one chat's wires, or every chat on one file, to the front. */
    function light(id, file) {
      id ||= file ? null : B.picked;
      const on = new Set(id ? [id] : file ? B.chats.filter((c) => c.files.some((f) => f.path === file)).map((c) => c.id) : []);
      map.classList.toggle('focus', on.size > 0);
      for (const g of [...wires.children]) { const hit = on.has(g.dataset.id); g.classList.toggle('on', hit); if (hit && wires.lastChild !== g) wires.append(g); }
      for (const p of $('#map-pads').children) p.classList.toggle('on', on.has(p.dataset.id));
      const kinds = new Map(); for (const c of B.chats) if (on.has(c.id)) for (const f of c.files) if (kinds.get(f.path) !== 'edit') kinds.set(f.path, f.kind);
      for (const [f, r] of rows) { r.classList.toggle('hit', kinds.has(f)); r.classList.toggle('made', kinds.get(f) === 'edit'); }
    }

    // ---------- live agents ----------
    function act(a) {
      let l = live.get(a.id);
      if (a.kind === 'gone') { if (l) { l.el.classList.add('gone'); clearTimeout(l.timer); l.timer = setTimeout(() => { l.el.remove(); live.delete(a.id); drawLive(); }, 4000); } return; }
      if (!l) {
        l = { el: h('div', 'agent-cur'), file: '' }; l.el.innerHTML = '<svg viewBox="0 0 16 18"><path d="M1.5 1.5 14 9.2 8.3 10.6 5.4 16z"/></svg><span></span>';
        live.set(a.id, l); cursors.append(l.el);
      }
      clearTimeout(l.timer); l.timer = setTimeout(() => act({ id: a.id, kind: 'gone' }), 90_000);
      l.el.classList.remove('gone'); l.el.style.setProperty('--w', a.wire); l.name = a.name; l.kind = a.kind; l.text = a.text; l.wire = a.wire;
      if (a.file) l.file = a.file;
      line(l.el.lastChild, `${a.name} ${VERB[a.kind] || 'working'}`);
      drawLive();
      if (!B.open) return;
      if (a.file && !rows.has(a.file)) { extra.set(a.file, 1); drawMap(); } else place(l);
      const r = rows.get(a.file);
      if (r) { r.style.setProperty('--w', a.wire); r.classList.remove('hot'); void r.offsetWidth; r.classList.add('hot'); if (a.kind === 'edit') r.classList.add('changed'); }
    }
    function place(l) {
      const o = map.querySelector('.map-in').getBoundingClientRect(), r = rows.get(l.file)?.getBoundingClientRect();
      const same = [...live.values()].filter((x) => x.file === l.file), i = same.indexOf(l);
      const x = r ? Math.min(r.right - o.left - 44 - i * 18, o.width - l.el.offsetWidth - 6) : o.width / 2 + i * 26, y = r ? r.top - o.top + r.height * .55 + i * 24 : 14 + i * 26;
      l.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    }
    function drawLive() {
      const n = [...live.values()].filter((l) => !l.el.classList.contains('gone')).length;
      $('#map-live').textContent = n ? `${n} agent${n === 1 ? '' : 's'} working` : 'No agent is working';
      const b = $('#rail-live'); b.hidden = !n; b.textContent = n;
    }

    // ---------- one chat ----------
    async function pick(id) {
      B.picked = B.picked === id ? null : id; const box = $('#brain-card');
      document.querySelectorAll('#brain-list .bc').forEach((b) => b.classList.toggle('on', b.dataset.id === B.picked));
      if (B.picked && ![...$('#map-pads').children].some((p) => p.dataset.id === id)) drawMap(); else light(null);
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
        ide.setView('chat');
        addToPrompt(`Notes from an earlier chat, "${c.title}":\nI asked: ${c.first}\nIt ended with: ${c.last.slice(0, 1500)}\n${c.files.length ? `Files: ${c.files.filter((f) => f.inside).slice(0, 20).map((f) => f.path).join(', ')}\n` : ''}\n`);
        toast('Added below. It goes to the model when you press send.');
      };
      act.append(use);
      if (c.source === 'conduit') { const o = line(h('button', 'btn'), 'Open chat'); o.type = 'button'; o.onclick = () => { const here = B.chats.find((y) => y.id === id)?.here; if (!here) return toast('That chat belongs to another project folder'); ide.setView('chat'); ide.side('chats'); openChat(id); }; act.append(o); }
      box.append(head, meta, body, act);
    }

    // ---------- the team ----------
    function drawTeam() {
      const who = $('#team-agents'); who.replaceChildren();
      for (const a of B.team.agents) {
        const b = h('button', 'ag'); b.type = 'button'; b.disabled = !a.ready; b.style.setProperty('--w', a.wire); const on = B.chosen.has(a.id); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
        b.append(h('i'), line(h('b'), a.name), line(h('span'), a.ready ? a.note : 'Not installed'));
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
        if (j.chat) { const o = line(h('button', 'mini'), j.state === 'asking' ? 'Answer' : 'Open'); o.type = 'button'; o.onclick = () => { ide.setView('chat'); ide.side('chats'); openChat(j.chat); }; top.append(o); }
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
    let rt; new ResizeObserver(() => { if (B.open) { clearTimeout(rt); rt = setTimeout(drawMap, 80); } }).observe(map);

    return {
      layout(view) { const on = view === 'brain'; if (on && !B.open) show(); else if (!on) B.open = false; },
      onEvent(type, d) {
        if (type === 'team_act') act(d);
        else if (type === 'team_jobs') { B.team.jobs = d; drawJobs(); }
        else if (type === 'team_board') { B.team.board = d; if (B.open) { drawBoard(); load(); } }
      },
      reload() { if (B.open) load(); },
      reset() { B.chats = []; B.picked = null; B.loaded = false; extra.clear(); for (const l of live.values()) l.el.remove(); live.clear(); drawLive(); $('#brain-card').hidden = true; if (B.open) show(); },
    };
  }
  window.createBrain = createBrain;
})();
