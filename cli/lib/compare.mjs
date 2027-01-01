// Safe PNG header validation, path aliasing checks, and pixel comparison helpers for `orc see --compare` and `orc check --compare-shots`.
import fs from 'node:fs';
import path from 'node:path';
import { stopped } from './say.mjs';

export const MAX_PNG_BYTES = 32 * 1024 * 1024;
export const MAX_PNG_DIM = 8192;
export const MAX_PNG_PIXELS = 33554432;
export const PIXEL_TOLERANCE = 12;

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Resolves symlinks (including dangling links, up to 40 hops) for existing or not-yet-created paths. */
export function canonicalPath(target) {
  let cur = path.resolve(target), hops = 0;
  for (;;) {
    try { return fs.realpathSync(cur); } catch (e) {
      if (e?.code !== 'ENOENT' && e?.code !== 'ENOTDIR') return cur;
    }
    const { root } = path.parse(cur);
    const parts = cur.slice(root.length).split(path.sep).filter(Boolean);
    let acc = root, expanded = false;
    for (let i = 0; i < parts.length; i++) {
      const next = path.join(acc, parts[i]);
      let lst;
      try { lst = fs.lstatSync(next); } catch (e) {
        if (e?.code === 'ENOENT' || e?.code === 'ENOTDIR') {
          try { acc = fs.realpathSync(acc); } catch { /* keep acc */ }
        }
        return path.join(acc, ...parts.slice(i));
      }
      if (lst.isSymbolicLink()) {
        if (++hops > 40) return cur;
        let raw;
        try { raw = fs.readlinkSync(next); } catch { return path.join(acc, ...parts.slice(i)); }
        const resolved = path.resolve(acc, raw), rest = parts.slice(i + 1);
        cur = rest.length ? path.join(resolved, ...rest) : resolved;
        expanded = true;
        break;
      }
      acc = next;
    }
    if (!expanded) return acc;
  }
}

/** True when `a` and `b` refer to the same file or folder (including through symlinks or hard links). */
export function samePath(a, b) {
  if (!a || !b) return false;
  if (canonicalPath(a) === canonicalPath(b)) return true;
  const sa = fs.statSync(a, { bigint: true, throwIfNoEntry: false });
  const sb = fs.statSync(b, { bigint: true, throwIfNoEntry: false });
  return Boolean(sa && sb && sa.dev === sb.dev && sa.ino === sb.ino && sa.ino !== 0n);
}

/** Precomputes canonical paths, (dev, ino) file identities, and dangling symlinks for baselines once before writing outputs. */
export function indexBaselines(paths = []) {
  const canonical = new Map(), inodes = new Map(), dangling = [];
  for (const p of paths) {
    if (!p) continue;
    const canon = canonicalPath(p);
    if (!canonical.has(canon)) canonical.set(canon, p);
    const lst = fs.lstatSync(p, { throwIfNoEntry: false });
    const st = fs.statSync(p, { bigint: true, throwIfNoEntry: false });
    if (lst?.isSymbolicLink() && !st) dangling.push({ path: p, target: canon });
    if (st && st.ino !== 0n) {
      const id = `${st.dev}:${st.ino}`;
      if (!inodes.has(id)) inodes.set(id, p);
    }
  }
  return { canonical, inodes, dangling };
}

/** Validates an output file destination before writing: refuses directories, symlinks, non-regular files (e.g. FIFOs), and any baseline alias. */
export function checkOutputTarget(target, baselines = [], label = target) {
  const lst = fs.lstatSync(target, { throwIfNoEntry: false });
  if (lst?.isSymbolicLink()) return { error: `${label} is a symbolic link; refusing to overwrite through a link` };
  if (lst?.isDirectory()) return { error: `${label} is a folder, not a file` };
  if (lst && !lst.isFile()) return { error: `${label} is not a regular file; refusing to overwrite` };
  const idx = Array.isArray(baselines) ? indexBaselines(baselines) : baselines;
  if (idx) {
    const canon = canonicalPath(target);
    if (idx.canonical.has(canon)) return { error: `${label} points to the same file as baseline ${idx.canonical.get(canon)}` };
    if (lst) {
      const st = fs.statSync(target, { bigint: true, throwIfNoEntry: false });
      const id = st && st.ino !== 0n ? `${st.dev}:${st.ino}` : null;
      if (id && idx.inodes.has(id)) return { error: `${label} points to the same file as baseline ${idx.inodes.get(id)}` };
    }
  }
  return { ok: true };
}

