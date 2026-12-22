// Deleting from the desktop app moves files here first, so every delete can be undone. Kept for a week.
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { HOME } from './config.js';

const ROOT = path.join(HOME, 'trash');
const WEEK = 7 * 24 * 60 * 60_000;

/** Move a file or folder, also between drives. A link is moved as a link; what it points at is left alone. */
function move(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try { fs.renameSync(from, to); } catch (e) {
    if (e.code !== 'EXDEV') throw e;
    fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true, errorOnExist: true, force: false });
    fs.rmSync(from, { recursive: true, force: true });
  }
}
const there = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };

/** Put full paths in the trash. Paths inside another chosen folder go with it. Returns what moved and what could not. */
export function trash(fulls) {
  const list = [...new Set(fulls)].filter((p, _, all) => !all.some((q) => q !== p && p.startsWith(q + path.sep)));
  const id = Date.now().toString(36) + '-' + randomBytes(6).toString('hex');
  const items = [], failed = [];
  for (const from of list) {
    const stored = String(items.length);
    try { move(from, path.join(ROOT, id, stored)); items.push({ from, stored }); } catch (e) { failed.push({ from, reason: e.code === 'EBUSY' || e.code === 'EPERM' ? 'another program is using it' : e.message }); }
  }
  if (items.length) fs.writeFileSync(path.join(ROOT, id, 'list.json'), JSON.stringify(items), { mode: 0o600 });
  return { id: items.length ? id : null, items, failed };
}

/** Put a batch back where it was. Anything that has taken its place since goes to the trash, not away. */
export function restore(id, allowed = () => true) {
  if (!/^[a-z0-9]+-[a-f0-9]{12}$/.test(String(id))) throw new Error('Nothing to undo');
  const dir = path.join(ROOT, id);
  let items; try { items = JSON.parse(fs.readFileSync(path.join(dir, 'list.json'), 'utf8')); } catch { throw new Error('Nothing to undo'); }
  if (!items.every((x) => allowed(x.from))) throw new Error('Those files belong to another project. Open it first.');
  const inWay = items.map((x) => x.from).filter(there);
  if (inWay.length && trash(inWay).failed.length) throw new Error('Something new is in the way');
  for (const x of items) move(path.join(dir, x.stored), x.from);
  fs.rmSync(dir, { recursive: true, force: true });
  return items.length;
}

/** Remove batches older than a week. */
export function emptyOld() {
  try { for (const id of fs.readdirSync(ROOT)) if (parseInt(id.split('-')[0], 36) < Date.now() - WEEK) fs.rmSync(path.join(ROOT, id), { recursive: true, force: true }); } catch {}
}
