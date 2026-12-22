// Conduit's landing page: the pipe, the demo in the hero, and a few small controls. No libraries and no tracking.
(() => {
  const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const el = (cls, html) => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; return d; };

  // ---------- the demo ----------
  const MODELS = [
    { name: 'NVIDIA NIM', model: 'qwen4-35b-a3b', wire: '#8CC63F' },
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

  // ---------- the board in the hero ----------
  const TEAM = [
    { name: 'Claude Code', wire: '#EFE6D5', path: ['src/checkout.js', 'src/products.js', 'src/session.js', 'test/checkout.test.js'] },
    { name: 'gpt-oss-120b', wire: '#FF8552', path: ['cart.js', 'test/cart.test.js', 'src/lib/money.js', 'pages/order.html'] },
    { name: 'qwen4-35b', wire: '#8CC63F', path: ['src/search.js', 'src/lib/api.js', 'pages/home.html', 'src/products.js'] },
  ];
  const CHIPS = [['src', ['checkout.js', 'products.js', 'search.js', 'session.js']], ['pages', ['home.html', 'order.html']], ['', ['cart.js']], ['src/lib', ['api.js', 'money.js']], ['test', ['cart.test.js', 'checkout.test.js']]];
  const CHATS = [
    ['Fix the cart total', '#8CC63F', ['cart.js', 'src/checkout.js', 'test/cart.test.js']], ['Search that forgives typos', '#EFE6D5', ['src/search.js', 'src/products.js', 'src/lib/api.js']],
    ['Add a discount code', '#FF8552', ['src/checkout.js', 'test/checkout.test.js', 'src/lib/money.js']], ['Sign-in keeps expiring', '#EFE6D5', ['src/session.js', 'src/lib/api.js']],
    ['New order page', '#6AA5FF', ['pages/order.html', 'pages/home.html']], ['Sort products by price', '#A493FF', ['src/products.js', 'src/lib/money.js']],
  ];
  const FOUND = {
    'src/checkout.js': 'Checkout trusts the price sent by the page. It should look it up.', 'src/products.js': 'Two products share one id, so the wrong one can open.', 'src/search.js': 'Search loads every product on each key press.',
    'src/session.js': 'Sign-in ends after 10 minutes because the timer never resets.', 'pages/home.html': 'The main picture has no description for screen readers.', 'pages/order.html': 'The order button can be pressed twice.',
    'cart.js': 'The total ignores quantity. I have a one-line fix.', 'src/lib/api.js': 'Failed requests are never tried again.', 'src/lib/money.js': 'Rounding happens too early and loses a cent.',
    'test/cart.test.js': 'No test covers two of the same item.', 'test/checkout.test.js': 'These tests never use a discount code.',
  };
  const map = $('#b-map'), rows = new Map(), padOf = [];
  const place = (e) => { const p = e.getBoundingClientRect(), o = map.getBoundingClientRect(); return { l: p.left - o.left, r: p.right - o.left, t: p.top - o.top, m: (p.top + p.bottom) / 2 - o.top }; };
  CHATS.forEach(([title, wire, files], i) => { const li = document.createElement('li'); li.textContent = title; li.style.setProperty('--w', wire); li.onpointerenter = () => light(i); li.onpointerleave = () => light(-1); padOf.push(li); $('#b-chats').append(li); });
  for (const [dir, files] of CHIPS) {
    const c = el('b-chip', `<h3>${dir || 'Top folder'}</h3>`);
    for (const f of files) { const p = (dir ? dir + '/' : '') + f, b = document.createElement('button'); b.type = 'button'; b.textContent = f; b.setAttribute('aria-label', `Send an agent to ${p}`); b.onclick = () => send(p); rows.set(p, b); c.append(b); }
    $('#b-chips').append(c);
  }
  function light(i) {
    map.classList.toggle('focus', i >= 0); [...$('#b-wires').children].forEach((g) => g.classList.toggle('on', +g.dataset.i === i));
    padOf.forEach((p, k) => p.classList.toggle('on', k === i)); for (const [f, b] of rows) b.classList.toggle('hit', i >= 0 && CHATS[i][2].includes(f));
  }
  function wireUp() {
    const shown = padOf[0].offsetParent; $('#b-wires').innerHTML = !shown ? '' : CHATS.map(([, wire, files], i) => {
      const p = place(padOf[i]); let d = '';
      for (const f of files) { const t = place(rows.get(f)), x = t.l + 1, g = x - 15 - i * 4, r = Math.min(8, Math.abs(t.m - p.m) / 2), s = Math.sign(t.m - p.m); d += r < 1 ? `M${p.r} ${p.m}H${x}` : `M${p.r} ${p.m}H${g - r}Q${g} ${p.m} ${g} ${p.m + s * r}V${t.m - s * r}Q${g} ${t.m} ${g + r} ${t.m}H${x}`; }
      return `<g data-i="${i}" style="--w:${wire}"><path class="p" d="${d}"/><path class="b" d="${d}"/></g>`;
    }).join('');
    for (const a of TEAM) glide(a);
  }
  TEAM.forEach((a, i) => { a.at = a.path[0]; a.i = i; a.n = 0; a.el = el('b-cur', '<svg viewBox="0 0 16 18"><path d="M1.5 1.5 14 9.2 8.3 10.6 5.4 16z"/></svg><span></span>'); a.el.style.setProperty('--w', a.wire); $('#b-cursors').append(a.el); });
  function glide(a) { const t = place(rows.get(a.at)); a.el.style.transform = `translate(${Math.max(4, Math.min(t.r - 96, map.clientWidth - a.el.offsetWidth - 4))}px, ${t.m + 3}px)`; }
  function visit(a, file, verb = 'reading') {
    a.at = file; a.el.lastChild.innerHTML = `${a.name}<i> ${verb}</i>`; glide(a);
    const b = rows.get(file); b.style.setProperty('--w', a.wire); b.classList.remove('hot'); void b.offsetWidth; b.classList.add('hot');
  }
  function note(who, wire, text) { const n = el('b-note', `<b>${who}</b><p>${text}</p>`), box = $('#b-notes'); n.style.setProperty('--w', wire); box.prepend(n); while (box.children.length > 5) box.lastChild.remove(); }
  /** The visitor's click: the agent that has been free the longest goes there and says what it finds. */
  function send(file) {
    const a = TEAM.reduce((x, y) => ((y.sent || 0) < (x.sent || 0) ? y : x)); a.sent = performance.now(); clearTimeout(a.timer); visit(a, file);
    a.timer = setTimeout(() => { note(a.name, a.wire, `<code>${file}</code> ${FOUND[file]}`); a.timer = setTimeout(() => step(a), 2600); }, still.matches ? 0 : 1300);
  }
  function step(a) {
    if (!running) return;
    const file = a.path[a.n++ % a.path.length]; visit(a, file, a.n % 4 === 1 && a.i === 1 ? 'editing' : 'reading');
    if (a.n % 2 === 0) setTimeout(() => { if (running) note(a.name, a.wire, `<code>${file}</code> ${FOUND[file]}`); }, 1100);
    a.timer = setTimeout(() => step(a), 3100 + a.i * 450);
  }
  let running = false;
  note('You', '#eeeeee', 'We launch Friday. Checkout matters most.');
  if (still.matches) { TEAM.forEach((a) => visit(a, a.at)); note(TEAM[0].name, TEAM[0].wire, `<code>src/checkout.js</code> ${FOUND['src/checkout.js']}`); }
  else { TEAM.forEach((a) => visit(a, a.at)); new IntersectionObserver(([e]) => { if (e.isIntersecting === running) return; running = e.isIntersecting; TEAM.forEach((a) => { clearTimeout(a.timer); if (running) a.timer = setTimeout(() => step(a), 500 + a.i * 900); }); }, { threshold: .1 }).observe(map); }
  new ResizeObserver(wireUp).observe(map); document.fonts?.ready.then(wireUp);

  // ---------- the pipe ----------
  const svg = $('#pipes'), main = $('main'), start = $('#start'), segs = $$('.seg');
  svg.innerHTML = '<g id="p-page"></g><g id="p-route"></g>';
  let page = [], drawn = 0, raf = 0, seen = 0;
  const R = 26;
  const box = (e) => { const a = e.getBoundingClientRect(), m = main.getBoundingClientRect(); return { l: a.left - m.left, r: a.right - m.left, t: a.top - m.top, b: a.bottom - m.top }; };
  const gutter = () => {
    const w = box($('.hero')), wide = innerWidth > 760, pad = wide ? 40 : 18;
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
