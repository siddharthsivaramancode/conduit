// Security helpers shared by the agent, the terminal app and the desktop server.
// Everything a model, a web page, a file or a repository says is treated as untrusted text.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { HOME } from './config.js';

const WIN = process.platform === 'win32';

// ---- text that reaches a screen --------------------------------------------------------------

const ESCAPES = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[PX^_][^\x1b]*\x1b\\|[@-Z\\-_a-z0-9=>])/g;
const CONTROLS = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g;
/** Characters that are invisible or reorder text: bidi controls, zero-width characters and Unicode tags. */
const HIDDEN = /[\u00ad\u061c\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff\u{e0000}-\u{e007f}]/gu;

/** Remove terminal escape sequences and control characters. Tabs and newlines stay. */
export const plain = (s) => String(s ?? '').replace(ESCAPES, '').replace(/\r\n/g, '\n').replace(CONTROLS, '').replace(HIDDEN, '');

/** Like plain(), but shows what was hidden instead of dropping it. For permission prompts, where hiding would mislead. */
export const reveal = (s) => String(s ?? '').replace(/\r\n/g, '\n')
  .replace(CONTROLS, (ch) => `\\x${ch.charCodeAt(0).toString(16).padStart(2, '0')}`)
  .replace(HIDDEN, (ch) => `\\u{${ch.codePointAt(0).toString(16)}}`);

/** Apply fn to every string inside a plain JSON value. */
export function mapStrings(v, fn) {
  if (typeof v === 'string') return fn(v);
  if (Array.isArray(v)) return v.map((x) => mapStrings(x, fn));
  if (v && typeof v === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(v))) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, mapStrings(x, fn)]));
  return v;
}

// ---- files -----------------------------------------------------------------------------------

/** The real location of a path. Missing parts are allowed; links and junctions are followed. */
export function realPath(p) {
  let cur = path.resolve(p), tail = '';
  for (;;) {
    try { return path.join(fs.realpathSync.native(cur), tail); } catch {
      // A link whose target is missing still points somewhere else: follow it by hand.
      try { if (fs.lstatSync(cur).isSymbolicLink()) return path.join(path.resolve(path.dirname(cur), fs.readlinkSync(cur)), tail); } catch {}
      const up = path.dirname(cur);
      if (up === cur) return path.resolve(p);
      tail = path.join(path.basename(cur), tail);
      cur = up;
    }
  }
}

const isNetwork = (p) => WIN && /^[\\/]{2}/.test(p);

/** Is `full` really inside `root`, after following links? Network paths are never touched, because that alone can send a password hash. */
export function isInside(root, full) {
  if (isNetwork(full) && !isNetwork(root)) return false;
  const rel = path.relative(realPath(root), realPath(full));
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

/** Turn a path from a model or a page into a full path, refusing forms that hide what they point at. */
export function safePath(root, p) {
  if (typeof p !== 'string' || !p) throw new Error('A path is needed.');
  if (/[\x00-\x1f]/.test(p)) throw new Error('That path has control characters in it.');
  const full = path.resolve(root, p.replace(/^~(?=$|[\\/])/, () => os.homedir()));
  if (WIN) {
    if (isNetwork(full) && !isNetwork(root)) throw new Error('Network paths are not allowed.');
    const parts = full.slice(path.parse(full).root.length).split(/[\\/]/);
    // "file.txt:stream" and "file.txt." open the same file as "file.txt" under another name.
    if (parts.some((x) => x.includes(':') || /[. ]$/.test(x))) throw new Error('That path uses a Windows form that hides the real file name.');
    if (parts.some((x) => /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(x))) throw new Error('That is a reserved Windows device name.');
  }
  return full;
}

const SECRET_NAME = /^(\.env(\..+)?|\.envrc|\.npmrc|\.pypirc|\.netrc|_netrc|\.git-credentials|\.pgpass|\.htpasswd|id_(rsa|dsa|ecdsa|ed25519)|.+\.(pem|key|p12|pfx|jks|keystore|kdbx|ppk)|credentials(\.json)?|secrets?\.(json|ya?ml|toml)|service-?account.*\.json|terraform\.tfstate|.+\.tfvars)$/i;
const SECRET_OK = /^\.env\.(example|sample|template|dist)$/i;
const SECRET_DIR = /^(\.ssh|\.gnupg|\.aws|\.azure|\.kube|\.docker|\.gcloud)$/i;

/** Does this file usually hold passwords or keys? Reading it would send it to a model provider. */
export function isSecret(full) {
  const real = realPath(full);
  if (isInside(HOME, real)) return true;
  const parts = real.split(path.sep), name = parts.at(-1);
  return (SECRET_NAME.test(name) && !SECRET_OK.test(name)) || parts.slice(0, -1).some((x) => SECRET_DIR.test(x));
}

const GUARDED_DIR = /^(\.git|\.husky|\.vscode|\.idea|\.claude|\.cursor|\.opencode|\.conduit|\.github|\.devcontainer|\.ssh)$/i;
const GUARDED_NAME = /^(\.gitconfig|\.gitmodules|\.gitattributes|\.mcp\.json|opencode\.jsonc?|agents\.md|claude\.md|conduit\.md|\.cursorrules|\.bashrc|\.bash_profile|\.zshrc|\.profile|\.envrc|\.npmrc)$/i;

/** Files that make other programs run code or change how agents behave. Changing one always needs a yes. */
export function isGuarded(root, full) {
  const parts = path.relative(realPath(root), realPath(full)).split(path.sep);
  return parts.some((x) => GUARDED_DIR.test(x)) || GUARDED_NAME.test(parts.at(-1)) || isSecret(full);
}

// ---- programs --------------------------------------------------------------------------------

/**
 * Find a program on PATH by its full path. Windows also looks in the current folder when it is given a bare name,
 * so a project could otherwise supply its own git.exe.
 */
export function which(bin, exts = WIN ? ['.exe', '.cmd', '.bat'] : ['']) {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir || !path.isAbsolute(dir)) continue;
    for (const ext of exts) {
      const f = path.join(dir, bin + ext);
      try { if (fs.statSync(f).isFile()) return f; } catch {}
    }
  }
  return null;
}

