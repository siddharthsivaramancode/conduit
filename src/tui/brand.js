// Conduit's look: a conduit is the pipe electricians run wires through. Every provider is a wire with its own colour,
// the home screen draws your route as a wiring diagram, and the accent colour is the wire that is carrying the answer.
import { byId } from '../providers.js';
import { T, c, fg, width, pad, cut } from './text.js';

const WIRES = {
  nvidia: '#8CC63F', openrouter: '#A493FF', gemini: '#6AA5FF', kilo: '#F2D44E', groq: '#FF8552', cloudflare: '#F5A742',
  zai: '#4FD1C5', pollinations: '#FF94C2', opencode: '#FAB283', claude: '#EFE6D5', chatgpt: '#3FC79A', copilot: '#E38BE0', antigravity: '#7BC7FF', kimi: '#FFC78A', ollama: '#D0D0D0', lmstudio: '#9FB4FF',
};
const SPARE = ['#7FD88F', '#56B6C2', '#E5C07B', '#C792EA'];
export function wireOf(provider) {
  if (WIRES[provider]) return WIRES[provider];
  let n = 0; for (const ch of String(provider)) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  return SPARE[n % SPARE.length];
}

/** Make a provider's wire the accent colour of the whole screen. */
export function setLive(r) { T.accent = T.primary = r ? wireOf(r.provider) : '#EEEEEE'; }

// Letters bent out of pipe, four rows high.
const PIPE = {
  c: ['     ', '╔════', '║    ', '╚════'], o: ['     ', '╔═══╗', '║   ║', '╚═══╝'], n: ['     ', '╔═══╗', '║   ║', '╨   ╨'],
  d: ['    ╥', '╔═══╣', '║   ║', '╚═══╝'], u: ['     ', '╥   ╥', '║   ║', '╚═══╝'], i: ['▪', '╥', '║', '╨'], t: ['╥   ', '╠══ ', '║   ', '╚══ '],
};
export function wordmark(text) {
  const rows = ['', '', '', ''];
  for (const ch of text.toLowerCase()) { const g = PIPE[ch]; if (!g) return null; g.forEach((s, i) => { rows[i] += (rows[i] ? '  ' : '') + s; }); }
  return rows.map((r) => c.text(r));
}

const short = (m) => String(m || '').replace(/^.*\//, '').replace(/:free$/, '');
const same = (a, b) => !!a && !!b && a.provider === b.provider && a.model === b.model;

/**
 * The route as wiring: one trunk, a branch per model in the order they are tried.
 * `live` carries the current, `down` maps "provider/model" to why a branch was skipped.
 */
export function wiring(route, { live, down = new Map(), w = 80, max = 5, names = true, lead = 'you ' } = {}) {
  if (!route.length) return [];
  const shown = route.slice(0, max);
  const on = Math.max(0, shown.findIndex((r) => same(r, live)));
  const hot = fg(wireOf(shown[on].provider)), cold = c.faint;
  const indent = ' '.repeat(lead.length);
  const nameW = names ? Math.min(22, Math.max(...shown.map((r) => width(byId(r.provider)?.name || r.provider)))) + 2 : 0;
  const out = shown.map((r, i) => {
    const last = i === shown.length - 1, why = down.get(`${r.provider}/${r.model}`);
    const wire = fg(wireOf(r.provider));
    // The live wire is drawn heavy from the start of the trunk to its own branch.
    const joint = shown.length === 1 ? hot('━━')
      : i === 0 ? (on === 0 ? hot('━┯') : hot('━┱'))
        : i < on ? hot('┠') : i === on ? hot(last ? '┗' : '┡') : cold(last && i > on ? '└' : '├');
    const branch = i === 0 ? (on === 0 ? hot('━━') : why ? wire('╌') + c.err('╳') : cold('──')) : i === on ? hot('━━') : why ? wire('╌') + c.err('╳') : cold('──');
    const start = i === 0 ? c.dim(lead) + hot('●') : indent + ' ';
    const trunk = shown.length === 1 || i === 0 ? joint : ' ' + joint;
    const end = i === on ? wire('●') : why ? c.faint('○') : wire('○');
    const room = Math.max(6, w - lead.length - 7 - nameW - (why ? width(why) + 3 : 0));
    const model = (i === on ? c.text : c.dim)(cut(short(r.model), room));
    return `${start}${trunk}${branch}${end} ${names ? (i === on ? c.text : c.dim)(pad(cut(byId(r.provider)?.name || r.provider, nameW - 2), nameW)) : ''}${model}${why ? '  ' + c.err(why) : ''}`;
  });
  if (route.length > max) out.push(`${indent}  ${c.faint(`  +${route.length - max} more`)}`);
  return out;
}
