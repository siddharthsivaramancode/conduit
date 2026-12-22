// The desktop side of Conduit's look: letters bent out of pipe, and the model route drawn as wires (see src/tui/brand.js).
(() => {
  const esc = window.esc;
  // Each letter is a path on a 24 x 30 box; `w` is how far the next letter starts.
  const LETTERS = {
    c: ['M22 8H8q-6 0-6 6v8q0 6 6 6h14', 30], o: ['M8 8h8q6 0 6 6v8q0 6-6 6H8q-6 0-6-6v-8q0-6 6-6z', 34], n: ['M2 30V8h14q6 0 6 6v16', 34],
    d: ['M22 0v28H8q-6 0-6-6v-8q0-6 6-6h14', 34], u: ['M2 6v16q0 6 6 6h14V6', 34], i: ['M2 6v24M2-4v2', 14], t: ['M2-2v24q0 6 6 6h6M2 8h12', 22],
  };
  window.wordmark = (text = 'conduit') => {
    let x = 4, out = '';
    for (const ch of text) { const g = LETTERS[ch]; if (!g) return ''; out += `<path transform="translate(${x} 8)" d="${g[0]}"/>`; x += g[1]; }
    return `<svg class="wordmark" viewBox="0 0 ${x} 42" role="img" aria-label="${esc(text)}"><g class="pipe">${out}</g><g class="bore">${out}</g></svg>`;
  };

  /**
   * One trunk with a branch per model, in the order they are tried.
   * rows: [{ name, model, wire, live, down }]. `small` is the sidebar size.
   */
  window.wiring = (rows, { small = false } = {}) => {
    if (!rows.length) return '';
    const H = small ? 24 : 34, X = small ? 5 : 7, E = small ? 24 : 58, r = 6;
    const live = Math.max(0, rows.findIndex((x) => x.live));
    const y = (i) => i * H + H / 2;
    const leg = (i) => (i === 0 ? `M${X} ${y(0)}H${E}` : `M${X} ${y(0)}V${y(i) - r}q0 ${r} ${r} ${r}H${E}`);
    const order = rows.map((_, i) => i).filter((i) => i !== live).concat(live);
    const wires = order.map((i) => {
      const on = i === live, cut = rows[i].down;
      const mid = (X + E) / 2 + 4;
      return `<path class="wire${on ? ' on' : ''}" d="${leg(i)}"/>`
        + (cut ? `<path class="gap" d="M${mid - 5} ${y(i)}h10"/><path class="cut" d="M${mid - 3} ${y(i) - 4}l6 8"/>` : '')
        + `<circle class="plug" cx="${E + 5}" cy="${y(i)}" r="${on ? 5 : 4}" stroke="${rows[i].wire}" fill="${on ? rows[i].wire : 'none'}"/>`;
    }).join('');
    const w = E + 12, h = rows.length * H;
    return `<div class="wiring${small ? ' small' : ''}"><svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">${wires}<circle cx="${X}" cy="${y(0)}" r="${small ? 3 : 4}" fill="${rows[live].wire}"/></svg><ol>${rows.map((x, i) => `<li class="${i === live ? 'on' : ''}${x.down ? ' down' : ''}" title="${esc(`${x.model} on ${x.name}`)}"><span class="wn">${esc(x.name)}</span><span class="wm">${esc(x.model)}</span>${x.down ? `<span class="wd">${esc(x.down)}</span>` : ''}</li>`).join('')}</ol></div>`;
  };
})();