/** Full path of a program that ships with Windows. */
export const system32 = (name) => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', name);

/**
 * How to start a program without a shell. npm installs a .cmd file on Windows, and running that needs cmd.exe, where a
 * task containing & or | would run as a second command. So look inside it for the real .exe or .js. Null if there is none.
 */
export function direct(file) {
  if (!file) return null;
  if (!/\.(cmd|bat)$/i.test(file)) return { cmd: file, args: [] };
  let text; try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const m = text.match(/"%(?:~dp0|dp0%)\\([^"%]+\.(exe|js|cjs|mjs))"\s+%\*/i);
  const real = m && path.join(path.dirname(file), m[1]);
  if (!real || !fs.existsSync(real)) return null;
  return /exe$/i.test(m[2]) ? { cmd: real, args: [] } : { cmd: process.versions.electron ? which('node') || 'node' : process.execPath, args: [real] };
}

/** Open a web page in the normal browser. Only http and https, and never through a shell. */
export function openUrl(url) {
  if (process.env.CONDUIT_NO_BROWSER) return;
  let u; try { u = new URL(url); } catch { return; }
  if (!/^https?:$/.test(u.protocol)) return;
  const [cmd, args] = WIN ? [system32('rundll32.exe'), ['url.dll,FileProtocolHandler', u.href]] : process.platform === 'darwin' ? ['open', [u.href]] : ['xdg-open', [u.href]];
  try { const c = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true }); c.on('error', () => {}); c.unref(); } catch {}
}

/** Put text on the clipboard. */
export function copyText(text) {
  const [cmd, args] = WIN ? [system32('clip.exe'), []] : process.platform === 'darwin' ? ['pbcopy', []] : ['xclip', ['-selection', 'clipboard']];
  try { const p = spawn(cmd, args, { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true }); p.on('error', () => {}); p.stdin.on('error', () => {}); p.stdin.end(text); return true; } catch { return false; }
}

/** The environment for commands a model runs: the same as ours, without the provider keys. */
export function childEnv(secretNames = []) {
  const drop = new Set(secretNames.map((s) => s.toUpperCase()));
  return Object.fromEntries(Object.entries(process.env).filter(([k]) => !drop.has(k.toUpperCase()) && !/^CONDUIT_/i.test(k)));
}

/** Hide known key values in text, so a command that prints one does not send it to a provider. */
export function redact(text, secrets) {
  let s = String(text);
  for (const k of secrets) if (k && k.length >= 12) s = s.split(k).join('[key hidden]');
  return s;
}

