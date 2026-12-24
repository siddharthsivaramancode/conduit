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

  // ---------- the harness in the hero: a wire from each chat to the files it touched ----------
  const CHATS = [
    { title: 'Skip models that never answer', by: 'nemotron-3.5', wire: '#8CC63F', files: ['+src/health.js', '+src/llm.js', 'src/providers.js'] },
    { title: 'Let Claude chat in the app', by: 'Claude Code', wire: '#EFE6D5', files: ['+src/engines/claude.js', '+src/agent.js', 'src/llm.js', 'ui/app.js'] },
    { title: 'Stop risky commands', by: 'gpt-oss', wire: '#FF8552', files: ['+src/safe.js', '+test/security.test.js', 'src/agent.js'] },
    { title: 'Search old chats', by: 'gemini-3-flash', wire: '#6AA5FF', files: ['+src/brain.js', 'ui/app.js'] },
    { title: 'Draw the wires', by: 'Claude Code', wire: '#EFE6D5', files: ['+ui/loom.js', '+ui/app.js', 'src/brain.js'] },
  ];
  const FILES = ['src/health.js', 'src/providers.js', 'src/llm.js', 'src/agent.js', 'src/engines/claude.js', 'src/safe.js', 'test/security.test.js', 'src/brain.js', 'ui/loom.js', 'ui/app.js'];
  const hz = $('#harness'), hw = $('#h-wires'), hc = $('#h-chats'), hf = $('#h-files');
  const H = { on: 0, file: '', held: false, timer: 0, seen: false };
  CHATS.forEach((c, i) => {
    c.links = c.files.map((f) => ({ path: f.replace('+', ''), edit: f[0] === '+' }));
    const li = document.createElement('li'); li.innerHTML = '<button type="button"><b></b><i></i></button>'; const b = li.firstChild;
    $('b', b).textContent = c.title; $('i', b).textContent = c.by; b.style.setProperty('--w', c.wire);
    b.onclick = b.onmouseenter = b.onfocus = () => { H.held = true; H.file = ''; light(i); }; hc.append(li);
  });
  FILES.forEach((f) => {
    const li = document.createElement('li'), at = f.lastIndexOf('/') + 1; li.innerHTML = '<button type="button"><s></s><span><i></i><b></b></span><em></em></button>'; const b = li.firstChild;
    b.dataset.path = f; $('i', b).textContent = f.slice(0, at); $('b', b).textContent = f.slice(at);
    b.onclick = b.onmouseenter = b.onfocus = () => { H.held = true; H.file = f; light(-1); }; hf.append(li);
  });
  hz.onmouseleave = () => { H.held = false; if (H.file) { const f = H.file; H.file = ''; light(CHATS.findIndex((c) => c.links.some((l) => l.path === f))); } turn(); };
  hz.addEventListener('focusout', (e) => { if (!hz.contains(e.relatedTarget)) { H.held = false; turn(); } });
  function light(i) { if (i === H.on && !H.file) return; H.on = i; wires(true); }
  /** The wires take turns until someone points at one. */
  function turn() { clearTimeout(H.timer); if (H.seen && !still.matches) H.timer = setTimeout(() => { if (!H.held) { light((H.on + 1) % CHATS.length); turn(); } }, 4200); }
  function wires(run) {
    const o = hz.getBoundingClientRect(), side = getComputedStyle(hz).display !== 'grid' || innerWidth <= 960, at = (e) => { const r = e.getBoundingClientRect(); return { l: r.left - o.left, r: r.right - o.left, y: r.top - o.top + r.height / 2 }; };
    const files = new Map([...hf.children].map((li) => [li.firstChild.dataset.path, li.firstChild])), r = side ? 9 : 14;
    const a = at($('s', hf)).l, z = at(hc.firstElementChild).r, gap = side ? 9 : Math.min(62, (a - z - 60) / CHATS.length);
    const parts = CHATS.map((c, i) => {
      const from = at(hc.children[i]), lane = side ? o.width - 5 - i * gap : a - 34 - i * gap, x0 = side ? at($('b', hc.children[i])).r + 12 : from.r;
      return c.links.map((l) => {
        const el = files.get(l.path), y = at(el).y, d = y - from.y, s = Math.sign(d), q = Math.min(r, Math.abs(d) / 2);
        const end = side ? at($('span', el)).r + 26 : a, turnX = side ? lane - q : lane + q;
        return { ...l, el, chat: i, wire: c.wire, d: Math.abs(d) < 2 ? `M${x0} ${from.y}H${end}` : `M${x0} ${from.y}H${lane - q}Q${lane} ${from.y} ${lane} ${from.y + s * q}V${y - s * q}Q${lane} ${y} ${turnX} ${y}H${end}` };
      });
    });
    const all = parts.flat(), on = all.filter((w) => (H.file ? w.path === H.file : w.chat === H.on)), rest = all.filter((w) => !on.includes(w)), p = (w, cls, extra = '') => `<path class="${cls}" d="${w.d}" ${extra}/>`;
    hw.setAttribute('width', o.width); hw.setAttribute('height', o.height);
    hw.innerHTML = rest.map((w) => p(w, 'out')).join('') + rest.map((w) => p(w, 'in')).join('') + on.map((w) => p(w, 'gap')).join('') + on.map((w) => p(w, `lit${run && !still.matches ? ' run' : ''}`, `pathLength="1" stroke="${w.wire}"`)).join('');
    [...hc.children].forEach((li, i) => li.firstChild.classList.toggle('on', on.some((w) => w.chat === i)));
    for (const [path, b] of files) { const w = on.find((x) => x.path === path); b.classList.toggle('on', !!w); b.classList.toggle('edit', !!w?.edit); b.style.setProperty('--w', w ? w.wire : ''); $('em', b).textContent = w ? (w.edit ? 'edited' : 'read') : ''; }
  }
  new ResizeObserver(() => wires(false)).observe(hz); document.fonts?.ready.then(() => wires(false));
  new IntersectionObserver(([e]) => { H.seen = e.isIntersecting; turn(); }, { threshold: .1 }).observe(hz);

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
