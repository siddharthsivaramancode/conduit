// The loom: the project as rows of sockets, with a wire from every chat in the side list to each file it touched.
// Wires run in lanes and turn at right angles, like conduit on a wall, so they can be followed. One is lit at a time.
(() => {
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const NS = 'http://www.w3.org/2000/svg', R = 7, PER = 8, QUIET = 30;
  const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : ''), nameOf = (p) => p.slice(p.lastIndexOf('/') + 1);
  const edge = (r, y) => Math.max(r.top + 1, Math.min(r.bottom - 1, y));

  /**
   * box: the element to fill. layer: a positioned element around both the list and the box, which holds the wires.
   * source(id): the row of a chat in the list, or null when it is not on screen.
   */
  function createLoom({ box, layer, source, ago, onFile, onChat, onMenu, onMove }) {
    const list = make('div', 'loom'), svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'wires'); svg.setAttribute('aria-hidden', 'true');
    box.prepend(list); layer.append(svg);
    let files = new Set(), chats = [], links = [], open = new Set(), rows = new Map(), touched = new Map(), folders = new Map();
    let hoverChat = null, hoverFile = null, picked = null, base = null, current = '', say = '', raf = 0; const live = new Set(), fresh = new Map(), hot = new Map();

    // ---------- what is on it ----------
    function set(data) {
      files = new Set(data.files); say = data.say || ''; links = data.links; chats = data.chats; touched = new Map();
      for (const c of chats) for (const f of c.files) { files.add(f.path); if (!touched.has(f.path)) touched.set(f.path, []); touched.get(f.path).push({ chat: c, edit: f.kind === 'edit' }); }
      for (const t of touched.values()) t.sort((a, b) => b.chat.updated - a.chat.updated);
      folders = new Map(); for (const p of files) { const d = dirOf(p); if (!folders.has(d)) folders.set(d, []); folders.get(d).push(p); }
      render();
    }
    const when = (p) => Math.max(hot.get(p) || 0, touched.get(p)?.[0].chat.updated || 0);
    function render() {
      const top = list.scrollTop, focus = document.activeElement?.closest?.('.loom') && document.activeElement.dataset.key; list.replaceChildren(); rows = new Map();
      const busy = [], quiet = [];
      for (const [d, paths] of folders) { const last = Math.max(...paths.map(when)); (last || open.has(d) ? busy : quiet).push({ d, paths, last }); }
      busy.sort((a, b) => b.last - a.last || (a.d < b.d ? -1 : 1)); quiet.sort((a, b) => b.paths.length - a.paths.length || (a.d < b.d ? -1 : 1));
      if (!busy.some((x) => x.last)) list.append(make('p', 'loom-say', say || (files.size ? 'No chat has touched a file yet. Ask for something, and its wire runs to the files it works on.' : 'This folder is empty. Ask for something, and files show here as they appear.')));
      for (const { d, paths } of busy) {
        const sorted = paths.slice().sort((a, b) => when(b) - when(a) || (a < b ? -1 : 1)), n = sorted.filter(when).length, all = open.has(d), show = sorted.slice(0, all ? 300 : Math.min(n, PER));
        const sec = make('section', 'loom-dir'), head = make('div', 'loom-head'); head.append(make('h3', '', d || 'Top folder'));
        if (paths.length > Math.min(n, PER)) head.append(toggle(d, all ? 'Show fewer' : `${paths.length - show.length} more`));
        sec.append(head); let last; for (const p of show) { const t = touched.get(p)?.[0].chat; sec.append(row(p, t && t === last)); last = t; } list.append(sec);
      }
      if (quiet.length) {
        const sec = make('section', 'loom-quiet'), all = open.has('\0quiet'), wrap = make('div', 'loom-wrap'); sec.append(make('h3', '', busy.some((x) => x.last) ? 'Untouched' : 'Folders'));
        for (const { d, paths } of quiet.slice(0, all ? 400 : QUIET)) { const b = toggle(d, d || 'Top folder'); b.append(make('i', '', paths.length)); wrap.append(b); }
        if (!all && quiet.length > QUIET) wrap.append(toggle('\0quiet', `${quiet.length - QUIET} more folders`));
        sec.append(wrap); list.append(sec);
      }
      list.scrollTop = top; if (focus) [...list.querySelectorAll('[data-key]')].find((e) => e.dataset.key === focus)?.focus({ preventScroll: true });
      wake();
    }
    function toggle(d, text) { const b = make('button', 'loom-more', text); b.type = 'button'; b.dataset.key = 'd:' + d; b.onclick = () => { if (open.has(d)) open.delete(d); else open.add(d); render(); }; return b; }
    /** same: the row above came from the same chat, so its name is not said twice. */
    function row(p, same) {
      const t = touched.get(p) || [], b = make('button', 'loom-row'); b.type = 'button'; b.dataset.key = 'f:' + p; b.title = p;
      b.append(make('i', 'sock'), make('span', 'nm', nameOf(p)), make('span', 'by', same ? '' : t[0]?.chat.title || ''), make('span', 'at', t[0] && !same ? ago(t[0].chat.updated) : ''));
      b.dataset.at = b.lastChild.textContent; b.onclick = () => onFile(p); b.oncontextmenu = (e) => onMenu(e, p, t.map((x) => x.chat));
      b.onmouseenter = b.onfocus = () => { hoverFile = p; wake(); }; b.onmouseleave = b.onblur = () => { if (hoverFile === p) { hoverFile = null; wake(); } };
      rows.set(p, b); return b;
    }

    // ---------- the wires ----------
    /** Which wires are lit, and to which files. */
    function lit() {
      if (hoverFile) return { chats: new Map((touched.get(hoverFile) || []).map((t) => [t.chat.id, new Set([hoverFile])])), near: new Set(links.flatMap(([a, b]) => (a === hoverFile ? [b] : b === hoverFile ? [a] : []))), strong: true };
      const byId = new Map(chats.map((c) => [c.id, c])), one = [hoverChat, picked].find((id) => id && byId.get(id)?.files.length);
      const ids = one ? [one] : live.size ? [...live].filter((id) => byId.get(id)?.files.length) : [[base].find((id) => byId.get(id)?.files.length) || chats.find((c) => c.files.length)?.id].filter(Boolean);
      return { chats: new Map(ids.map((id) => [id, null])), near: new Set(), strong: !!one };
    }
    const leg = (x0, y0, lane, x1, y1) => { const d = y1 - y0, r = Math.min(R, Math.abs(d) / 2, Math.max(0, lane - x0)), s = Math.sign(d); return r < 1 ? `M${x0} ${y0}L${x1} ${y1}` : `M${x0} ${y0}H${lane - r}Q${lane} ${y0} ${lane} ${y0 + s * r}V${y1 - s * r}Q${lane} ${y1} ${lane + r} ${y1}H${x1}`; };
    function paint() {
      raf = 0; const m = box.getBoundingClientRect(), o = layer.getBoundingClientRect(), v = list.getBoundingClientRect();
      if (!m.width || !box.offsetParent) { svg.replaceChildren(); return; }
      const on = lit(), nodes = [], drawn = chats.filter((c) => c.files.length), shown = drawn.filter((c, i) => i < 14 || on.chats.has(c.id));
      const first = rows.values().next().value, x1 = first ? first.firstChild.getBoundingClientRect().left - o.left : 0, x0 = m.left - o.left, room = Math.max(10, x1 - x0 - 26), gap = Math.min(15, room / Math.max(1, shown.length));
      const lights = new Map();
      shown.forEach((c, i) => {
        const only = on.chats.get(c.id), bright = on.chats.has(c.id), lane = Math.round((x1 - 14 - i * gap) * 2) / 2, src = source(c.id), s = src?.getBoundingClientRect(), sy = s && s.top + s.height / 2;
        const from = s && sy > v.top && sy < v.bottom ? { x: s.right - o.left - 2, y: sy - o.top } : null, ends = [];
        for (const f of c.files) {
          const el = rows.get(f.path); if (!el || (only && !only.has(f.path))) continue;
          const r = el.getBoundingClientRect(), y = r.top + r.height / 2, seen = y > v.top && y < v.bottom;
          ends.push({ y: edge(v, y) - o.top, seen, path: f.path }); if (bright && !(lights.get(f.path)?.at > c.updated)) lights.set(f.path, { wire: c.wire, edit: f.kind === 'edit', at: c.updated });
        }
        if (!ends.length) return;
        const start = from || { x: lane, y: ends[0].y }; let d = '';
        for (const e of ends) { const to = e.seen ? x1 : lane; d += from ? (e.seen ? leg(start.x, start.y, lane, to, e.y) : `M${start.x} ${start.y}H${lane - R}Q${lane} ${start.y} ${lane} ${start.y + Math.sign(e.y - start.y) * R}V${e.y}`) : `M${lane} ${start.y}V${e.y}H${to}`; }
        nodes.push({ d, bright, wire: c.wire, id: c.id, from, ends, lane });
      });
      svg.setAttribute('width', o.width); svg.setAttribute('height', o.height);
      const out = []; const add = (cls, d, wire) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('class', cls); p.setAttribute('d', d); if (wire) p.style.stroke = wire; out.push(p); return p; };
      for (const n of nodes) if (!n.bright) add('w', n.d);
      for (const n of nodes) if (n.bright) add('gap', n.d);
      for (const n of nodes) if (n.bright) {
        add('w on', n.d, n.wire);
        for (const e of n.ends) if (e.seen && fresh.has(e.path) && !still.matches) { const t = performance.now() - fresh.get(e.path); if (t > 500) { fresh.delete(e.path); continue; } const p = add('w spark', n.from ? leg(n.from.x, n.from.y, n.lane, x1, e.y) : `M${n.lane} ${e.y}H${x1}`); p.setAttribute('pathLength', 1); p.style.animationDelay = `-${t}ms`; }
      }
      svg.replaceChildren(...out);
      const dim = on.strong && (on.chats.size || on.near.size); list.classList.toggle('dim', !!dim);
      for (const [p, el] of rows) { const l = lights.get(p); el.classList.toggle('lit', !!l || p === hoverFile || on.near.has(p)); el.classList.toggle('edit', !!l?.edit); el.lastChild.textContent = l ? `${l.edit ? 'edited' : 'read'} ${ago(l.at)}` : el.dataset.at; el.classList.toggle('open', p === current); if (l) el.style.setProperty('--w', l.wire); else el.style.removeProperty('--w'); }
      onMove?.();
    }
    function wake() { raf ||= requestAnimationFrame(paint); }
    list.addEventListener('scroll', wake, { passive: true }); document.fonts?.ready.then(wake);
    list.onclick = (e) => { if (e.target === list) onChat(null); };

    return {
      set, wake, el: list, has: (p) => files.has(p),
      spot(p) { const el = rows.get(p); if (!el) return null; const r = el.getBoundingClientRect(), n = el.children[1].getBoundingClientRect(), b = box.getBoundingClientRect(), v = list.getBoundingClientRect(); return { x: n.right - b.left, y: edge(v, r.top + r.height / 2) - b.top }; },
      pick(id) { picked = id; wake(); if (id) { const f = chats.find((c) => c.id === id)?.files.find((x) => rows.has(x.path)); if (f) rows.get(f.path).scrollIntoView({ block: 'nearest' }); } },
      light(id) { if (hoverChat !== id) { hoverChat = id; wake(); } }, base(id) { base = id; wake(); }, open(p) { current = p; wake(); },
      live(ids) { live.clear(); for (const id of ids) live.add(id); wake(); },
      /** An agent reached a file: bring its row in and run the wire to it. */
      fire(p) { const was = when(p); hot.set(p, Date.now()); fresh.set(p, performance.now()); if (!rows.has(p) || !was) render(); if (!list.matches(':hover')) rows.get(p)?.scrollIntoView({ block: 'nearest' }); wake(); },
      trace: (p) => ({ chats: (touched.get(p) || []).map((t) => t.chat), uses: links.filter((l) => l[0] === p).map((l) => l[1]), used: links.filter((l) => l[1] === p).map((l) => l[0]) }),
      count: () => ({ files: files.size, chats: chats.filter((c) => c.files.length).length }),
    };
  }
  window.createLoom = createLoom;
})();
