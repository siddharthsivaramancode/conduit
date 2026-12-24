// The second brain: every chat with the files it touched, from Conduit and, if the user connects it, from Claude Code.
// Everything is read on this computer and shown in the app. Nothing here sends anything anywhere.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listSessions } from './config.js';
import { isInside, isSecret, plain } from './safe.js';

const MAX_TEXT = 120_000, SHOWN = 24_000, MAX_FILE = 200_000_000, MAX_CHATS = 400, MAX_LINE = 400_000;
const WRITES = /edit|write|patch|notebook/i, READS = /read|view/i;
const flat = (s) => plain(s).replace(/\s+/g, ' ').trim();

export const claudeHome = () => path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
export const hasClaude = () => fs.existsSync(claudeHome());

/** What a tool call did, in the words the map uses. */
export function actOf(name, args = {}) {
  const file = [args.file_path, args.path, args.notebook_path].find((x) => typeof x === 'string' && x);
  const kind = WRITES.test(name) ? 'edit' : READS.test(name) ? 'read' : /bash|shell|powershell/i.test(name) ? 'run' : /web|fetch/i.test(name) ? 'web' : /grep|glob|search|list/i.test(name) ? 'search' : 'other';
  return { kind, file: kind === 'edit' || kind === 'read' ? file || '' : '', text: flat(file || args.pattern || args.query || args.command || args.url || '').slice(0, 120) };
}

/** A path as the project tree shows it, or '' when it is outside the project. */
export function inProject(root, file) {
  if (!file) return '';
  const full = path.resolve(root, file);
  const rel = path.relative(root, full);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel.split(path.sep).join('/') : '';
}

/** Claude puts its own notes in user messages, inside tags. Those are not what the person wrote. */
const own = (s) => { const t = String(s).replace(/<(system-reminder|command-[\w-]+|local-command-[\w-]+|ide_[\w-]+|task-notification)\b[^>]*>[\s\S]*?<\/\1>/g, '').trim(); return /^(<|Caveat:|\[Request interrupted)/.test(t) ? '' : t; };
const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.filter((x) => x?.type === 'text' && typeof x.text === 'string').map((x) => x.text).join('\n') : '');

function blank(id, source, cwd) { return { id, source, cwd, title: '', updated: 0, turns: 0, files: new Map(), text: '', last: '', first: '' }; }
function touch(c, act) { if (act.file) { const f = path.resolve(c.cwd || '.', act.file); if (act.kind === 'edit' || !c.files.has(f)) c.files.set(f, act.kind); } }
function say(c, who, t) {
  if (!t) return;
  if (who === 'user') { c.turns++; c.first ||= flat(t).slice(0, 400); } else c.last = t.slice(0, 3000);
  if (c.text.length < MAX_TEXT) c.text += `${who === 'user' ? 'You' : 'Agent'}: ${plain(t).slice(0, 2000)}\n\n`;
}

/** Read one line of a Claude Code transcript into a chat. Returns what the agent did, for the live map. */
export function claudeLine(c, line) {
  // Most lines are long tool results and records the map has no use for, so they are skipped before parsing.
  if (line.length > MAX_LINE || !/"type":"(user|assistant|custom-title|ai-title|summary)"/.test(line)) return [];
  let j; try { j = JSON.parse(line); } catch { return []; }
  if (!j || typeof j !== 'object' || j.isSidechain) return [];
  if (typeof j.customTitle === 'string') { c.title = j.customTitle; return []; }
  if (typeof j.aiTitle === 'string') { c.title ||= j.aiTitle; return []; }
  if (j.type !== 'user' && j.type !== 'assistant') return [];
  if (!c.cwd && typeof j.cwd === 'string') c.cwd = j.cwd;
  const at = Date.parse(j.timestamp); if (at > c.updated) c.updated = at;
  const content = j.message?.content, acts = [];
  if (!j.isMeta) say(c, j.type === 'user' ? 'user' : 'agent', j.type === 'user' ? own(textOf(content)) : textOf(content).trim());
  if (j.type === 'assistant' && Array.isArray(content)) for (const b of content) {
    if (b?.type !== 'tool_use' || !b.input || typeof b.input !== 'object') continue;
    const act = actOf(String(b.name), b.input); touch(c, act); acts.push(act);
  }
  return acts;
}

