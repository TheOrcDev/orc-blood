// Unpacks a .zip, because a bare Linux has tar and no unzip. Only what the browser archives need: no parts over 4 GB, no
// encryption. Links are refused unless opted in, and even then may never point outside the destination folder.
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

const inflate = promisify(zlib.inflateRaw);
const inside = (target, base) => target.startsWith(base + path.sep);
/** Creates `dir` below `root` one folder at a time, refusing any existing symlink or non-directory on the way. */
async function makeRealDir(root, dir) {
  const rel = path.relative(root, dir);
  if (!rel || rel === '.') return;
  let cur = root;
  for (const part of rel.split(path.sep)) {
    cur = path.join(cur, part);
    const st = await fs.lstat(cur).catch((e) => (e.code === 'ENOENT' ? null : Promise.reject(e)));
    if (st) {
      if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('entry path goes through a link');
    } else await fs.mkdir(cur);
  }
}
/** Resolves a symlink on disk (including chains and non-existent tails), throwing if any step escapes `realRoot`. */
async function checkLinkInside(realRoot, realLink, name) {
  const queue = (await fs.readlink(realLink)).split(/[\\/]/);
  let cur = path.dirname(realLink), hops = 0, exists = true;
  while (queue.length) {
    const part = queue.shift();
    if (!part || part === '.') continue;
    if (part === '..') {
      cur = path.dirname(cur);
      if (cur !== realRoot && !inside(cur, realRoot)) throw new Error(`${name} links outside the folder`);
      continue;
    }
    cur = path.join(cur, part);
    if (!exists) continue;
    const st = await fs.lstat(cur).catch((e) => (e.code === 'ENOENT' ? null : Promise.reject(e)));
    if (!st) { exists = false; continue; }
    if (st.isSymbolicLink()) {
      if (++hops > 40) throw new Error(`${name} links in a circle`);
      const next = await fs.readlink(cur);
      if (!next || next.includes('\0') || path.isAbsolute(next) || /^[a-z]:/i.test(next)) throw new Error(`${name} links outside the folder`);
      cur = path.dirname(cur);
      queue.unshift(...next.split(/[\\/]/));
    }
  }
  if (!inside(cur, realRoot)) throw new Error(`${name} links outside the folder`);
  if (exists && !inside(await fs.realpath(realLink), realRoot)) throw new Error(`${name} links outside the folder`);
}
/** `wanted(name)` gives the path below `to`, or null to leave a file out. With `links`, relative symlinks inside `to` are kept. */
export async function unzip(file, to, wanted = (n) => n, { links = false } = {}) {
  const b = await fs.readFile(file), root = path.resolve(to);
  await fs.mkdir(root, { recursive: true });
  const realRoot = await fs.realpath(root);
  let end = b.length - 22;
  while (end >= 0 && b.readUInt32LE(end) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error('this is no zip file, or its end is missing');
  const count = b.readUInt16LE(end + 10), pendingLinks = [];
  for (let n = 0, at = b.readUInt32LE(end + 16); n < count; n++) {
    if (b.readUInt32LE(at) !== 0x02014b50) throw new Error('the list of files is damaged');
    const how = b.readUInt16LE(at + 10), packed = b.readUInt32LE(at + 20), size = b.readUInt32LE(at + 24), long = b.readUInt16LE(at + 28), mode = b.readUInt32LE(at + 38) >>> 16, from = b.readUInt32LE(at + 42);
    const name = b.toString('utf8', at + 46, at + 46 + long), dest = name.endsWith('/') ? null : wanted(name);
    at += 46 + long + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
    if (dest === null) continue;
    const full = path.resolve(root, dest), kind = mode >> 12, isLink = kind === 10;
    if (!inside(full, root) || (kind && kind !== 8 && !(links && isLink))) throw new Error(`${name} is no plain file inside the folder`);
    const begin = from + 30 + b.readUInt16LE(from + 26) + b.readUInt16LE(from + 28), body = b.subarray(begin, begin + packed);
    if (how !== 0 && how !== 8) throw new Error(`${name} is packed in a way nobody uses`);
    const bytes = how ? await inflate(body, { maxOutputLength: Math.max(1, size) }) : body;
    if (bytes.length !== size) throw new Error(`${name} is damaged`);
    if (isLink) {
      const target = bytes.toString('utf8');
      if (!target || target.includes('\0') || path.isAbsolute(target) || /^[a-z]:/i.test(target)) throw new Error(`${name} links outside the folder`);
      if (!inside(path.resolve(path.dirname(full), target), root)) throw new Error(`${name} links outside the folder`);
      pendingLinks.push({ name, full, target });
    } else {
      await makeRealDir(root, path.dirname(full));
      const existing = await fs.lstat(full).catch((e) => (e.code === 'ENOENT' ? null : Promise.reject(e)));
      if (existing?.isSymbolicLink() || existing?.isDirectory()) throw new Error(`${name} is no plain file inside the folder`);
      await fs.writeFile(full, bytes, { mode: mode & 0o777 || 0o644 });
    }
  }
  const created = [];
  try {
    for (const { name, full, target } of pendingLinks) {
      await makeRealDir(root, path.dirname(full));
      const existing = await fs.lstat(full).catch((e) => (e.code === 'ENOENT' ? null : Promise.reject(e)));
      if (existing?.isDirectory()) throw new Error(`${name} links outside the folder`);
      await fs.rm(full, { force: true });
      await fs.symlink(target, full);
      created.push({ name, full, realLink: path.join(realRoot, path.relative(root, full)) });
    }
    for (const { name, realLink } of created) await checkLinkInside(realRoot, realLink, name);
  } catch (e) {
    await Promise.all(created.map(({ full }) => fs.rm(full, { force: true }).catch(() => {})));
    throw e;
  }
}