/** Writes an output file only after verifying it is not a symlink, directory, non-regular file, or baseline alias (including hard links). */
export function writeSafeOutput(target, bytes, baselines = [], label = target) {
  const chk = checkOutputTarget(target, baselines, label);
  if (chk.error) return chk;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const lst = fs.lstatSync(target, { throwIfNoEntry: false });
  if (lst?.isSymbolicLink()) return { error: `${label} is a symbolic link; refusing to overwrite through a link` };
  if (lst?.isDirectory()) return { error: `${label} is a folder, not a file` };
  if (lst && !lst.isFile()) return { error: `${label} is not a regular file; refusing to overwrite` };
  // If an existing regular file has extra hard links elsewhere, replace the directory entry rather than mutating the linked inode.
  if (lst?.isFile() && lst.nlink > 1) fs.unlinkSync(target);
  fs.writeFileSync(target, bytes);
  return { ok: true };
}

/** Parses `--threshold N` (or another flag, such as `--tile-threshold`) as a finite fraction in [0, 1]. Default is 0. */
export function parseThreshold(raw, name = 'threshold') {
  if (raw === undefined) return 0;
  if (typeof raw !== 'string' || !raw.trim()) throw stopped(`--${name} needs a number from 0 to 1`, `For example: --${name} 0.01`);
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 1) throw stopped(`--${name} ${raw} is out of range`, `Use a number from 0 to 1, for example: --${name} 0.01`);
  return n;
}

/** Side of each compare square, in points. Right and bottom squares may be smaller. */
export const TILE = 64;

/** The square with the largest share of changed points. Of equal ones, the first, row by row from the top. */
export function worstTile(counts, width, height) {
  const cols = Math.ceil(width / TILE), rows = Math.ceil(height / TILE);
  let worst = null;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * TILE, y = r * TILE;
      const tw = Math.min(TILE, width - x), th = Math.min(TILE, height - y);
      const total = tw * th, changedPixels = counts[r * cols + c] ?? 0;
      const diffFraction = total > 0 ? changedPixels / total : 0;
      if (!worst || diffFraction > worst.diffFraction) {
        worst = { x, y, width: tw, height: th, changedPixels, diffFraction };
      }
    }
  }
  return worst;
}

/** Shared checkpoint screenshot filename for both `--save-shots` and `--compare-shots`. */
export function checkpointShotName(playName, step, label = '') {
  const stem = path.basename(playName, '.play').replace(/[^A-Za-z0-9._-]/g, '_');
  return `${stem}-step-${step}${label ? `-${label}` : ''}.png`;
}

/** Validates PNG signature, IHDR chunk, and dimension limits BEFORE decoding or large allocation. */
export function validatePngBuffer(buf, label = 'the PNG') {
  if (!(buf instanceof Uint8Array)) return { error: `${label} is not a PNG buffer` };
  if (buf.byteLength > MAX_PNG_BYTES) return { error: `${label} is too large (${(buf.byteLength / 1e6).toFixed(1)} MB; limit is ${Math.round(MAX_PNG_BYTES / 1e6)} MB)` };
  if (buf.byteLength < 33) return { error: `${label} is too short to be a valid PNG` };
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  if (!b.subarray(0, 8).equals(PNG_SIG)) return { error: `${label} is not a PNG file` };
  const ihdrLen = b.readUInt32BE(8);
  const ihdrType = b.toString('ascii', 12, 16);
  if (ihdrLen !== 13 || ihdrType !== 'IHDR') return { error: `${label} has a malformed PNG header` };
  const width = b.readUInt32BE(16);
  const height = b.readUInt32BE(20);
  if (!width || !height || width > MAX_PNG_DIM || height > MAX_PNG_DIM || width * height > MAX_PNG_PIXELS) {
    return { error: `${label} has unsupported PNG dimensions (${width} x ${height}; limit ${MAX_PNG_DIM} per side and ${MAX_PNG_PIXELS} pixels)` };
  }
  return { width, height };
}