/** Commands that are hard to take back, reach outside the project, or bring in code. Auto mode still asks for these. A safety net, not a sandbox. */
const RISKY = [
  // Deleting and overwriting.
  /\brm\b[^\n;&|]*\s--?\w*[rf]/i, /(^|[;&|(\n`{]|\b(xargs|command|exec|time|then|do)\b)[^\S\n]*(rm|unlink|shred|truncate|del|erase)\b/i, /\bfind\b.*\s-(delete|exec)/i, /\b(rmdir|rd|del)\b.*\s\/s\b/i,
  /remove-item\b/i, /\b(mkfs|diskpart|fdisk|format\s+[a-z]:)/i, /\bdd\s+.*\bof=/i,
  // The system and other programs.
  /\b(sudo|doas|runas)\b/i, /\b(shutdown|reboot|reg(\.exe)?\s+(add|delete|import)|schtasks|crontab|setx|icacls|takeown|taskkill|pkill|killall|kill)\b/i, /set-executionpolicy|-enc(odedcommand)?\s/i,
  // Commands that hide other commands.
  /\b(eval|iex|invoke-expression)\b/i, /\|\s*(\S*\/)?(ba|z|da|k)?sh\b/i, /\|\s*(python\d?|node|perl|ruby|php)\s*(-\s*)?($|[;&|])/i, /\bbase64\b.*\s(-d|-D|--decode)\b/, /\b(ba|z|da)?sh\s+-\w*c\b/i, /\b(powershell|pwsh|cmd|wsl|docker|podman|mshta|rundll32|regsvr32|wscript|cscript)(\.exe)?\s/i,
  // Git commands that publish, throw work away or change what git runs.
  /\bgit\s+([^\s;&|]+\s+)*(push|clean|filter-branch|config|remote|restore|submodule)\b/i, /\bgit\s+([^\s;&|]+\s+)*reset\s+.*--hard/i, /\bgit\s+([^\s;&|]+\s+)*checkout\s+([^\s;&|]+\s+)*(--|\.)(\s|$)/i, /\bgit\s+stash\s+(drop|clear)/i, /\bgit\s+branch\s+.*-D\b/,
  // The network, and code from it.
  /\b(npm|pnpm|yarn|bun)\s+(\S+\s+)*publish\b/i, /\b(npm|pnpm|yarn|bun)\s+(install|i|add)\s+(-\S+\s+)*[^\s;&|<>-]/i, /\b(pip3?|uv|pipx|gem|cargo|go|brew|apt|apt-get|winget|choco|scoop)\s+(pip\s+)?(install|add|get)\s+(?!-r\b)\S/i,
  /\b(npx|bunx|uvx)\s+(?!(tsc|eslint|prettier|vitest|jest|vite|next|tsx)\b(?!@))/i, /\b(pnpm|yarn)\s+dlx\b/i,
  /\b(curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod|nslookup|certutil|bitsadmin|explorer)\b/i, /\b(ssh|scp|sftp|rsync|nc|ncat|telnet|ftp|ping|dig)\s/i, /\/dev\/(tcp|udp)\b/i, /\b(https?|ftp|file):\/\/(?!(localhost|127\.0\.0\.1)[:/\s"']|(localhost|127\.0\.0\.1)$)/i,
  // Secrets, and files that other programs obey.
  /\.conduit\b|\.ssh\b|\.aws\b|\.git-credentials|\.env\b|\.npmrc|\.pypirc|\.netrc|\bid_(rsa|dsa|ecdsa|ed25519)\b|\.(pem|pfx|p12|kdbx)\b/i, /\.(git|husky|vscode|claude|cursor|opencode|github|devcontainer)[\\/]/i, /\bprintenv\b|(^|[;&|]\s*)(env|export|set)\s*($|[;&|>])|get-childitem\s+env:/i,
  // Places outside the project.
  /(^|[\s"'=(<>:])~|\$\{?(HOME|USERPROFILE|APPDATA|LOCALAPPDATA|OLDPWD)\b|%\w+%|\$env:/i, /(^|[\s"'=(<>])\.\.(?=[\\/\s"';&|)]|$)|\.\.[\\/]\.\./, /\b[a-z]:[\\/]/i, /(^|[\s"'=(<>])[\\/](?!dev\/null\b)[\w.*?\\/]/,
];
/** Does Auto mode need to ask first? The project's own full path is fine to name; anything else outside it is not. */
export function isRisky(command, root = '') {
  let s = String(command);
  if (s.length > 8000) return true;
  if (root) {
    const fwd = path.resolve(root).replace(/\\/g, '/');
    for (const r of new Set([path.resolve(root), fwd, fwd.replace(/^([a-z]):/i, (_, d) => '/' + d.toLowerCase())])) if (r.length > 3) s = s.replaceAll(r + '/', './').replaceAll(r + '\\', '.\\');
  }
  // Look again without quotes and backslashes, because c""url and c\url both start curl.
  return [s, s.replace(/["'\\]/g, '')].some((x) => RISKY.some((re) => re.test(x)));
}

/**
 * Text of a web page. Reads the page once from start to end, so a hostile page cannot make it slow the way a
 * search pattern can.
 */
export function htmlText(html) {
  const low = html.toLowerCase();
  const out = [];
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt < 0) { out.push(html.slice(i)); break; }
    out.push(html.slice(i, lt), ' ');
    const skip = low.startsWith('<!--', lt) ? '-->' : ['script', 'style', 'noscript', 'svg'].filter((t) => low.startsWith('<' + t, lt) && !/[\w-]/.test(low[lt + 1 + t.length] || '')).map((t) => '</' + t)[0];
    let from = lt;
    if (skip) { const end = low.indexOf(skip, lt); if (end < 0) break; if (skip === '-->') { i = end + 3; continue; } from = end; }
    const gt = html.indexOf('>', from);
    if (gt < 0) break;
    i = gt + 1;
  }
  return out.join('').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l, n, a) => l || a[n - 1]).join('\n').trim();
}

// ---- web -------------------------------------------------------------------------------------

const blocked = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]]) blocked.addSubnet(a, n, 'ipv4');
for (const [a, n] of [['::', 96], ['::ffff:0:0:0', 96], ['100::', 64], ['2001::', 32], ['2001:db8::', 32], ['fec0::', 10], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) blocked.addSubnet(a, n, 'ipv6');

/** Is this address on this computer or a private network? */
export function isPrivateAddress(ip) {
  const v = net.isIP(ip);
  if (!v) return true;
  if (v === 4) return blocked.check(ip, 'ipv4');
  const mapped = new URL(`http://[${ip.split('%')[0]}]/`).hostname.slice(1, -1).match(/^::ffff:([0-9a-f]+):([0-9a-f]+)$/);
  if (mapped) { const hi = parseInt(mapped[1], 16), lo = parseInt(mapped[2], 16); return blocked.check([hi >> 8, hi & 255, lo >> 8, lo & 255].join('.'), 'ipv4'); }
  return blocked.check(ip.split('%')[0], 'ipv6');
}

/** Does a URL name this computer or a private address directly? */
export function isLocalUrl(url) {
  const h = new URL(url).hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  return h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || (net.isIP(h) ? isPrivateAddress(h) : !h.includes('.'));
}

/**
 * Fetch a page for the model. Public names that resolve to private addresses are refused at connect time, redirects to
 * another host are reported rather than followed, and size and time are limited.
 */
export function fetchPage(url, { signal, allowLocal = false, maxBytes = 3_000_000, timeout = 30_000, hops = 5 } = {}) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) return Promise.reject(new Error('Only http and https URLs can be fetched.'));
  if (u.username || u.password) return Promise.reject(new Error('URLs with a user name or password in them are not fetched.'));
  if (!allowLocal && isLocalUrl(url)) return Promise.reject(new Error('That address is on this computer or a private network.'));
  const lookup = (host, opts, cb) => dns.lookup(host, { ...opts, all: true }, (err, list) => {
    if (err) return cb(err);
    if (!allowLocal && list.some((x) => isPrivateAddress(x.address))) return cb(new Error(`${host} points to a private network address.`));
    return opts.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
  });
  return new Promise((resolve, reject) => {
    const req = (u.protocol === 'https:' ? https : http).get(u, { lookup, signal, agent: false, headers: { 'user-agent': 'Conduit (open-source coding agent)', accept: 'text/html,text/plain,application/json,*/*;q=0.5', 'accept-encoding': 'identity' } }, (res) => {
      const to = res.headers.location;
      if (res.statusCode >= 300 && res.statusCode < 400 && to) {
        res.destroy(); clearTimeout(timer);
        let next; try { next = new URL(to, u); } catch { return reject(new Error('The page redirected to a broken address.')); }
        if (next.host !== u.host) return resolve({ status: res.statusCode, type: 'text/plain', body: `This page redirects to another site: ${next.href}\nFetch that address if you need it.` });
        if (hops <= 0) return reject(new Error('Too many redirects.'));
        return resolve(fetchPage(next.href, { signal, allowLocal, maxBytes, timeout, hops: hops - 1 }));
      }
      const parts = []; let size = 0;
      const done = () => { clearTimeout(timer); resolve({ status: res.statusCode, type: res.headers['content-type'] || '', body: Buffer.concat(parts).toString('utf8') }); };
      res.on('data', (d) => { size += d.length; parts.push(d); if (size > maxBytes) { res.destroy(); done(); } });
      res.on('end', done);
      res.on('error', reject);
    });
    const timer = setTimeout(() => req.destroy(new Error('The page took too long to answer.')), timeout);
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
}
