// What a game's models and figures weigh on the graphics card, worked out from their .glb files without running WebGPU.
// Uses MB = 1,000,000 bytes everywhere to match engine limits and measurements.
import fs from 'node:fs';
import path from 'node:path';
import { pictureSize, readGlb } from './glb.mjs';
import { assetsOf } from './project.mjs';

export const LEVEL_SIDES = { low: 512, medium: 1024, high: 2048 };
// Initial estimates (not yet measured on hardware; MB = 1,000,000 bytes).
// Chosen so the starters and existing games up to ~385 MB on high stay quiet; aligned in one place for GPU texture budgets.
export const HEAVY = { low: 250e6, medium: 450e6, high: 750e6 };

const MAX_DIM = 65536;
const mb = (n) => Math.round(n / 1e6);
const mb1 = (n) => (n / 1e6).toFixed(1);

/** Decoded RGBA8 + full mip-chain GPU bytes for a picture of [width, height] capped at `maxSide`. Never enlarges. */
export function decodedPictureBytes(size, maxSide) {
  if (!Array.isArray(size)) return 0;
  let [w, h] = size;
  if (!(Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w <= MAX_DIM && h <= MAX_DIM)) return 0;
  while (w > maxSide || h > maxSide) { w = Math.max(1, w >>> 1); h = Math.max(1, h >>> 1); }
  let pixels = 0;
  for (;;) {
    pixels += w * h;
    if (w === 1 && h === 1) break;
    w = Math.max(1, w >>> 1);
    h = Math.max(1, h >>> 1);
  }
  return pixels * 4;
}

/** Measures one .glb buffer as the engine uploads it: unique (image, way) pictures and per-node geometry buffers. */
export function weighGlb(bytes) {
  const { json, bin } = readGlb(bytes);
  const figure = (json.skins?.length ?? 0) > 0;
  const meshes = json.meshes ?? [], materials = json.materials ?? [], textures = json.textures ?? [];
  const images = json.images ?? [], views = json.bufferViews ?? [], accessors = json.accessors ?? [];

  // Static models decode only materials shown by a mesh; figures decode every material with pictures (figures.blood).
  const matIndices = new Set();
  if (figure) {
    for (let i = 0; i < materials.length; i++) matIndices.add(i);
  } else {
    for (const m of meshes) for (const p of m.primitives ?? []) if (Number.isInteger(p.material) && p.material >= 0 && p.material < materials.length) matIndices.add(p.material);
  }

  const sourceOf = (ref) => {
    const idx = ref?.index;
    if (!Number.isInteger(idx) || idx < 0 || idx >= textures.length) return null;
    const t = textures[idx];
    const src = t?.source ?? t?.extensions?.EXT_texture_webp?.source;
    return Number.isInteger(src) && src >= 0 && src < images.length ? src : null;
  };

  // Deduplicate by (imageIndex, way) as Painter.set_for does: baseColor & emissive = colour, normal = normal, metallicRoughness = data.
  const seenPics = new Map();
  for (const k of matIndices) {
    const mat = materials[k], pbr = mat?.pbrMetallicRoughness ?? {};
    const uses = [
      ['colour', pbr.baseColorTexture],
      ['normal', mat?.normalTexture],
      ['data', pbr.metallicRoughnessTexture],
      ['colour', mat?.emissiveTexture],
    ];
    for (const [way, ref] of uses) {
      const imgIdx = sourceOf(ref);
      if (imgIdx === null) continue;
      const key = `${imgIdx}:${way}`;
      if (seenPics.has(key)) continue;
      const bvIdx = images[imgIdx]?.bufferView;
      if (!Number.isInteger(bvIdx) || bvIdx < 0 || bvIdx >= views.length) continue;
      const v = views[bvIdx], off = v.byteOffset ?? 0, len = v.byteLength ?? 0;
      if (!Number.isInteger(off) || !Number.isInteger(len) || off < 0 || len <= 0 || off + len > bin.length) continue;
      const size = pictureSize(bin.subarray(off, off + len));
      if (size) seenPics.set(key, size);
    }
  }

  const textureBytes = { low: 0, medium: 0, high: 0 };
  let maxSide = 0;
  for (const size of seenPics.values()) {
    maxSide = Math.max(maxSide, size[0], size[1]);
    for (const [lv, cap] of Object.entries(LEVEL_SIDES)) textureBytes[lv] += decodedPictureBytes(size, cap);
  }

  // Corners are 64 bytes on the card (plus 12 bytes for joints and weights on figures), indices 4 bytes.
  const cornerBytes = figure ? 76 : 64;
  let geometryBytes = 0;
  for (const node of json.nodes ?? []) {
    const meshIdx = node?.mesh;
    if (!Number.isInteger(meshIdx) || meshIdx < 0 || meshIdx >= meshes.length) continue;
    for (const p of meshes[meshIdx].primitives ?? []) {
      const posIdx = p.attributes?.POSITION;
      if (!Number.isInteger(posIdx) || posIdx < 0 || posIdx >= accessors.length) continue;
      const verts = accessors[posIdx]?.count;
      if (!Number.isInteger(verts) || verts < 0) continue;
      let inds = verts;
      if (p.indices !== undefined) {
        if (!Number.isInteger(p.indices) || p.indices < 0 || p.indices >= accessors.length) continue;
        const c = accessors[p.indices]?.count;
        if (!Number.isInteger(c) || c < 0) continue;
        inds = c;
      }
      geometryBytes += verts * cornerBytes + inds * 4;
    }
  }

  const totalBytes = {
    low: textureBytes.low + geometryBytes,
    medium: textureBytes.medium + geometryBytes,
    high: textureBytes.high + geometryBytes,
  };
  return { figure, pictures: seenPics.size, maxSide, textureBytes, geometryBytes, totalBytes };
}

