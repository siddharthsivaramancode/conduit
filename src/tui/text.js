// Text helpers for the terminal: colors, visible width, wrapping, a line diff and line-by-line Markdown.

export const colorOn = () => !process.env.NO_COLOR;
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return `${(n >> 16) & 255};${(n >> 8) & 255};${n & 255}`; };
export const fg = (hex) => (s) => (colorOn() ? `\x1b[38;2;${rgb(hex)}m${s}\x1b[39m` : String(s));
export const bg = (hex) => (s) => (colorOn() ? `\x1b[48;2;${rgb(hex)}m${s}\x1b[49m` : String(s));

// A neutral black and grey theme. Colour only ever means something: a provider's wire, added or removed lines, a warning.
// `accent` and `primary` change while running: they follow the wire that is live (see brand.js).
export const T = {
  text: '#EEEEEE', soft: '#C8C8C8', dim: '#8C8C8C', faint: '#606060', border: '#3C3C3C',
  accent: '#EEEEEE', primary: '#EEEEEE', ok: '#7FD88F', err: '#E8707A', warn: '#F5A742', purple: '#EEEEEE', teal: '#56B6C2',
  code: '#A9D5C3', strong: '#FFFFFF', yellow: '#E5C07B', addFg: '#8FDC9C', delFg: '#EE8B93', ctx: '#A8A8A8', lineNo: '#707070', dark: '#0A0A0A',
};
export const BG = { base: '#0A0A0A', panel: '#121212', element: '#181818', raised: '#222222', addBg: '#14261A', delBg: '#2C1619', lnAdd: '#102015', lnDel: '#241215', sel: '#EEEEEE' };
export const c = Object.fromEntries(Object.keys(T).map((k) => [k, (s) => fg(T[k])(s)]));
export const b = Object.fromEntries(Object.entries(BG).map(([k, v]) => [k, bg(v)]));
export const bgSeq = (name) => (colorOn() ? `\x1b[48;2;${rgb(BG[name])}m` : '');
c.addBg = b.addBg; c.delBg = b.delBg;
c.bold = (s) => (colorOn() ? `\x1b[1m${s}\x1b[22m` : s);
c.italic = (s) => (colorOn() ? `\x1b[3m${s}\x1b[23m` : s);
c.strike = (s) => (colorOn() ? `\x1b[9m${s}\x1b[29m` : s);
c.inverse = (s) => (colorOn() ? `\x1b[7m${s}\x1b[27m` : s);

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
export const strip = (s) => String(s).replace(ANSI, '');

/** Display width of one character: wide East Asian and emoji take two cells. */
function cw(cp) {
  if (cp < 32 || (cp >= 0x7f && cp < 0xa0)) return 0;
  if ((cp >= 0x300 && cp <= 0x36f) || (cp >= 0x200b && cp <= 0x200f) || (cp >= 0xfe00 && cp <= 0xfe0f)) return 0;
  if ((cp >= 0x2600 && cp <= 0x27bf && [0x2614,0x2615,0x2648,0x2649,0x264a,0x264b,0x264c,0x264d,0x264e,0x264f,0x2650,0x2651,0x2652,0x2653,0x267f,0x2693,0x26a1,0x26aa,0x26ab,0x26bd,0x26be,0x26c4,0x26c5,0x26ce,0x26d4,0x26ea,0x26f2,0x26f3,0x26f5,0x26fa,0x26fd,0x2705,0x270a,0x270b,0x2728,0x274c,0x274e,0x2753,0x2754,0x2755,0x2757,0x2795,0x2796,0x2797,0x27b0,0x27bf].includes(cp)) || cp === 0x2b50 || cp === 0x2b55 || cp === 0x2b1b || cp === 0x2b1c) return 2;
  if ((cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe4f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6) || (cp >= 0x1f300 && cp <= 0x1faff) || (cp >= 0x20000 && cp <= 0x3fffd)) return 2;
  return 1;
}
export function width(s) { let w = 0; for (const ch of strip(s)) w += cw(ch.codePointAt(0)); return w; }