const seen = new Map(); // transcript path -> { size, mtime, pos, chat }

/** Transcripts only ever grow, and can be hundreds of megabytes, so a second read starts where the last one ended. */
function readClaude(file, stat) {
  // One read of a file at a time, or two of them would add the same lines twice.
  const run = (reading.get(file) || Promise.resolve()).catch(() => {}).then(() => readMore(file, stat));
  reading.set(file, run); const done = () => { if (reading.get(file) === run) reading.delete(file); }; run.then(done, done);
  return run;
}
const reading = new Map();
async function readMore(file, stat) {
  const old = seen.get(file);
  if (old && (old.size === stat.size && old.mtime === stat.mtimeMs || old.size > stat.size && old.mtime >= stat.mtimeMs)) return old.chat;
  const more = old && stat.size > old.size, c = more ? old.chat : blank('claude-' + path.basename(file, '.jsonl'), 'claude', '');
  let pos = more ? old.pos : 0, held = [], size = 0;
  for await (const chunk of fs.createReadStream(file, { start: pos, end: stat.size - 1, highWaterMark: 1 << 20 })) {
    let from = 0;
    for (let nl; (nl = chunk.indexOf(10, from)) >= 0; from = nl + 1) {
      const n = size + nl - from; pos += n + 1;
      // A line too long to matter is dropped before it is turned into text.
      if (n && n <= MAX_LINE) claudeLine(c, (held.length ? Buffer.concat([...held, chunk.subarray(from, nl)]) : chunk.subarray(from, nl)).toString('utf8'));
      held = []; size = 0;
    }
    size += chunk.length - from; if (size <= MAX_LINE) held.push(chunk.subarray(from)); else held = [];
  }
  c.updated ||= stat.mtimeMs;
  seen.set(file, { size: stat.size, mtime: stat.mtimeMs, pos, chat: c });
  return c;
}

/** The transcripts of Claude Code, newest first. Links are skipped, so a planted one cannot pull in another file. */
function transcripts(root = claudeHome()) {
  const out = [];
  let dirs; try { dirs = fs.readdirSync(root, { withFileTypes: true }); } catch { return out; }
  for (const d of dirs) {
    if (!d.isDirectory()) continue;
    let files; try { files = fs.readdirSync(path.join(root, d.name), { withFileTypes: true }); } catch { continue; }
    for (const f of files) {
      if (!f.isFile() || !/^[\w-]{1,80}\.jsonl$/.test(f.name)) continue;
      const file = path.join(root, d.name, f.name);
      try { const stat = fs.statSync(file); if (stat.size && stat.size < MAX_FILE) out.push({ file, dir: d.name, stat }); } catch {}
    }
  }
  return out.sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs).slice(0, MAX_CHATS);
}

function conduitChats() {
  return listSessions().slice(0, MAX_CHATS).map((s) => {
    const c = blank(s.id, 'conduit', s.cwd || '');
    c.engine = s.claude?.ids?.claude || ''; c.via = s.via || s.route?.[0] || null; c.title = s.title; c.updated = s.updated || 0;
    for (const m of s.messages) {
      if (!m || typeof m !== 'object') continue;
      if (m.via) c.via = m.via;
      if (m.role === 'user' || m.role === 'assistant') say(c, m.role === 'user' ? 'user' : 'agent', textOf(m.content).trim());
      for (const t of m.tool_calls || []) { let a; try { a = JSON.parse(t.function.arguments); } catch { continue; } if (a && typeof a === 'object') touch(c, actOf(String(t.function.name), a)); }
    }
    return c;
  });
}

/** Newest transcripts first. With a budget, it stops when time is up and says how many are left; asking again carries on. */
async function all(withClaude, budget = Infinity) {
  const out = conduitChats(), start = Date.now();
  out.more = 0;
  if (withClaude) for (const t of transcripts()) {
    const old = seen.get(t.file);
    if (Date.now() - start > budget && !(old?.size === t.stat.size && old.mtime === t.stat.mtimeMs)) { if (old) { if (old.chat.turns) out.push(old.chat); } else out.more++; continue; }
    try { const c = await readClaude(t.file, t.stat); if (c.turns) out.push(c); } catch {}
  }
  // A Conduit chat that Claude answered is also in Claude's own list. It is shown once, as the Conduit chat.
  const own = new Set(out.map((c) => c.engine && 'claude-' + c.engine));
  const list = out.filter((c) => !own.has(c.id)); list.more = out.more;
  return list.sort((a, b) => b.updated - a.updated);
}

