// The mind: the project drawn like an atlas of a brain. Every folder is a region, every file a cell in it, every chat a
// nerve ending wired to the files it touched. Nothing moves unless you move it or an agent does something real.
(() => {
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const MAX_REGIONS = 28, PAD = 17;
  const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
  const hash = (s) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); };

  /** The outline around a set of points (Andrew's monotone chain). */
  function hull(pts) {
    const p = pts.map((n) => [n.x, n.y]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (p.length < 3) return p;
    const half = (list) => { const out = []; for (const q of list) { while (out.length > 1) { const [a, b] = out.slice(-2); if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break; out.pop(); } out.push(q); } out.pop(); return out; };
    return [...half(p), ...half(p.slice().reverse())];
  }

  /** pad: room to keep free around the map. page: it sits in a web page, so scrolling and dragging belong to the page. */
  function createGraph({ box, canvas, onFile, onChat, onMenu, onHover, onMove, pad = () => ({ l: 50, r: 50, t: 56, b: 52 }), page = false }) {
    const g = canvas.getContext('2d');
    const nodes = new Map(); let files = [], chats = [], regions = [], wires = [], links = [];
    let view = { x: 0, y: 0, k: 1 }, W = 0, H = 0, own = false, over = null, picked = null, found = null, open = new Set(), current = '';
    let heat = 0, raf = 0, born = 0; const pulses = [];
    const css = getComputedStyle(document.documentElement), tone = (n) => css.getPropertyValue(n).trim();
    const C = { cell: tone('--cell'), edge: tone('--cell-line'), bg: tone('--bg'), text: tone('--text'), text2: tone('--text2'), muted: tone('--muted'), dim: tone('--dim'), line: tone('--line2') };
    const mono = tone('--mono'), sans = tone('--sans');

    // ---------- what is on the map ----------
    function regionOf(path, depth) { const d = path.split('/').slice(0, -1); return d.slice(0, depth).join('/'); }
    function set(data) {
      const paths = new Set(data.files); for (const c of data.chats) for (const f of c.files) paths.add(f.path);
      let depth = 6; while (depth > 1 && new Set([...paths].map((p) => regionOf(p, depth))).size > MAX_REGIONS) depth--;
      const was = nodes.size, keep = new Set(), by = new Map(); files = []; chats = [];
      const take = (id, make) => { let n = nodes.get(id); if (!n) { n = { id, x: NaN, y: NaN, vx: 0, vy: 0, ...make }; nodes.set(id, n); } else Object.assign(n, make); keep.add(id); return n; };
      for (const p of [...paths].sort()) { const n = take('f:' + p, { type: 'file', path: p, name: p.split('/').pop(), dir: regionOf(p, depth), deg: 0, made: false, at: 0, wires: [] }); files.push(n); if (!by.has(n.dir)) by.set(n.dir, []); by.get(n.dir).push(n); }
      for (const c of data.chats) if (c.files.length) chats.push(take('c:' + c.id, { type: 'chat', chat: c, name: c.title, wire: c.wire, square: c.source === 'claude', wires: [] }));
      for (const id of nodes.keys()) if (!keep.has(id)) nodes.delete(id);
      regions = [...by].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1)).map(([dir, list]) => ({ dir, list, x: 0, y: 0 }));
      wires = []; links = [];
      for (const c of chats) for (const f of c.chat.files) { const n = nodes.get('f:' + f.path); if (!n) continue; const w = { a: c, b: n, edit: f.kind === 'edit' }; wires.push(w); c.wires.push(w); n.wires.push(w); n.deg++; if (w.edit) n.made = true; n.at = Math.max(n.at, c.chat.updated); }
      for (const [a, b] of data.links) { const x = nodes.get('f:' + a), y = nodes.get('f:' + b); if (x && y) { links.push([x, y]); x.deg += .4; y.deg += .4; } }
      place(); shape();
      if (was) { heat = Math.max(heat, .35); } else { heat = 1; for (let i = 0; i < 300; i++) step(); heat = 0; born = still.matches ? 0 : performance.now(); }
      if (!own) fit(); wake();
    }
    /** New cells start next to their region, so the map grows instead of jumping. */
    function place() {
      regions.forEach((r, i) => {
        const has = r.list.filter((n) => !Number.isNaN(n.x)), a = i * 2.4, d = 105 * Math.sqrt(i);
        const cx = has.length ? has.reduce((s, n) => s + n.x, 0) / has.length : Math.cos(a) * d * 1.35, cy = has.length ? has.reduce((s, n) => s + n.y, 0) / has.length : Math.sin(a) * d * .85;
        r.list.forEach((n, k) => { if (Number.isNaN(n.x)) { n.x = cx + Math.cos(k * 2.4) * 13 * Math.sqrt(k + .4); n.y = cy + Math.sin(k * 2.4) * 13 * Math.sqrt(k + .4); } });
      });
      for (const c of chats) if (Number.isNaN(c.x)) { const t = c.wires.map((w) => w.b), h = hash(c.id) % 628 / 100; c.x = t.reduce((s, n) => s + n.x, 0) / (t.length || 1) + Math.cos(h) * 70; c.y = t.reduce((s, n) => s + n.y, 0) / (t.length || 1) + Math.sin(h) * 70; }
    }
    let wide = 1;
    /** The shape of the free space, so the map grows to fill it. */
    function shape() { const p = pad(), w = W - p.l - p.r, h = H - p.t - p.b; wide = w > 0 && h > 0 ? Math.max(.6, Math.min(1.9, w / h)) ** 1.4 : 1; }
    function step() {
      heat *= .985; const all = [...files, ...chats];
      for (const r of regions) { r.x = 0; r.y = 0; for (const n of r.list) { r.x += n.x; r.y += n.y; } r.x /= r.list.length; r.y /= r.list.length; }
      for (const r of regions) for (const n of r.list) { n.vx += (r.x - n.x) * .035 * heat - r.x * .011 * heat / wide; n.vy += (r.y - n.y) * .035 * heat - r.y * .011 * heat * wide; }
      for (const [a, b] of links) if (a.dir !== b.dir) { const dx = (b.x - a.x) * .0016 * heat, dy = (b.y - a.y) * .0016 * heat; a.vx += dx; a.vy += dy; b.vx -= dx; b.vy -= dy; }
      for (const w of wires) { const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y, d = Math.hypot(dx, dy) || 1, f = (d - 74) / d * .045 * heat / Math.sqrt(w.a.wires.length); w.a.vx += dx * f; w.a.vy += dy * f; }
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
        const a = all[i], b = all[j], want = a.type === 'chat' || b.type === 'chat' ? (a.type === b.type ? 54 : 47) : a.dir === b.dir ? 31 : 62;
        const dx = b.x - a.x, dy = b.y - a.y; if (dx > want || dx < -want || dy > want || dy < -want) continue;
        const d = Math.hypot(dx, dy) || .1; if (d >= want) continue;
        const f = (want - d) / d * .3, wa = a.type === 'chat' ? 1 : b.type === 'chat' ? .12 : .5, wb = b.type === 'chat' ? 1 : a.type === 'chat' ? .12 : .5; a.vx -= dx * f * wa; a.vy -= dy * f * wa; b.vx += dx * f * wb; b.vy += dy * f * wb;
      }
      for (const n of all) { n.vx *= .55; n.vy *= .55; n.x += n.vx; n.y += n.vy; }
    }

    // ---------- the camera ----------
    const sx = (x) => x * view.k + view.x, sy = (y) => y * view.k + view.y;
    function fit() {
      const all = [...files, ...chats]; if (!all.length || !W) return;
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const n of all) { a = Math.min(a, n.x); b = Math.min(b, n.y); c = Math.max(c, n.x); d = Math.max(d, n.y); }
      const p = pad(), k = Math.min(2.3, Math.max(.22, Math.min((W - p.l - p.r) / (c - a + 40), (H - p.t - p.b) / (d - b + 40))));
      view = { k, x: (p.l + W - p.r) / 2 - (a + c) / 2 * k, y: (p.t + H - p.b) / 2 - (b + d) / 2 * k }; own = false;
    }
    function zoom(f, x = W / 2, y = H / 2) { const k = Math.min(4, Math.max(.2, view.k * f)); view.x = x - (x - view.x) * k / view.k; view.y = y - (y - view.y) * k / view.k; view.k = k; own = true; wake(); }
    function size() { const r = box.getBoundingClientRect(), q = devicePixelRatio || 1; if (!r.width) return; W = r.width; H = r.height; canvas.width = W * q; canvas.height = H * q; canvas.style.width = W + 'px'; canvas.style.height = H + 'px'; g.setTransform(q, 0, 0, q, 0, 0); if (!own) fit(); paint(); onMove?.(true); }

    // ---------- drawing ----------
    /** Part of a bent nerve from a to b. t runs from 0 to 1. */
    function nerve(a, b, t) {
      const x0 = sx(a.x), y0 = sy(a.y), x1 = sx(b.x), y1 = sy(b.y), s = (hash(a.id + b.id) % 2 ? 1 : -1) * .16, cx = (x0 + x1) / 2 - (y1 - y0) * s, cy = (y0 + y1) / 2 + (x1 - x0) * s;
      const mx = x0 + (cx - x0) * t, my = y0 + (cy - y0) * t, nx = cx + (x1 - cx) * t, ny = cy + (y1 - cy) * t;
      return { x0, y0, mx, my, x: mx + (nx - mx) * t, y: my + (ny - my) * t };
    }
    function strand(w, t) { const p = nerve(w.a, w.b, t); g.beginPath(); g.moveTo(p.x0, p.y0); g.quadraticCurveTo(p.mx, p.my, p.x, p.y); g.stroke(); }
    function focusSet() {
      const root = over || picked; if (root) { const s = new Set([root]); for (const w of root.wires) { s.add(w.a); s.add(w.b); } if (root.type === 'file') for (const [a, b] of links) if (a === root) s.add(b); else if (b === root) s.add(a); return s; }
      if (found) return new Set(chats.filter((c) => found.has(c.chat.id)).flatMap((c) => [c, ...c.wires.map((w) => w.b)]));
      return null;
    }
    function paint() {
      if (!W) return; g.clearRect(0, 0, W, H);
      const now = performance.now(), grow = born ? Math.min(1, (now - born) / 900) : 1, ease = 1 - (1 - grow) ** 3; if (grow === 1) born = 0;
      const lit = focusSet(), faint = (n) => (lit && !lit.has(n) ? .28 : 1), k = view.k, taken = [];
      // Regions: one thick rounded outline in the edge colour, then a slightly thinner one in the fill colour.
      g.lineJoin = g.lineCap = 'round';
      for (const r of regions) {
        const h = hull(r.list); r.top = Math.min(...h.map((p) => p[1]));
        for (const [w, col] of [[PAD * 2 * k + 2, C.edge], [PAD * 2 * k, C.cell]]) { g.beginPath(); h.forEach((p, i) => (i ? g.lineTo(sx(p[0]), sy(p[1])) : g.moveTo(sx(p[0]), sy(p[1])))); if (h.length === 1) g.lineTo(sx(h[0][0]) + .01, sy(h[0][1])); g.closePath(); g.lineWidth = w; g.strokeStyle = g.fillStyle = col; g.stroke(); g.fill(); }
      }
      g.lineWidth = 1; g.strokeStyle = C.line;
      for (const [a, b] of links) { const on = lit && lit.has(a) && lit.has(b) && (over || picked)?.type === 'file'; g.globalAlpha = on ? 1 : lit ? .12 : .55; g.strokeStyle = on ? C.text2 : C.line; g.beginPath(); g.moveTo(sx(a.x), sy(a.y)); g.lineTo(sx(b.x), sy(b.y)); g.stroke(); }
      for (const w of wires) { const on = lit && lit.has(w.a) && lit.has(w.b); g.globalAlpha = on ? 1 : lit ? .1 : w.edit ? .8 : .5; g.strokeStyle = w.a.wire; g.lineWidth = on ? 2.2 : w.edit ? 2 : 1.1; strand(w, ease); }
      const week = Date.now() - 7 * 864e5;
      for (const n of files) {
        const x = sx(n.x), y = sy(n.y), r = Math.max(1.6, (2.3 + Math.min(3, Math.sqrt(n.deg) * 1.1)) * Math.min(1.25, Math.max(.75, k))); n.sr = r; g.globalAlpha = faint(n);
        g.fillStyle = n.hot || (n.at > week) ? C.text : n.at ? C.text2 : C.dim; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
        if (n.path === current) { g.strokeStyle = C.text; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, r + 4, 0, 7); g.stroke(); }
        if (n.changed) { g.strokeStyle = n.changed; g.lineWidth = 2; g.beginPath(); g.arc(x, y, r + 2.5, 0, 7); g.stroke(); }
      }
      for (const n of chats) {
        const x = sx(n.x), y = sy(n.y), r = (n === over || n === picked ? 7.5 : 6) * Math.min(1.2, Math.max(.8, k)); n.sr = r; g.globalAlpha = faint(n) * (born ? ease : 1); g.lineWidth = 2.6; g.strokeStyle = n.wire; g.fillStyle = n.square ? n.wire : C.bg;
        g.beginPath(); if (n.square) g.roundRect(x - r, y - r, r * 2, r * 2, 2); else g.arc(x, y, r, 0, 7); g.fill(); g.stroke();
      }
      g.globalAlpha = 1;
      // Labels give way to each other. What you point at comes first, then chats, folders and the busiest files.
      const label = (text, spots, { font, color, must }) => {
        g.font = font; const w = g.measureText(text).width;
        for (const [x, y, align] of spots) {
          const l = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x, q = [l - 3, y - 10, l + w + 3, y + 5];
          if (q[0] < 2 || q[2] > W - 2) continue;
          if (!must && taken.some((t) => q[0] < t[2] && q[2] > t[0] && q[1] < t[3] && q[3] > t[1])) continue;
          taken.push(q); g.textAlign = 'left'; g.lineWidth = 3.5; g.strokeStyle = C.bg; g.strokeText(text, l, y); g.fillStyle = color; g.fillText(text, l, y); return;
        }
      };
      const around = (n, y = 4) => { const x = sx(n.x), v = sy(n.y), d = n.sr + 6; return [[x + d, v + y], [x - d, v + y, 'right'], [x, v - n.sr - 7, 'center'], [x, v + n.sr + 14, 'center']]; };
      for (const n of [...files, ...chats]) taken.push([sx(n.x) - n.sr, sy(n.y) - n.sr, sx(n.x) + n.sr, sy(n.y) + n.sr]);
      const main = over || picked, m = `11.5px ${mono}`, s = `600 12.5px ${sans}`;
      if (main) label(cut(main.type === 'file' ? main.name : main.name, 48), around(main), { font: main.type === 'file' ? `600 12px ${mono}` : s, color: '#fff', must: true });
      for (const r of regions) if (k > .3 || r.list.length > 3) { const top = r.list.reduce((a, b) => (b.y < a.y ? b : a)); label(r.dir || 'top folder', [[sx(r.x), sy(r.top) - PAD * k - 7, 'center'], [sx(top.x), sy(r.top) - PAD * k - 7, 'center']], { font: `11px ${mono}`, color: C.muted }); }
      const show = lit ? [...lit] : [];
      for (const n of show) if (n !== main) label(cut(n.name, 34), around(n), { font: n.type === 'file' ? m : s, color: C.text });
      const rest = [...(k > .5 ? chats : chats.slice(0, 8)), ...files.slice().sort((a, b) => (b.hot || 0) - (a.hot || 0) || b.deg - a.deg).slice(0, k > 1.05 ? 400 : k > .6 ? 60 : 18)];
      if (grow > .6) for (const n of rest) if (!lit?.has(n)) { g.globalAlpha = lit ? .3 : 1; label(cut(n.name, 26), around(n), { font: n.type === 'file' ? m : s, color: n.type === 'file' ? (n.at ? C.text2 : C.muted) : C.text }); }
      g.globalAlpha = 1;
      for (let i = pulses.length - 1; i >= 0; i--) {
        const p = pulses[i], t = (now - p.t) / 750; if (t >= 1.7) { pulses.splice(i, 1); continue; }
        if (t < 1 && p.from) { const at = nerve(p.from, p.to, 1 - (1 - t) ** 2); g.strokeStyle = p.wire; g.lineWidth = 2; g.globalAlpha = .7; g.beginPath(); g.moveTo(at.x0, at.y0); g.quadraticCurveTo(at.mx, at.my, at.x, at.y); g.stroke(); g.globalAlpha = 1; g.fillStyle = p.wire; g.beginPath(); g.arc(at.x, at.y, 4.5, 0, 7); g.fill(); }
        else { const u = Math.max(0, t - (p.from ? 1 : 0)) / .7; g.globalAlpha = Math.max(0, 1 - u); g.strokeStyle = p.wire; g.lineWidth = 2; g.beginPath(); g.arc(sx(p.to.x), sy(p.to.y), 6 + u * 24, 0, 7); g.stroke(); g.globalAlpha = 1; }
      }
    }
    function frame() { raf = 0; if (heat > .02) { step(); if (!own) fit(); onMove?.(true); } else heat = 0; paint(); if (heat || pulses.length || born) wake(); }
    function wake() { raf ||= requestAnimationFrame(frame); }

    // ---------- pointing ----------
    function hit(x, y) { let best = null, d = 15; for (const n of [...chats, ...files]) { const q = Math.hypot(sx(n.x) - x, sy(n.y) - y) - (n.type === 'chat' ? 3 : 0); if (q < d) { d = q; best = n; } } return best; }
    const at = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    function point(n) { if (n === over) return; over = n; canvas.style.cursor = n ? 'pointer' : ''; onHover?.(n); wake(); }
    let drag = null;
    canvas.onpointerdown = (e) => { if (e.button) return; if (!page) canvas.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, far: false }; };
    canvas.onpointermove = (e) => {
      if (!drag) return point(hit(...at(e)));
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (!drag.far && Math.hypot(dx, dy) < 5) return;
      drag.far = true; if (page) return; own = true; canvas.style.cursor = 'grabbing'; view.x = drag.vx + dx; view.y = drag.vy + dy; onMove?.(true); wake();
    };
    canvas.onpointerup = (e) => { const d = drag; drag = null; canvas.style.cursor = ''; if (!d || d.far) return; const n = hit(...at(e)); if (!n) onChat(null); else if (n.type === 'file') onFile(n.path); else onChat(n.chat.id); };
    canvas.onpointercancel = () => { drag = null; }; canvas.onpointerleave = () => { if (!drag) point(null); };
    if (!page) canvas.ondblclick = (e) => { if (!hit(...at(e))) zoom(1.6, ...at(e)); };
    if (!page) canvas.oncontextmenu = (e) => { const n = hit(...at(e)); if (n) onMenu(e, n); else e.preventDefault(); };
    if (!page) canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (e.ctrlKey || !e.shiftKey && Math.abs(e.deltaX) < 2) zoom(Math.exp(-Math.max(-160, Math.min(160, e.deltaY)) * .0016), ...at(e)); else { view.x -= e.deltaX || e.deltaY; view.y -= e.deltaX ? e.deltaY : 0; own = true; wake(); } onMove?.(true); }, { passive: false });
    if (!page) canvas.onkeydown = (e) => { const d = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key]; if (d) { view.x += d[0]; view.y += d[1]; own = true; } else if (e.key === '+' || e.key === '=') zoom(1.25); else if (e.key === '-') zoom(.8); else if (e.key === '0') fit(); else return; e.preventDefault(); onMove?.(true); wake(); };
    document.fonts?.ready.then(() => wake());
    // Used by automated checks, and harmless: it only reports where things are drawn.
    canvas.spot = (id) => { const n = nodes.get(id); return n ? { x: sx(n.x), y: sy(n.y) } : null; };

    return {
      set, size, wake, zoom: (f) => { zoom(f); onMove?.(true); }, fit() { fit(); onMove?.(true); wake(); },
      spot(path) { const n = nodes.get('f:' + path); return n ? { x: sx(n.x), y: sy(n.y) } : null; },
      has: (path) => nodes.has('f:' + path),
      pick(id) { picked = id ? nodes.get('c:' + id) || null : null; wake(); },
      light(id) { point(id ? nodes.get('c:' + id) || null : null); },
      find(ids) { found = ids; wake(); },
      open(path) { if (current !== path) { current = path; wake(); } },
      /** An agent reached a file: send a signal along to it. */
      fire(path, from, wire, edit) {
        const to = nodes.get('f:' + path); if (!to) return;
        if (edit) to.changed = wire; to.hot = Date.now(); to.at = Date.now();
        const f = from && from !== path ? nodes.get('f:' + from) : null; if (!still.matches) pulses.push({ from: f, to, wire, t: performance.now() }); wake();
      },
      trace(path) {
        const n = nodes.get('f:' + path); if (!n) return { chats: [], uses: [], used: [] };
        return { chats: n.wires.map((w) => w.a.chat).sort((a, b) => b.updated - a.updated), uses: links.filter((l) => l[0] === n).map((l) => l[1].path), used: links.filter((l) => l[1] === n).map((l) => l[0].path) };
      },
      count: () => ({ files: files.length, chats: chats.length, regions: regions.length }),
    };
  }
  window.createGraph = createGraph;
})();
