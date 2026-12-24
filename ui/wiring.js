// The desktop side of Conduit's look: the model route drawn as wires (see src/tui/brand.js).
(() => {
  const esc = window.esc;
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
      const on = i === live, cut = rows[i].down && !rows[i].ok;
      const mid = (X + E) / 2 + 4;
      return `<path class="wire${on ? ' on' : ''}" d="${leg(i)}"/>`
        + (cut ? `<path class="gap" d="M${mid - 5} ${y(i)}h10"/><path class="cut" d="M${mid - 3} ${y(i) - 4}l6 8"/>` : '')
        + `<circle class="plug" cx="${E + 5}" cy="${y(i)}" r="${on ? 5 : 4}" stroke="${rows[i].wire}" fill="${on ? rows[i].wire : 'none'}"/>`;
    }).join('');
    const w = E + 12, h = rows.length * H;
    return `<div class="wiring${small ? ' small' : ''}"><svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">${wires}<circle cx="${X}" cy="${y(0)}" r="${small ? 3 : 4}" fill="${rows[live].wire}"/></svg><ol>${rows.map((x, i) => `<li class="${i === live ? 'on' : ''}${x.down && !x.ok ? ' down' : ''}" title="${esc(`${x.model} on ${x.name}`)}"><span class="wm">${esc(x.model)}</span><span class="${x.down ? `wd${x.ok ? ' so' : ''}` : 'wn'}">${esc(x.down || x.name)}</span></li>`).join('')}</ol></div>`;
  };
})();