const samePlace = (a, b) => !!a && !!b && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

/** Every chat, small enough to draw. `files` are paths inside the open project; files elsewhere are only counted. */
export async function brain(root, { claude = false, q = '' } = {}) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const chats = [], found = await all(claude, 500);
  for (const c of found) {
    const title = flat(c.title || c.first).slice(0, 90) || 'Untitled chat';
    if (words.length) { const hay = `${title}\n${c.text}\n${[...c.files.keys()].join('\n')}`.toLowerCase(); if (!words.every((w) => hay.includes(w))) continue; }
    const files = [...c.files].map(([f, kind]) => ({ path: inProject(root, f), kind })).filter((f) => f.path);
    chats.push({ id: c.id, source: c.source, title, updated: c.updated, turns: c.turns, here: samePlace(c.cwd, root), folder: plain(path.basename(c.cwd || '')), via: c.via || null, files: files.slice(-60), elsewhere: c.files.size - files.length });
  }
  return { chats, more: found.more };
}

/** One chat to read: what was asked, the last answer, and the whole text up to a limit. */
export async function recall(root, id, { claude = false } = {}) {
  // Only the one that was asked for is read, not every chat there is.
  const t = id.startsWith('claude-') ? claude && transcripts().find((x) => 'claude-' + path.basename(x.file, '.jsonl') === id) : null;
  const c = t ? await readClaude(t.file, t.stat) : id.startsWith('claude-') ? null : conduitChats().find((x) => x.id === id);
  if (!c) throw new Error('That chat is gone');
  return { id: c.id, source: c.source, title: flat(c.title || c.first).slice(0, 90), folder: c.cwd, updated: c.updated, first: plain(c.first), last: plain(c.last), text: c.text.slice(0, SHOWN),
    files: [...c.files].map(([f, kind]) => ({ path: inProject(root, f) || f, inside: !!inProject(root, f), kind })).filter((f) => !isSecret(f.path)).slice(-60) };
}

/**
 * Follow Claude Code while it works in this project, by reading what it adds to its own transcript.
 * Calls onAct for each step. Returns a function that stops it.
 */
export function followClaude(root, onAct, { every = 1500, fresh = 5 * 60_000 } = {}) {
  const at = new Map(); // file -> { pos, rest, chat }
  let first = true, busy = false;
  const tick = async () => {
    if (busy) return; busy = true;
    try {
      for (const t of transcripts()) {
        if (Date.now() - t.stat.mtimeMs > fresh) break;
        let s = at.get(t.file);
        // Start at the end the first time, so old steps are not replayed as if they were happening now.
        if (!s) { s = { pos: first ? t.stat.size : 0, rest: '', chat: await readClaude(t.file, t.stat) }; at.set(t.file, s); }
        if (t.stat.size <= s.pos || !s.chat.cwd) { s.pos = Math.min(s.pos, t.stat.size); continue; }
        const size = Math.min(t.stat.size - s.pos, 4_000_000), buf = Buffer.alloc(size), fd = await fs.promises.open(t.file, 'r');
        try { await fd.read(buf, 0, size, s.pos); } finally { await fd.close(); }
        // Cut at the last whole line, in bytes, so a letter split between two reads is not broken.
        const end = buf.lastIndexOf(10); if (end < 0) { if (size === 4_000_000) s.pos += size; continue; }
        s.pos += end + 1;
        const probe = blank('', 'claude', s.chat.cwd);
        const here = isInside(root, s.chat.cwd);
        for (const l of buf.subarray(0, end).toString('utf8').split('\n')) for (const a of claudeLine(probe, l)) {
          const file = a.file ? path.resolve(s.chat.cwd, a.file) : '';
          // Work elsewhere on this computer is not this project's business.
          if (file ? inProject(root, file) : here) onAct(s.chat, { ...a, file });
        }
      }
      first = false;
    } catch {} finally { busy = false; }
  };
  const timer = setInterval(tick, every); timer.unref?.(); tick();
  return () => clearInterval(timer);
}
