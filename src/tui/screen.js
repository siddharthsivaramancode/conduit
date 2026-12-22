// Full-screen terminal layout, like OpenCode: takes over the window (alternate screen), paints a flat background,
// keeps its own scrollable transcript, a live area at the bottom (prompt, permission, status) and a sidebar on the right.
import { cut, pad, bgSeq, colorOn } from './text.js';

const SIDE_W = 40;

export class Screen {
  constructor(out = process.stdout) {
    this.out = out;
    this.blocks = [];      // transcript blocks: { render(w) -> lines }
    this.live = [];        // bottom lines
    this.cursor = null;    // { row, col } inside live
    this.dialog = null;    // { lines, width } shown over the transcript area
    this.side = null;      // () => lines
    this.sideOn = true;
    this.home = null;      // (w, h) -> lines, shown when the transcript is empty
    this.scroll = 0;       // lines scrolled up from the bottom
    this.timer = null;
    this.on = false;
  }
  get cols() { return Math.max(24, this.out.columns || 100); }
  get rows() { return Math.max(10, this.out.rows || 30); }
  get hasSide() { return !!this.side && this.sideOn && this.cols >= 110 && this.blocks.length > 0; }
  /** Width of the main column's content. */
  get w() { return Math.max(8, (this.hasSide ? this.cols - SIDE_W : this.cols) - 4); }

  start() {
    this.on = true;
    this.out.write('\x1b[?1049h\x1b[?25l\x1b[?1000h\x1b[?1006h\x1b[?2004h\x1b[H\x1b[2J');
  }
  stop() {
    if (!this.on) return;
    this.on = false;
    clearTimeout(this.timer);
    this.out.write('\x1b[?2004l\x1b[?1006l\x1b[?1000l\x1b[0m\x1b[?25h\x1b[?1049l');
  }

  add(block) { this.blocks.push(block); if (this.blocks.length > 4000) this.blocks.shift(); return block; }
  clear() { this.blocks = []; this.scroll = 0; }
  set(lines, cursor = null) { this.live = lines; this.cursor = cursor; }
  scrollBy(n) { this.scroll = Math.max(0, this.scroll + n); this.draw(); }

  lines(w) {
    const out = [];
    for (const blk of this.blocks) out.push(...blk.render(w));
    return out;
  }

  /** Redraw soon (at most ~80 times a second). */
  draw() {
    if (!this.on || this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.flush(); }, 12);
  }

  flush() {
    if (!this.on) return;
    const R = this.rows, C = this.cols;
    const sideW = this.hasSide ? SIDE_W : 0;
    const mainW = C - sideW;
    const w = this.w;
    const live = this.live.slice(-(R - 2));
    const liveTop = R - live.length;
    const areaH = Math.max(1, liveTop - 1);
    let area;
    if (this.dialog) {
      const d = this.dialog;
      const dw = Math.max(8, Math.min(d.width, mainW - 6));
      const left = Math.max(0, Math.floor((mainW - dw) / 2) - 2);
      const lines = d.lines.length > areaH ? [...d.lines.slice(0, Math.max(0, areaH - 1)), '  …'] : d.lines;
      const top = lines.length >= areaH ? 0 : Math.max(0, Math.floor((areaH - lines.length) / 3));
      area = Array.from({ length: areaH }, (_, i) => (i >= top && i < top + lines.length ? ' '.repeat(left) + cut(lines[i - top], dw, '') : ''));
    } else if (!this.blocks.length && this.home) {
      area = this.home(w, areaH).slice(0, areaH);
      while (area.length < areaH) area.push('');
    } else {
      const all = this.lines(w);
      const maxScroll = Math.max(0, all.length - areaH);
      if (this.scroll > maxScroll) this.scroll = maxScroll;
      const end = all.length - this.scroll;
      area = all.slice(Math.max(0, end - areaH), end);
      while (area.length < areaH) area.unshift('');
      if (this.scroll > 0) area[areaH - 1] = ' '.repeat(Math.max(0, w - 24)) + (colorOn() ? '\x1b[38;2;128;128;128m' : '') + `↓ ${this.scroll} more lines (End)` + (colorOn() ? '\x1b[39m' : '');
    }
    const side = sideW ? (this.side() || []) : [];
    const base = bgSeq('base'), panel = bgSeq('panel');
    const paint = (s, seq, n) => {
      const body = cut(s, n, '');
      if (!colorOn()) return pad(body, n);
      return seq + pad(body.replace(/\x1b\[(49|0)m/g, (m) => m + seq), n) + '\x1b[0m';
    };
    const rowsMain = ['', ...area, ...live];
    const out = [];
    for (let i = 0; i < R; i++) {
      let row = paint('  ' + (rowsMain[i] || ''), base, mainW);
      if (sideW) row += paint(side[i] ? '  ' + side[i] : '', panel, sideW);
      out.push(row);
    }
    let s = '\x1b[?25l\x1b[H' + out.join('\r\n');
    if (this.cursor && !this.dialog) {
      const idx = this.cursor.row - (this.live.length - live.length);
      if (idx >= 0) s += `\x1b[${liveTop + 1 + idx};${3 + this.cursor.col}H\x1b[?25h`;
    }
    this.out.write(s);
  }
}