/** Weighs only the named .glb files inside `gameDir/assets/`. Broken or missing files are skipped safely. */
export function weighModels(gameDir, askedFiles) {
  const assets = gameDir ? assetsOf(gameDir) : new Map();
  const seen = new Set(), models = [];
  const totals = {
    low: { textureBytes: 0, geometryBytes: 0, totalBytes: 0 },
    medium: { textureBytes: 0, geometryBytes: 0, totalBytes: 0 },
    high: { textureBytes: 0, geometryBytes: 0, totalBytes: 0 },
  };
  for (const raw of askedFiles ?? []) {
    if (typeof raw !== 'string') continue;
    const rel = raw.startsWith('assets/') ? raw.slice(7) : raw;
    if (!rel.toLowerCase().endsWith('.glb') || seen.has(rel)) continue;
    seen.add(rel);
    const full = assets.get(rel);
    if (!full) continue;
    let w;
    try { w = weighGlb(fs.readFileSync(full)); } catch { continue; }
    models.push({ path: `assets/${rel}`, ...w });
    for (const lv of ['low', 'medium', 'high']) {
      totals[lv].textureBytes += w.textureBytes[lv];
      totals[lv].geometryBytes += w.geometryBytes;
      totals[lv].totalBytes += w.totalBytes[lv];
    }
  }
  return { models, totals };
}

/** Top `limit` heaviest models at `level`, sorted by total decoded bytes descending. */
export function heaviestModels(report, level = 'medium', limit = 5) {
  const lv = Object.hasOwn(LEVEL_SIDES, level) ? level : 'medium';
  return [...(report?.models ?? [])]
    .sort((a, b) => b.totalBytes[lv] - a.totalBytes[lv] || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .slice(0, limit)
    .map((m) => ({
      path: m.path,
      bytes: m.totalBytes[lv],
      textureBytes: m.textureBytes[lv],
      geometryBytes: m.geometryBytes,
      pictures: m.pictures,
      maxSide: m.maxSide,
    }));
}

/** At most one LOOK hint for `orc check` when loaded models exceed safe GPU limits on any quality level. */
export function weightHints(report) {
  if (!report?.models?.length) return [];
  const over = ['low', 'medium', 'high']
    .map((lv) => ({ lv, total: report.totals[lv].totalBytes, limit: HEAVY[lv], ratio: report.totals[lv].totalBytes / HEAVY[lv] }))
    .filter((x) => x.total > x.limit)
    .sort((a, b) => b.ratio - a.ratio);
  if (!over.length) return [];
  const worst = over[0], rest = over.slice(1);
  const [top] = heaviestModels(report, worst.lv, 1);
  if (!top) return [];
  const topFull = report.models.find((m) => m.path === top.path);
  const others = rest.length ? ` (${rest.map((r) => `${mb(topFull.totalBytes[r.lv])} MB on ${r.lv}, ${mb(r.total)} MB total`).join('; ')})` : '';
  const what = top.pictures
    ? `its ${top.pictures} ${top.pictures === 1 ? 'picture' : 'pictures'} and shapes take ${mb(top.bytes)} MB on the graphics card on ${worst.lv}${others}; loaded models total ${mb(worst.total)} MB there`
    : `its shapes take ${mb(top.bytes)} MB on the graphics card on ${worst.lv}${others}; loaded models total ${mb(worst.total)} MB there`;
  const fix = top.textureBytes >= top.geometryBytes
    ? (top.maxSide >= 2048 ? 'Halve 2048 pictures to 1024 or 512: each 2048 picture takes ~22.4 MB on the graphics card, and 1024 takes ~5.6 MB.' : 'Resize large textures to 512 or share materials across models to lower GPU texture memory.')
    : 'Reduce triangle count on the heaviest model or reuse a lighter mesh for repeated props.';
  return [{ where: top.path, what, fix }];
}

/** One concise text line for `orc see`. */
export function formatMemoryLine(memory) {
  if (!memory) return '';
  const top = memory.heaviestModels?.[0];
  const heavy = top ? `; heaviest: ${top.path} (${mb1(top.bytes)} MB)` : '';
  return `memory: ${mb1(memory.textureBytes)} MB textures, ${mb1(memory.screenBytes)} MB screen/shadows, ${mb1(memory.bufferBytes)} MB buffers, ${mb1(memory.wasmBytes)} MB wasm, ${mb1(memory.peakWaitingBytes)} MB largest hand-over${heavy}`;
}
