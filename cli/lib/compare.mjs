// Safe PNG header validation, path aliasing checks, and pixel comparison helpers for `orc see --compare` and `orc check --compare-shots`.
import fs from 'node:fs';
import path from 'node:path';
import { stopped } from './say.mjs';

export const MAX_PNG_BYTES = 32 * 1024 * 1024;
export const MAX_PNG_DIM = 8192;
export const MAX_PNG_PIXELS = 33554432;
export const PIXEL_TOLERANCE = 12;

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Resolves symlinks for an existing or not-yet-created path by canonicalizing its deepest existing ancestor. */
export function canonicalPath(target) {
  let cur = path.resolve(target);
  const tail = [];
  for (;;) {
    try {
      const real = fs.realpathSync(cur);
      return tail.length ? path.join(real, ...tail.reverse()) : real;
    } catch (e) {
      if (e?.code !== 'ENOENT' && e?.code !== 'ENOTDIR') return cur;
      const parent = path.dirname(cur);
      if (parent === cur) return tail.length ? path.join(cur, ...tail.reverse()) : cur;
      tail.push(path.basename(cur));
      cur = parent;
    }
  }
}

/** True when `a` and `b` refer to the same file or folder (including through symlinks). */
export function samePath(a, b) {
  if (!a || !b) return false;
  return canonicalPath(a) === canonicalPath(b);
}

/** Parses `--threshold N` as a finite fraction in [0, 1]. Default is 0 (exact within per-pixel tolerance). */
export function parseThreshold(raw) {
  if (raw === undefined) return 0;
  if (typeof raw !== 'string' || !raw.trim()) throw stopped('--threshold needs a number from 0 to 1', 'For example: --threshold 0.01');
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 1) throw stopped(`--threshold ${raw} is out of range`, 'Use a number from 0 to 1, for example: --threshold 0.01');
  return n;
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

/** Reads and validates an external baseline PNG safely without reading oversize or non-file paths. */
export function readValidatedPng(filePath, label = filePath) {
  let st;
  try { st = fs.statSync(filePath); } catch (e) {
    if (e?.code === 'ENOENT') return { error: `${label} does not exist`, missing: true };
    return { error: `${label} could not be read: ${e?.code ?? e?.message}` };
  }
  if (!st.isFile()) return { error: `${label} is not a regular file` };
  if (st.size > MAX_PNG_BYTES) return { error: `${label} is too large (${(st.size / 1e6).toFixed(1)} MB; limit is ${Math.round(MAX_PNG_BYTES / 1e6)} MB)` };
  let bytes;
  try { bytes = fs.readFileSync(filePath); } catch (e) { return { error: `${label} could not be read: ${e?.code ?? e?.message}` }; }
  const hdr = validatePngBuffer(bytes, label);
  if (hdr.error) return hdr;
  return { bytes, width: hdr.width, height: hdr.height };
}

/** Compares two RGBA8 pixel buffers of equal size. Uses unrounded `changedPixels / totalPixels` and optional amplified diff RGBA. */
export function compareRgba(rendered, baseline, width, height, { writeDiff = false } = {}) {
  const totalPixels = width * height;
  if (rendered.length !== totalPixels * 4 || baseline.length !== totalPixels * 4) {
    return { error: 'decoded image buffer length did not match dimensions' };
  }
  let changedPixels = 0, maxChannelDelta = 0;
  const diffRgba = writeDiff ? new Uint8ClampedArray(rendered.length) : null;
  for (let i = 0; i < rendered.length; i += 4) {
    const dr = Math.abs(rendered[i] - baseline[i]);
    const dg = Math.abs(rendered[i + 1] - baseline[i + 1]);
    const db = Math.abs(rendered[i + 2] - baseline[i + 2]);
    const da = Math.abs(rendered[i + 3] - baseline[i + 3]);
    const chMax = Math.max(dr, dg, db, da);
    if (chMax > maxChannelDelta) maxChannelDelta = chMax;
    const changed = dr + dg + db > PIXEL_TOLERANCE;
    if (changed) changedPixels += 1;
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
  return { width, height, diffFraction, changedPixels, totalPixels, maxChannelDelta, ...(diffRgba && { diffRgba }) };
}
