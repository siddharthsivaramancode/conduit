// The names a file defines and where, so a model can find its way without reading everything.
const JS = [/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\b/, /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s/, /^\s*(?:export\s+)?(?:declare\s+)?(?:interface|enum|namespace)\s+\w/, /^\s*(?:export\s+)?type\s+\w+.{0,80}=/, /^(?:export\s+)?(?:const|let|var)\s+[\w${[]/,
  /^\s+(?:static\s+|async\s+|get\s+|set\s+|public\s+|private\s+|protected\s+|readonly\s+|\*\s*)*(?!if\b|for\b|while\b|switch\b|catch\b|return\b|function\b|with\b)[#\w$]+\s*\([^;]{0,200}\)\s*(?::\s*[^={]{1,80})?\{/, /^module\.exports\b/, /^export\s+(?:\{|\*|default)/];
const KINDS = [
  [/\.(?:[cm]?[jt]sx?|vue|svelte)$/i, JS],
  [/\.pyi?$/i, [/^\s*(?:async\s+)?def\s/, /^\s*class\s/, /^[A-Z][A-Z0-9_]+\s*(?::.{1,60})?=/]],
  [/\.go$/i, [/^func\s/, /^type\s/, /^(?:var|const)\s/]],
  [/\.rs$/i, [/^\s*(?:pub(?:\([^)]{0,40}\))?\s+)?(?:async\s+|unsafe\s+|const\s+)*(?:fn|struct|enum|trait|mod|type|static)\s/, /^\s*impl\b/, /^\s*macro_rules!/]],
  [/\.(?:java|cs|kt)$/i, [/^\s*(?:[\w@]+\s+){0,6}(?:class|interface|enum|record|struct|namespace|object)\s+\w/, /^\s*(?:(?:public|private|protected|internal|static|final|override|virtual|async|abstract|open|suspend)\s+)+[\w<>[\],.? ]{1,80}\([^;]{0,200}/, /^\s*fun\s/]],
  [/\.php$/i, [/^\s*(?:(?:public|private|protected|static|final|abstract)\s+)*function\s/, /^\s*(?:final\s+|abstract\s+)*(?:class|interface|trait|enum)\s/]],
  [/\.rb$/i, [/^\s*(?:def|class|module)\s/]],
  [/\.(?:css|scss|less)$/i, [/^[^\s@{}/*][^{}]{0,200}\{/, /^@(?:media|keyframes|layer|container|mixin)\b/]],
  [/\.(?:md|mdx)$/i, [/^#{1,4}\s/]],
];
const MAX_LINE = 400;

/** Lines that define something: [number, text]. Null when this kind of file is not understood. */
export function outlineText(name, text) {
  const pats = KINDS.find(([re]) => re.test(name))?.[1]; if (!pats) return null;
  const out = [], md = /\.mdx?$/i.test(name); let fence = false, comment = false;
  text.split(/\r?\n/).forEach((l, i) => {
    if (l.length > MAX_LINE) l = l.slice(0, MAX_LINE); // one huge line, as in a packed file, must not hold things up
    if (md && /^\s*(```|~~~)/.test(l)) { fence = !fence; return; }
    if (fence) return;
    if (!md && !/\.(py|rb)$/i.test(name)) { if (comment) { if (l.includes('*/')) comment = false; return; } if (/^\s*\/\*/.test(l)) { if (!l.includes('*/')) comment = true; return; } }
    if (pats.some((re) => re.test(l))) out.push([i + 1, l.replace(/\s*\{\s*$/, '').trimEnd().slice(0, 140)]);
  });
  return out;
}
export const canOutline = (name) => KINDS.some(([re]) => re.test(name));
/** The bare name in a line, for the short list of a whole folder. */
export const nameIn = (line) => line.replace(/^\s*(?:(?:export|default|declare|public|private|protected|internal|static|final|abstract|async|pub|unsafe|open|override|function|class|interface|enum|namespace|type|const|let|var|def|func|fn|struct|trait|impl|mod|module|record|object|fun|partial|sealed)\b\*?\s*)+/, '').match(/^(?:\([^)]*\)\s*)?([\w$#.-]+)/)?.[1] || '';
