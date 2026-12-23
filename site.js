// Conduit's landing page: the pipe, the demo in the hero, and a few small controls. No libraries and no tracking.
(() => {
  const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const el = (cls, html) => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; return d; };

  // ---------- the demo ----------
  const MODELS = [
    { name: 'NVIDIA NIM', model: 'nemotron-3.5-lightning-30b-a3b', wire: '#8CC63F' },
    { name: 'Groq', model: 'gpt-oss-120b', wire: '#FF8552' },
    { name: 'Google Gemini', model: 'gemini-3-flash-preview', wire: '#6AA5FF' },
    { name: 'OpenRouter', model: 'free', wire: '#A493FF' },
  ];
  const DIFF = '<pre class="diff"><span class="d">- sum + i.price, 0</span><span class="a">+ sum + i.price * (i.qty ?? 1), 0</span></pre>';
  const did = (verb, what, note) => ['did', `<div><b>${verb}</b> ${what}</div><span>${note}</span>`];
  const STEPS = [
    did('Read', 'cart.js', '4 lines'), did('Search', 'total(', '2 matches'), did('Edit', 'cart.js', '+1 −1'), ['', DIFF],
    did('Run', 'npm test', '12 passed'),
    ['say', 'The total added each price once and ignored the quantity. It now multiplies by <b>qty</b>, and the tests pass.'],
  ];
  const D = { live: 0, cut: new Set(), step: 0, timer: 0, touched: false, begun: false };
  const log = $('#log'), list = $('#route');
  const say = (cls, html) => { const d = el(cls, html); d.style.setProperty('--by', MODELS[Math.max(0, D.live)].wire); log.append(d); log.scrollTo({ top: log.scrollHeight, behavior: still.matches ? 'auto' : 'smooth' }); };

  MODELS.forEach((m, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<button type="button"><b>${m.name}</b><i>${m.model}</i><em></em></button>`;
    $('button', li).onclick = () => { D.touched = true; if (D.cut.has(i)) join(i); else cut(i, 'wire cut'); };
    list.append(li);
  });
  function paint() {
    const m = MODELS[D.live];
    document.documentElement.style.setProperty('--wire', m ? m.wire : '#8f8f8f');
    $('#who').textContent = m ? `${m.model} on ${m.name}` : 'No model left';
    [...list.children].forEach((li, i) => {
      const off = D.cut.has(i);
      li.className = off ? 'cut' : i === D.live ? 'live' : '';
      $('em', li).textContent = off ? 'Reconnect' : 'Cut';
      $('button', li).setAttribute('aria-label', `${off ? 'Reconnect' : 'Cut'} ${MODELS[i].name}${i === D.live ? ', answering now' : ''}`);
    });
    drawRoute();
  }
  function cut(i, why) {
    D.cut.add(i);
    if (i === D.live) {
      D.live = MODELS.findIndex((_, k) => !D.cut.has(k));
      if (D.live >= 0) say('swap', `<b>${MODELS[i].model}</b>: ${why}. <b>${MODELS[D.live].model}</b> carries on.`);
      else { clearTimeout(D.timer); say('swap', 'Every wire is cut. Reconnect one and it goes on from here.'); }
    }
    paint();
  }
  function join(i) {
    D.cut.delete(i);
    if (D.live < 0) { D.live = i; say('swap', `<b>${MODELS[i].model}</b> is back and carries on.`); next(900); }
    paint();
  }
  function next(ms) { clearTimeout(D.timer); D.timer = setTimeout(tick, still.matches ? 0 : ms); }
  function tick() {
    if (D.live < 0) return;
    if (D.step === 2 && !D.touched && !D.cut.size) { cut(0, 'rate limit'); return next(1500); }
    const s = STEPS[D.step++];
    if (!s) { $('#again').hidden = false; return; }
    say(...s); next(s[0] === 'did' && D.step === 3 ? 250 : 1700);
  }
  function run() {
    clearTimeout(D.timer); log.replaceChildren(); $('#again').hidden = true;
    D.step = 0; D.cut.clear(); D.live = 0; D.touched = false;
    say('me', 'The cart total ignores quantity. Fix it.'); paint(); next(1300);
  }
  $('#again').onclick = run;

  // ---------- the map in the hero: graph.js is the same file the app uses ----------
  const TEAM = [
    { name: 'Claude Code', wire: '#EFE6D5', path: ['src/mcp.js', 'src/team.js', 'src/safe.js', 'src/tools.js', 'src/trash.js'] },
    { name: 'gpt-oss', wire: '#FF8552', path: ['src/search-worker.js', 'src/search.js', 'src/brain.js', 'ui/graph.js', 'package.json'] },
    { name: 'nemotron-3.5', wire: '#8CC63F', path: ['src/llm.js', 'src/health.js', 'src/providers.js', 'src/tui/app.js', 'src/server.js'] },
  ];
  const chat = (title, wire, files, claude) => ({ id: title, title, wire, source: claude ? 'claude' : 'conduit', updated: Date.now(), files: files.map((path, i) => ({ path, kind: i ? 'read' : 'edit' })) });
  const CHATS = [
    chat('Skip models that never answer', '#8CC63F', ['src/health.js', 'src/llm.js', 'src/agent.js', 'test/health.test.js']), chat('Draw the map', '#EFE6D5', ['ui/graph.js', 'ui/brain.js', 'ui/app.css'], true),
    chat('Let Claude use the board', '#EFE6D5', ['src/mcp.js', 'src/team.js', 'docs/claude-code.md'], true), chat('Stop risky commands', '#FF8552', ['src/safe.js', 'src/tools.js', 'test/security.test.js']),
    chat('Terminal home screen', '#6AA5FF', ['src/tui/app.js', 'src/tui/brand.js']), chat('Search in its own thread', '#A493FF', ['src/search-worker.js', 'src/search.js']),
  ];
  // What the agents say is true of these files.
  const FACT = {
    'src/mcp.js': 'This is how Claude Code reads the board and posts on it.', 'src/team.js': 'Every project has one board, and every agent reads it first.', 'src/safe.js': 'Files that may hold keys and passwords are kept from the models.',
    'src/tools.js': 'Each edit is shown as a diff before it is written.', 'src/trash.js': 'Deleted files go to a trash folder, so you can take it back.', 'src/search-worker.js': 'Search runs in its own thread, so a slow one can be stopped.',
    'src/search.js': 'The map comes from here. It reads which files import each other.', 'src/brain.js': 'Old chats are read on your computer and sent nowhere.', 'ui/graph.js': 'You are looking at this file right now. It draws the map.',
    'package.json': 'There are no runtime dependencies.', 'src/llm.js': 'If one model hits its limit, the next gets the whole task.', 'src/health.js': 'A model that does not answer moves to the back of the line.',
    'src/providers.js': 'All the free providers and their addresses are listed here.', 'src/server.js': 'The app only listens on your own computer.', 'src/tui/app.js': 'The terminal version. It does the same work without a window.',
  };
  const hero = $('.hero'), pitch = $('.pitch'), cursors = $('#b-cursors');
  const wide = () => innerWidth > 1080;
  const map = createGraph({
    box: hero, canvas: $('#hero-map'), page: true, onFile: send, onChat() {}, onMenu() {},
    pad: () => { const o = hero.getBoundingClientRect(), h = $('h1').getBoundingClientRect(), a = $('.found').getBoundingClientRect(); return wide() ? { l: h.right - o.left + 70, r: 90, t: 50, b: 70 } : { l: innerWidth > 760 ? 90 : 52, r: 34, t: $('.acts').getBoundingClientRect().bottom - o.top + 44, b: o.bottom - a.top }; },
    onMove(now) { cursors.classList.toggle('now', !!now); TEAM.forEach(glide); clearTimeout(settle); settle = setTimeout(() => cursors.classList.remove('now'), 120); },
  });
  let settle = 0, running = false;
  TEAM.forEach((a, i) => { a.i = i; a.n = 0; a.at = ''; a.el = el('b-cur', '<svg viewBox="0 0 16 18"><path d="M1.5 1.5 14 9.2 8.3 10.6 5.4 16z"/></svg><span></span>'); a.el.lastChild.textContent = a.name; a.el.style.setProperty('--w', a.wire); cursors.append(a.el); });
  function glide(a) { const s = a.at && map.spot(a.at); a.el.hidden = !s; if (s) a.el.style.transform = `translate(${Math.min(s.x + 7, hero.clientWidth - a.el.offsetWidth - 8)}px, ${s.y + 5}px)`; }
  function visit(a, file) { const from = a.at; a.at = file; glide(a); map.fire(file, from, a.wire, false); }
  function note(a, file) {
    let text = FACT[file];
    if (!text) { const t = map.trace(file), n = t.used.length, m = t.uses.length; text = n ? `${n} other file${n === 1 ? ' uses' : 's use'} this one.` : m ? `It uses ${m} other file${m === 1 ? '' : 's'}.` : 'Nothing else is connected to this file.'; }
    const d = el('b-note', '<b></b><p><code></code> <span></span></p>'), list = $('#b-notes'); $('b', d).textContent = a.name; $('code', d).textContent = file; $('span', d).textContent = text;
    d.style.setProperty('--w', a.wire); list.prepend(d); while (list.children.length > 2) list.lastChild.remove();
  }
  /** The visitor's click: the agent that has been free the longest goes there and says what it finds. */
  function send(file) {
    const a = TEAM.reduce((x, y) => ((y.sent || 0) < (x.sent || 0) ? y : x)); a.sent = performance.now(); clearTimeout(a.timer); visit(a, file);
    a.timer = setTimeout(() => { note(a, file); a.timer = setTimeout(() => step(a), 3600); }, still.matches ? 0 : 1000);
  }
  function step(a) {
    if (!running) return;
    const file = a.path[a.n++ % a.path.length]; visit(a, file);
    a.timer = setTimeout(() => { if (!running) return; note(a, file); a.timer = setTimeout(() => step(a), 6200); }, 1000);
  }
  map.size(); map.set({ ...window.CONDUIT_MAP, chats: CHATS });
  TEAM.forEach((a) => { a.at = a.path[0]; glide(a); }); note(TEAM[1], 'ui/graph.js');
  if (!still.matches) new IntersectionObserver(([e]) => { if (e.isIntersecting === running) return; running = e.isIntersecting; TEAM.forEach((a) => { clearTimeout(a.timer); if (running) a.timer = setTimeout(() => step(a), 1400 + a.i * 2400); }); }, { threshold: .1 }).observe(hero);
  new ResizeObserver(() => map.size()).observe(hero); document.fonts?.ready.then(() => map.size());

  // ---------- the pipe ----------
  const svg = $('#pipes'), main = $('main'), start = $('#start'), segs = $$('.seg');
  svg.innerHTML = '<g id="p-page"></g><g id="p-route"></g>';
  let page = [], drawn = 0, raf = 0, seen = 0;
  const R = 26;
  const box = (e) => { const a = e.getBoundingClientRect(), m = main.getBoundingClientRect(); return { l: a.left - m.left, r: a.right - m.left, t: a.top - m.top, b: a.bottom - m.top }; };
  const gutter = () => {
    const w = box($('.relay')), wide = innerWidth > 760, pad = wide ? 40 : 18;
    return { l: w.l + pad, r: wide ? w.r - pad : w.l + pad, text: w.l + (wide ? 96 : 46) };
  };

  function drawRoute() {
    const rows = [...list.children].map((li) => { const b = box(li); return (b.t + b.b) / 2; });
    if (!rows[0]) return;
    const g = gutter(), end = g.text + (innerWidth > 760 ? 50 : 24), r = 20;
    const leg = (i, from) => `M${g.l} ${from}V${rows[i] - r}q0 ${r} ${r} ${r}H${end}`;
    const all = rows.map((_, i) => leg(i, i ? rows[i - 1] - r : 0));
    const mid = (g.text + end) / 2 - 8;
    let s = all.map((d) => `<path class="out" d="${d}"/>`).join('');
    const live = D.live >= 0 ? leg(D.live, 0) : '';
    if (live) s += `<path class="lit" stroke="${MODELS[D.live].wire}" d="${live}"/>`;
    s += all.map((d) => `<path class="in" d="${d}"/>`).join('');
    if (live) s += `<path class="flow" stroke="${MODELS[D.live].wire}" d="${live}"/>`;
    s += rows.map((y, i) => (D.cut.has(i) ? `<path class="cutmark" d="M${mid - 8} ${y + 9}l16 -18"/>` : '') + `<circle cx="${end + 8}" cy="${y}" r="8" stroke="${MODELS[i].wire}" ${i === D.live ? `style="fill:${MODELS[i].wire}"` : ''}/>`).join('');
    $('#p-route').innerHTML = s;
  }

  function layout() {
    const g = gutter(), rows = [...list.children], last = box(rows.at(-1));
    let x = g.l, y = (last.t + last.b) / 2 - 20;
    const parts = segs.map((sec, i) => {
      const b = box(sec), to = sec.dataset.side === 'r' ? g.r : g.l, stop = i < segs.length - 1 ? b.b - R : box(start).t + 2;
      const dir = Math.sign(to - x); let d = `M${x} ${y}V${b.t - R}`;
      if (dir) d += `q0 ${R} ${dir * R} ${R}H${to - dir * R}q${dir * R} 0 ${dir * R} ${R}`;
      d += `V${stop}`;
      const part = { d, from: y, turn: b.t - R, to: stop, cross: dir ? Math.abs(to - x) : 0, wire: sec.dataset.wire };
      x = to; y = stop; return part;
    });
    const p = $('#p-page');
    p.innerHTML = parts.map((s) => `<path class="out" d="${s.d}"/>`).join('') + parts.map((s) => `<path class="lit" stroke="${s.wire}" d="${s.d}"/>`).join('') + parts.map((s) => `<path class="in" d="${s.d}"/>`).join('');
    const lit = $$('.lit', p);
    page = parts.map((s, i) => { const len = lit[i].getTotalLength(); lit[i].style.strokeDasharray = `${len} ${len}`; return { ...s, el: lit[i], len }; });
    start.style.setProperty('--in', x - box(start).l + 'px');
    drawRoute(); fill();
  }

  /** How far down the page the colour has run. Crossing the page sideways is spread over a little scrolling. */
  function fill() {
    const TURN = 200;
    for (const s of page) {
      const before = s.turn - s.from, after = s.len - before - s.cross;
      let got;
      if (drawn <= s.turn) got = Math.max(0, drawn - s.from);
      else if (!s.cross) got = drawn - s.from;
      else if (drawn < s.turn + TURN) got = before + s.cross * ((drawn - s.turn) / TURN);
      else got = before + s.cross + after * Math.min(1, (drawn - s.turn - TURN) / Math.max(1, s.to - s.turn - TURN));
      s.el.style.strokeDashoffset = Math.max(0, s.len - got);
      s.el.style.visibility = got > 0 ? 'visible' : 'hidden';
    }
    if (page.length && drawn >= page.at(-1).to - 2) start.classList.add('lit');
  }
  function move(now) {
    raf = 0;
    const dt = Math.max(16, now - seen); seen = now; // by the clock, so a slow screen does not fall behind
    const end = page.length ? page.at(-1).to : 0;
    const bottom = innerHeight + scrollY >= document.documentElement.scrollHeight - 40;
    const want = still.matches || bottom ? end : Math.min(end, scrollY + innerHeight * .72 - 68);
    drawn = Math.max(drawn, Math.abs(want - drawn) < 1 || still.matches ? want : drawn + (want - drawn) * (1 - Math.exp(-dt / 110)));
    fill();
    if (want - drawn > .5) ask();
  }
  const ask = () => { if (!raf) raf = requestAnimationFrame(move); };
  addEventListener('scroll', ask, { passive: true });
  new ResizeObserver(() => { layout(); ask(); }).observe(main);
  document.fonts?.ready.then(() => { layout(); ask(); });

  // Start the demo when it can be seen, and rest while it cannot.
  new IntersectionObserver(([e]) => {
    svg.classList.toggle('rest', !e.isIntersecting);
    if (e.isIntersecting && !D.begun) { D.begun = true; run(); }
  }, { threshold: .05 }).observe($('#stage'));
  paint();

  // ---------- modes ----------
  const card = $('#card'), button = (label, cls = 'line') => `<button type="button" class="btn small ${cls}">${label}</button>`;
  const VIEWS = {
    ask: () => { card.innerHTML = `<h3>Edit <code>cart.js</code>?</h3>${DIFF}<div class="btns">${button('Allow', '')}${button("Don't allow")}</div>`; const [yes, no] = $$('button', card); yes.onclick = () => done('Edited <code>cart.js</code>', 'The change is in your file. You can take it back with <code>/undo</code>.'); no.onclick = () => done('Left <code>cart.js</code> alone', 'Nothing was written. Conduit hears your no and looks for another way.'); },
    auto: () => { card.innerHTML = `<h3>Edited <code>cart.js</code></h3>${DIFF}<p>It went ahead without asking. This next step is different:</p><h3>Run <code>git push --force</code>?</h3><div class="btns">${button('Allow', '')}${button("Don't allow")}</div>`; const [yes, no] = $$('button', card); yes.onclick = () => done('Allowed once', 'The next risky command asks again.'); no.onclick = () => done('Not run', 'Conduit carries on with the rest of the task.'); },
    plan: () => { card.innerHTML = '<h3>Plan</h3><ol><li>Multiply each price by its quantity in <code>cart.js</code>.</li><li>Count 1 when an item has no quantity.</li><li>Add a test with two of the same item.</li></ol><p>Nothing has changed yet. Switch to Ask or Auto to go ahead.</p>'; },
  };
  let mode = 'ask';
  function done(title, text) { card.innerHTML = `<h3>${title}</h3><p>${text}</p><div class="btns">${button('Show it again')}</div>`; const b = $('button', card); b.onclick = () => { VIEWS[mode](); $('button', card)?.focus(); }; b.focus({ preventScroll: true }); }
  $$('.modes button').forEach((b) => { b.onclick = () => { mode = b.dataset.mode; $$('.modes button').forEach((x) => x.setAttribute('aria-pressed', x === b)); VIEWS[mode](); }; });
  VIEWS.ask();

  // ---------- pictures ----------
  const tabs = $$('.shot-tabs button');
  const pick = (t) => { tabs.forEach((x) => { x.setAttribute('aria-selected', x === t); x.tabIndex = x === t ? 0 : -1; }); const i = $('#shot-img'); i.src = t.dataset.src; i.alt = t.dataset.alt; $('#shot').setAttribute('aria-labelledby', t.id); };
  tabs.forEach((t, i) => {
    t.onclick = () => pick(t);
    t.onpointerenter = () => { new Image().src = t.dataset.src; };
    t.onkeydown = (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return; e.preventDefault(); const n = tabs[(i + d + tabs.length) % tabs.length]; pick(n); n.focus(); };
  });

  // ---------- copy ----------
  $$('[data-copy]').forEach((b) => { b.onclick = async () => {
    try { await navigator.clipboard.writeText($('code', b.parentElement).textContent); b.textContent = 'Copied'; } catch { b.textContent = 'Press Ctrl+C'; getSelection().selectAllChildren($('code', b.parentElement)); }
    setTimeout(() => { b.textContent = 'Copy'; }, 1800);
  }; });
})();