/** Cut a styled string to at most n visible cells (keeps the color codes). */
export function cut(s, n, ell = '…') {
  if (width(s) <= n) return s;
  let out = '', w = 0, i = 0;
  const str = String(s);
  while (i < str.length) {
    if (str[i] === '\x1b') { const m = str.slice(i).match(/^\x1b\[[0-9;?]*[A-Za-z]/); if (m) { out += m[0]; i += m[0].length; continue; } }
    const cp = str.codePointAt(i); const ch = String.fromCodePoint(cp); const cwid = cw(cp);
    if (w + cwid > n - width(ell)) break;
    out += ch; w += cwid; i += ch.length;
  }
  return out + (colorOn() ? '\x1b[0m' : '') + ell;
}
export const pad = (s, n) => s + ' '.repeat(Math.max(0, n - width(s)));

/** Wrap a styled line to `w` cells. Following lines start with `indent`. Color codes carry across breaks. */
export function wrap(s, w, indent = '') {
  if (width(s) <= w) return [s];
  const lines = [];
  let line = '', lw = 0, active = '';
  const tokens = String(s).split(/(\x1b\[[0-9;?]*[A-Za-z]|\s+)/).filter((t) => t !== '');
  const push = () => { lines.push(line + (colorOn() && active ? '\x1b[0m' : '')); line = indent + active; lw = width(indent); };
  for (const t of tokens) {
    if (t.startsWith('\x1b')) { line += t; active = /\x1b\[0?m/.test(t) ? '' : active + t; continue; }
    const tw = width(t);
    if (/^\s+$/.test(t)) { if (lw + tw <= w && lw > width(indent)) { line += t; lw += tw; } continue; }
    if (lw + tw > w && lw > width(indent)) push();
    if (tw > w - width(indent)) {
      for (const ch of t) { const x = cw(ch.codePointAt(0)); if (lw + x > w) push(); line += ch; lw += x; }
    } else { line += t; lw += tw; }
  }
  if (strip(line).trim()) lines.push(line);
  return lines;
}

/** Line diff (LCS). Returns [{ t: ' '|'+'|'-', s, a, b }] with old (a) and new (b) line numbers. */
export function diffLines(oldText, newText) {
  const A = String(oldText ?? '').replace(/\r\n/g, '\n').split('\n');
  const B = String(newText ?? '').replace(/\r\n/g, '\n').split('\n');
  if (A.length * B.length > 4_000_000) return [...A.map((s, i) => ({ t: '-', s, a: i + 1 })), ...B.map((s, i) => ({ t: '+', s, b: i + 1 }))];
  const n = A.length, m = B.length;
  const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && A[i] === B[j]) { out.push({ t: ' ', s: A[i], a: i + 1, b: j + 1 }); i++; j++; }
    else if (i < n && (j >= m || L[i + 1][j] >= L[i][j + 1])) { out.push({ t: '-', s: A[i], a: i + 1 }); i++; }
    else { out.push({ t: '+', s: B[j], b: j + 1 }); j++; }
  }
  return out;
}

/** Keep only changed lines plus `ctx` lines around them; gaps become null. */
export function hunks(d, ctx = 2) {
  const keep = d.map((x) => x.t !== ' ');
  const show = d.map((_, i) => keep.slice(Math.max(0, i - ctx), i + ctx + 1).some(Boolean));
  const out = [];
  d.forEach((x, i) => { if (show[i]) out.push(x); else if (out.length && out.at(-1) !== null) out.push(null); });
  while (out.at(-1) === null) out.pop();
  return out;
}

/** Inline Markdown on one line: `code`, **bold**, *italic*, [links](url). */
export function inline(s) {
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, x) => `\u0000${codes.push(x) - 1}\u0000`);
  s = s.replace(/\*\*([^*]+)\*\*/g, (_, x) => c.bold(c.strong(x))).replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, (_, a, x) => a + c.italic(x));
  s = s.replace(/\[([^\][]{1,500})\]\((https?:\/\/[^)\s]{1,2000})\)/g, (_, t, u) => `${c.primary(t)} ${c.faint(u)}`);
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => c.code(codes[i]));
}

/** Turns finished Markdown lines into styled terminal lines. Keeps state across lines (code fences). */
export class MdLines {
  constructor() { this.code = false; this.lang = ''; }
  line(raw, w) {
    const l = raw.replace(/\t/g, '  ');
    const fence = l.match(/^\s*```\s*(\S*)/);
    const block = (x) => b.panel(pad(x, w));
    if (fence) {
      this.code = !this.code;
      if (this.code) { this.lang = fence[1]; return [block('  ' + c.faint(fence[1] || 'code'))]; }
      return [block('')];
    }
    if (this.code) return wrap('  ' + l, w - 2, '  ').map((x) => block(c.soft(x)));
    const h = l.match(/^(#{1,6})\s+(.*)/);
    if (h) return wrap(c.bold(c.purple(inline(h[2]))), w);
    const li = l.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)/);
    if (li) {
      const lead = li[1] + (/\d/.test(li[2]) ? c.dim(li[2]) : c.dim('•')) + ' ';
      return wrap(lead + c.text(inline(li[3])), w, ' '.repeat(width(lead)));
    }
    if (/^\s*>\s?/.test(l)) return wrap(c.faint('▎ ') + c.soft(inline(l.replace(/^\s*>\s?/, ''))), w, c.faint('▎ '));
    if (/^\s*([-*_])\1{2,}\s*$/.test(l)) return [c.faint('─'.repeat(Math.min(40, w)))];
    if (/^\s*\|.*\|\s*$/.test(l)) return [/^\s*\|[\s:|-]+\|\s*$/.test(l) ? c.faint(strip(l).replace(/[^|]/g, '─').replace(/\|/g, '┼')) : c.text(inline(l.replace(/\|/g, c.faint('│'))))];
    if (!l.trim()) return [''];
    return wrap(c.text(inline(l)), w);
  }
}