/** Reads a picture from outside safely, whatever kind it is, without reading oversize, dangling, or non-regular paths: { bytes } or { error }. */
export function readPicture(filePath, label = filePath) {
  let st;
  try { st = fs.statSync(filePath); } catch (e) {
    if (e?.code === 'ENOENT') {
      const lst = fs.lstatSync(filePath, { throwIfNoEntry: false });
      if (lst?.isSymbolicLink()) return { error: `${label} is a dangling symbolic link`, missing: true };
      return { error: `${label} does not exist`, missing: true };
    }
    return { error: `${label} could not be read: ${e?.code ?? e?.message}` };
  }
  if (!st.isFile()) return { error: `${label} is not a regular file` };
  if (st.size > MAX_PNG_BYTES) return { error: `${label} is too large (${(st.size / 1e6).toFixed(1)} MB; limit is ${Math.round(MAX_PNG_BYTES / 1e6)} MB)` };
  let fd;
  try { fd = fs.openSync(filePath, 'r'); } catch (e) { return { error: `${label} could not be read: ${e?.code ?? e?.message}` }; }
  let bytes;
  try {
    const fst = fs.fstatSync(fd);
    if (!fst.isFile()) return { error: `${label} is not a regular file` };
    if (fst.size > MAX_PNG_BYTES) return { error: `${label} is too large (${(fst.size / 1e6).toFixed(1)} MB; limit is ${Math.round(MAX_PNG_BYTES / 1e6)} MB)` };
    const chunks = [], buf = Buffer.allocUnsafe(65536);
    let total = 0;
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (!n) break;
      total += n;
      if (total > MAX_PNG_BYTES) return { error: `${label} is too large (limit is ${Math.round(MAX_PNG_BYTES / 1e6)} MB)` };
      chunks.push(Buffer.from(buf.subarray(0, n)));
    }
    bytes = Buffer.concat(chunks, total);
  } catch (e) { return { error: `${label} could not be read: ${e?.code ?? e?.message}` }; } finally { fs.closeSync(fd); }
  return { bytes };
}

/** Reads and validates an external baseline PNG safely without reading oversize, dangling, or non-regular paths. */
export function readValidatedPng(filePath, label = filePath) {
  const read = readPicture(filePath, label);
  if (read.error) return read;
  const hdr = validatePngBuffer(read.bytes, label);
  if (hdr.error) return hdr;
  return { bytes: read.bytes, width: hdr.width, height: hdr.height };
}

/** Compares two RGBA8 pixel buffers of equal size. Uses unrounded `changedPixels / totalPixels` and optional amplified diff RGBA. `tiles: true` fills a list of changed-point counts, one 64 by 64 square, row by row. */
export function compareRgba(rendered, baseline, width, height, { writeDiff = false, tiles = false } = {}) {
  const totalPixels = width * height;
  if (rendered.length !== totalPixels * 4 || baseline.length !== totalPixels * 4) {
    return { error: 'decoded image buffer length did not match dimensions' };
  }
  let changedPixels = 0, maxChannelDelta = 0;
  const diffRgba = writeDiff ? new Uint8ClampedArray(rendered.length) : null;
  const cols = Math.ceil(width / TILE);
  const tileCounts = tiles ? new Array(cols * Math.ceil(height / TILE)).fill(0) : null;
  for (let i = 0; i < rendered.length; i += 4) {
    const dr = Math.abs(rendered[i] - baseline[i]);
    const dg = Math.abs(rendered[i + 1] - baseline[i + 1]);
    const db = Math.abs(rendered[i + 2] - baseline[i + 2]);
    const da = Math.abs(rendered[i + 3] - baseline[i + 3]);
    const chMax = Math.max(dr, dg, db, da);
    if (chMax > maxChannelDelta) maxChannelDelta = chMax;
    const changed = dr + dg + db > PIXEL_TOLERANCE;
    if (changed) {
      changedPixels += 1;
      if (tileCounts) {
        const p = i / 4;
        tileCounts[Math.floor(Math.floor(p / width) / TILE) * cols + Math.floor((p % width) / TILE)] += 1;
      }
    }
    if (diffRgba) {
      if (changed) {
        const amp = Math.min(255, 110 + Math.max(dr, dg, db) * 2);
        diffRgba[i] = 255;
        diffRgba[i + 1] = Math.max(0, 64 - Math.floor(Math.max(dr, dg, db) / 4));
        diffRgba[i + 2] = amp;
        diffRgba[i + 3] = 255;
      } else {
        const luma = Math.round((rendered[i] * 0.299 + rendered[i + 1] * 0.587 + rendered[i + 2] * 0.114) * 0.35);
        diffRgba[i] = luma;
        diffRgba[i + 1] = luma;
        diffRgba[i + 2] = luma;
        diffRgba[i + 3] = 255;
      }
    }
  }
  const diffFraction = totalPixels > 0 ? changedPixels / totalPixels : 0;
  return { width, height, diffFraction, changedPixels, totalPixels, maxChannelDelta, ...(diffRgba && { diffRgba }), ...(tileCounts && { tileCounts }) };
}
