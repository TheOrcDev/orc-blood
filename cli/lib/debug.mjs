// Pure-JS scene inspection enrichment (ground footprint, frustum visibility, screen boxes) and 3D->2D near-clipped debug overlay geometry (#37 Slice 2).
import { validateInspect } from '../web/game.js';
import { stopped } from './say.mjs';

export const DEBUG_MODES = ['lights', 'bounds', 'solids', 'rays'];

/** Parses `--debug lights,bounds,solids,rays` or `--debug all`. Throws `Stopped` on empty or unknown modes. */
export function parseDebugModes(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw stopped('--debug needs at least one layer', `Use a comma-separated list of: ${DEBUG_MODES.join(', ')}, or all.`);
  }
  const out = new Set();
  for (const part of raw.split(',')) {
    const token = part.trim().toLowerCase();
    if (!token) continue;
    if (token === 'all') { for (const m of DEBUG_MODES) out.add(m); continue; }
    if (!DEBUG_MODES.includes(token)) {
      throw stopped(`unknown --debug layer ${JSON.stringify(part.trim())}`, `Valid layers are: ${DEBUG_MODES.join(', ')}, or all.`);
    }
    out.add(token);
  }
  if (!out.size) throw stopped('--debug needs at least one layer', `Use: ${DEBUG_MODES.join(', ')}, or all.`);
  return DEBUG_MODES.filter((m) => out.has(m));
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return l > 1e-12 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 0, -1]; };
const r3 = (x) => Math.round(x * 1000) / 1000;
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

/** Camera basis matching `kit.Camera.matrix` and `kit.Camera.ray_through`. `lens` is vertical FOV in degrees. */
export function cameraBasis(cam, width = 1280, height = 720) {
  const eye = cam.eye ?? [0, 0, 0];
  const ahead = norm(cam.ahead ?? [0, 0, -1]);
  const rawUp = norm(cam.up ?? [0, 1, 0]);
  const right = norm(cross(ahead, rawUp));
  const up = norm(cross(right, ahead));
  const lensRad = clamp((Number(cam.lens) || 50) * Math.PI / 180, 0.02, 3.0);
  const near = Number(cam.near) > 0 ? Number(cam.near) : 0.1;
  const aspect = Number(cam.aspect) > 0 ? Number(cam.aspect) : (height > 0 ? width / height : 16 / 9);
  const tanHalf = Math.tan(lensRad * 0.5);
  return { eye, ahead, up, right, lensRad, near, aspect, tanHalf };
}

/** Intersects the 4 frustum corner rays with the horizontal ground plane `y = 0`. Rays that miss return `null`. */
export function groundFootprint(cam, width = 1280, height = 720) {
  const b = cameraBasis(cam, width, height);
  const hit = (nx, ny) => {
    const dx = b.ahead[0] + b.right[0] * (nx * b.tanHalf * b.aspect) + b.up[0] * (ny * b.tanHalf);
    const dy = b.ahead[1] + b.right[1] * (nx * b.tanHalf * b.aspect) + b.up[1] * (ny * b.tanHalf);
    const dz = b.ahead[2] + b.right[2] * (nx * b.tanHalf * b.aspect) + b.up[2] * (ny * b.tanHalf);
    if (Math.abs(dy) < 1e-6) return null;
    const t = -b.eye[1] / dy;
    if (!Number.isFinite(t) || t < b.near) return null;
    return [r3(b.eye[0] + dx * t), 0, r3(b.eye[2] + dz * t)];
  };
  return {
    topLeft: hit(-1, 1),
    topRight: hit(1, 1),
    bottomRight: hit(1, -1),
    bottomLeft: hit(-1, -1),
  };
}

/** Transforms a world point into camera space `{ x, y, z }` where `z` is distance along `ahead`. */
function toCam(b, p) {
  const d = sub(p, b.eye);
  return [dot(d, b.right), dot(d, b.up), dot(d, b.ahead)];
}

/** Projects a camera-space point with `z > 0` to pixel coordinates `[sx, sy]`. */
function camToScreen(b, c, width, height) {
  const ndcX = c[0] / (c[2] * b.tanHalf * b.aspect);
  const ndcY = c[1] / (c[2] * b.tanHalf);
  return [(ndcX * 0.5 + 0.5) * width, (0.5 - ndcY * 0.5) * height];
}

/** Projects a single 3D world point to pixel `[x, y]`, or `null` if behind the near plane. */
export function projectPoint(cam, p, width, height) {
  const b = cam.tanHalf ? cam : cameraBasis(cam, width, height);
  const c = toCam(b, p);
  if (!(c[2] >= b.near)) return null;
  const [sx, sy] = camToScreen(b, c, width, height);
  if (!Number.isFinite(sx) || !Number.isFinite(sy)) return null;
  return [sx, sy];
}

/** Projects a 3D world line segment `[a, b]` to 2D pixel `[x0, y0, x1, y1]`, clipping against the camera near plane `z = near`. */
export function projectSegment(cam, p0, p1, width, height) {
  const b = cam.tanHalf ? cam : cameraBasis(cam, width, height);
  let c0 = toCam(b, p0), c1 = toCam(b, p1);
  if (c0[2] < b.near && c1[2] < b.near) return null;
  if (c0[2] < b.near) {
    const t = (b.near - c0[2]) / (c1[2] - c0[2]);
    c0 = [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, b.near];
  } else if (c1[2] < b.near) {
    const t = (b.near - c1[2]) / (c0[2] - c1[2]);
    c1 = [c1[0] + (c0[0] - c1[0]) * t, c1[1] + (c0[1] - c1[1]) * t, b.near];
  }
  const s0 = camToScreen(b, c0, width, height);
  const s1 = camToScreen(b, c1, width, height);
  if (!Number.isFinite(s0[0]) || !Number.isFinite(s0[1]) || !Number.isFinite(s1[0]) || !Number.isFinite(s1[1])) return null;
  return [s0[0], s0[1], s1[0], s1[1]];
}

const BOX_EDGES = [
  [0, 1], [1, 3], [3, 2], [2, 0],
  [4, 5], [5, 7], [7, 6], [6, 4],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

function boxCorners(lo, hi) {
  return [
    [lo[0], lo[1], lo[2]], [hi[0], lo[1], lo[2]], [lo[0], hi[1], lo[2]], [hi[0], hi[1], lo[2]],
    [lo[0], lo[1], hi[2]], [hi[0], lo[1], hi[2]], [lo[0], hi[1], hi[2]], [hi[0], hi[1], hi[2]],
  ];
}

/** Tests whether a world AABB `[lo, hi]` intersects the camera frustum and returns its clamped pixel `screenBox` `[x0, y0, x1, y1]` or `null`. */
export function boxScreenProjection(cam, bounds, width, height) {
  const b = cam.tanHalf ? cam : cameraBasis(cam, width, height);
  if (!Array.isArray(bounds) || bounds.length !== 2) return { inView: false, screenBox: null };
  const [lo, hi] = bounds;
  // Exact 5-plane frustum check matching `kit/plain/sight.blood` (`sight_of`), including near-plane clip.
  const mid = [(lo[0] + hi[0]) * 0.5, (lo[1] + hi[1]) * 0.5, (lo[2] + hi[2]) * 0.5];
  const half = [(hi[0] - lo[0]) * 0.5, (hi[1] - lo[1]) * 0.5, (hi[2] - lo[2]) * 0.5];
  const from = sub(mid, b.eye);
  const hx = b.tanHalf * b.aspect, hy = b.tanHalf;
  // Planes: inward normal n, offset off -> n . from + sum(|n_i| * half_i) + off >= 0
  const planes = [
    [b.ahead, -b.near],
    [[b.ahead[0] * hx + b.right[0], b.ahead[1] * hx + b.right[1], b.ahead[2] * hx + b.right[2]], 0],
    [[b.ahead[0] * hx - b.right[0], b.ahead[1] * hx - b.right[1], b.ahead[2] * hx - b.right[2]], 0],
    [[b.ahead[0] * hy + b.up[0], b.ahead[1] * hy + b.up[1], b.ahead[2] * hy + b.up[2]], 0],
    [[b.ahead[0] * hy - b.up[0], b.ahead[1] * hy - b.up[1], b.ahead[2] * hy - b.up[2]], 0],
  ];
  for (const [n, off] of planes) {
    const reach = Math.abs(n[0]) * half[0] + Math.abs(n[1]) * half[1] + Math.abs(n[2]) * half[2];
    if (dot(from, n) + reach + off < -1e-4) return { inView: false, screenBox: null };
  }
  const corners = boxCorners(lo, hi);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [i, j] of BOX_EDGES) {
    const seg = projectSegment(b, corners[i], corners[j], width, height);
    if (!seg) continue;
    minX = Math.min(minX, seg[0], seg[2]);
    minY = Math.min(minY, seg[1], seg[3]);
    maxX = Math.max(maxX, seg[0], seg[2]);
    maxY = Math.max(maxY, seg[1], seg[3]);
  }
  // If any corner of the near-plane viewport rectangle lies inside the AABB, include that screen corner.
  const nw = b.near * hx, nh = b.near * hy;
  for (const [nx, ny, sx, sy] of [[-1, 1, 0, 0], [1, 1, width, 0], [1, -1, width, height], [-1, -1, 0, height]]) {
    const px = b.eye[0] + b.ahead[0] * b.near + b.right[0] * (nx * nw) + b.up[0] * (ny * nh);
    const py = b.eye[1] + b.ahead[1] * b.near + b.right[1] * (nx * nw) + b.up[1] * (ny * nh);
    const pz = b.eye[2] + b.ahead[2] * b.near + b.right[2] * (nx * nw) + b.up[2] * (ny * nh);
    if (px >= lo[0] && px <= hi[0] && py >= lo[1] && py <= hi[1] && pz >= lo[2] && pz <= hi[2]) {
      minX = Math.min(minX, sx); minY = Math.min(minY, sy);
      maxX = Math.max(maxX, sx); maxY = Math.max(maxY, sy);
    }
  }
  if (!Number.isFinite(minX)) return { inView: false, screenBox: null };
  if (maxX < 0 || minX > width || maxY < 0 || minY > height) return { inView: false, screenBox: null };
  return {
    inView: true,
    screenBox: [
      Math.round(clamp(minX, 0, width)),
      Math.round(clamp(minY, 0, height)),
      Math.round(clamp(maxX, 0, width)),
      Math.round(clamp(maxY, 0, height)),
    ],
  };
}

/** Validates and enriches raw `orc_inspect` JSON with `camera.groundFootprint`, per-item `inView`/`screenBox`, and lamp `screenPos`. */
export function enrichInspect(raw, width, height) {
  if (!raw) return null;
  validateInspect(raw);
  const cam = { ...raw.camera, aspect: raw.camera.aspect || (height > 0 ? width / height : 16 / 9) };
  const b = cameraBasis(cam, width, height);
  const mapBounds = (item) => {
    const proj = boxScreenProjection(b, item.bounds, width, height);
    return { ...item, inView: item.seen ?? proj.inView, screenBox: proj.screenBox };
  };
  return {
    ...raw,
    camera: { ...cam, groundFootprint: groundFootprint(cam, width, height) },
    things: (raw.things ?? []).map(mapBounds),
    actors: (raw.actors ?? []).map(mapBounds),
    solids: (raw.solids ?? []).map(mapBounds),
    lamps: (raw.lamps ?? []).map((l) => {
      const pt = projectPoint(b, l.at, width, height);
      const inView = Boolean(pt && pt[0] >= 0 && pt[0] <= width && pt[1] >= 0 && pt[1] <= height);
      return { ...l, inView, screenPos: pt ? [Math.round(pt[0]), Math.round(pt[1])] : null };
    }),
  };
}

/** Builds a pure 2D draw list (segments, markers, legend) for `Stage.debugOverlay()` from enriched inspect data. */
export function buildDebugDrawList(inspect, modes, width, height) {
  const active = new Set(modes);
  const b = cameraBasis(inspect.camera, width, height);
  const segments = [], markers = [], legend = [];

  const pushBox = (bounds, color, lineWidth = 1.5, dash = []) => {
    if (!Array.isArray(bounds) || bounds.length !== 2) return;
    const corners = boxCorners(bounds[0], bounds[1]);
    for (const [i, j] of BOX_EDGES) {
      const seg = projectSegment(b, corners[i], corners[j], width, height);
      if (!seg) continue;
      if (Math.max(seg[0], seg[2]) < -width || Math.min(seg[0], seg[2]) > width * 2 || Math.max(seg[1], seg[3]) < -height || Math.min(seg[1], seg[3]) > height * 2) continue;
      segments.push({ x0: seg[0], y0: seg[1], x1: seg[2], y1: seg[3], color, width: lineWidth, dash });
    }
  };

  const pushRing = (center, radius, color, lineWidth = 1.5, dash = [], steps = 24) => {
    if (!(radius > 0 && Number.isFinite(radius))) return;
    let prev = [center[0] + radius, center[1], center[2]];
    for (let k = 1; k <= steps; k++) {
      const a = (k / steps) * Math.PI * 2;
      const next = [center[0] + Math.cos(a) * radius, center[1], center[2] + Math.sin(a) * radius];
      const seg = projectSegment(b, prev, next, width, height);
      if (seg) segments.push({ x0: seg[0], y0: seg[1], x1: seg[2], y1: seg[3], color, width: lineWidth, dash });
      prev = next;
    }
  };

  if (active.has('bounds')) {
    const things = inspect.things ?? [], actors = inspect.actors ?? [];
    for (const t of things) {
      const color = t.held ? '#ffd43b' : t.inView ? '#38d9a9' : '#868e96';
      pushBox(t.bounds, color, t.held ? 2 : 1.25, t.inView ? [] : [4, 4]);
    }
    for (const a of actors) {
      pushBox(a.bounds, '#4dabf7', 2, a.inView ? [] : [4, 4]);
      if (a.screenBox && actors.length <= 16) {
        markers.push({ x: a.screenBox[0] + 4, y: Math.max(14, a.screenBox[1] + 12), color: '#4dabf7', label: a.file, dot: false });
      }
    }
    legend.push({ color: '#38d9a9', text: `things (${things.length}${inspect.thingsTruncated ? `/${inspect.thingCount}` : ''})` });
    if (actors.length) legend.push({ color: '#4dabf7', text: `actors (${actors.length}${inspect.actorsTruncated ? `/${inspect.actorCount}` : ''})` });
  }

  if (active.has('solids')) {
    const solids = inspect.solids ?? [];
    for (const s of solids) pushBox(s.bounds, '#da77f2', 1.5, []);
    legend.push({ color: '#da77f2', text: `solids (${solids.length}${inspect.solidsTruncated ? `/${inspect.solidCount}` : ''})` });
  }

  if (active.has('rays')) {
    const RAY_HIT = '#51cf66', RAY_MISS = '#ff4d6d', RAY_NORMAL = '#ffffff', RAY_NORMAL_LEN = 0.3;
    const isV3 = (v) => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
    const pushSeg = (p0, p1, color, lineWidth = 2, dash = []) => {
      const seg = projectSegment(b, p0, p1, width, height);
      if (seg) segments.push({ x0: seg[0], y0: seg[1], x1: seg[2], y1: seg[3], color, width: lineWidth, dash });
    };
    const rays = inspect.rays ?? [];
    const rayCount = inspect.rayCount ?? rays.length;
    let hits = 0;
    for (const r of rays) {
      if (!isV3(r.from) || !isV3(r.to)) continue;
      const from = r.from, to = r.to, end = isV3(r.end) ? r.end : to;
      if (r.met) {
        hits += 1;
        pushSeg(from, to, RAY_HIT, 2, []);
        const along = sub(to, from), rest = sub(end, from);
        if (dot(rest, rest) > dot(along, along) + 1e-8) pushSeg(to, end, RAY_MISS, 2, [6, 4]);
        const pt = projectPoint(b, to, width, height);
        if (pt) markers.push({ x: pt[0], y: pt[1], color: RAY_NORMAL, label: null, dot: true });
        if (isV3(r.normal)) {
          const nl = Math.hypot(r.normal[0], r.normal[1], r.normal[2]);
          if (nl > 1e-8) {
            const s = RAY_NORMAL_LEN / nl;
            pushSeg(to, [to[0] + r.normal[0] * s, to[1] + r.normal[1] * s, to[2] + r.normal[2] * s], RAY_NORMAL, 2, []);
          }
        }
      } else if (Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) < 1e-8) {
        const pt = projectPoint(b, from, width, height);
        if (pt) markers.push({ x: pt[0], y: pt[1], color: RAY_MISS, label: null, dot: true });
      } else {
        pushSeg(from, to, RAY_MISS, 2, [6, 4]);
      }
    }
    legend.push({ color: RAY_HIT, text: `rays (${rays.length}${rayCount !== rays.length ? `/${rayCount}` : ''})` });
    legend.push({ color: RAY_NORMAL, text: `hits (${hits})` });
  }

  if (active.has('lights')) {
    const lamps = inspect.lamps ?? [];
    let shownSelected = 0, shadows = 0, shownRejected = 0;
    for (const l of lamps) {
      const hasShadow = l.selected && l.shadowSlot !== null && l.shadowSlot !== undefined;
      if (l.selected) shownSelected += 1; else shownRejected += 1;
      if (hasShadow) shadows += 1;
      const color = hasShadow ? '#00e5ff' : l.selected ? '#ffd43b' : '#ff4d6d';
      const dash = l.selected ? [] : [6, 4];
      pushRing(l.at, l.reach, color, hasShadow ? 2 : 1.4, dash);
      // 3D axis cross at lamp origin for clear spatial depth.
      const r = Math.min(0.35, Math.max(0.08, l.reach * 0.06));
      for (const axis of [[r, 0, 0], [0, r, 0], [0, 0, r]]) {
        const seg = projectSegment(b, [l.at[0] - axis[0], l.at[1] - axis[1], l.at[2] - axis[2]], [l.at[0] + axis[0], l.at[1] + axis[1], l.at[2] + axis[2]], width, height);
        if (seg) segments.push({ x0: seg[0], y0: seg[1], x1: seg[2], y1: seg[3], color, width: 2, dash: [] });
      }
      const pt = projectPoint(b, l.at, width, height);
      if (pt && pt[0] >= -20 && pt[0] <= width + 20 && pt[1] >= -20 && pt[1] <= height + 20) {
        const tag = hasShadow ? `S${l.shadowSlot}` : l.selected && l.casts ? 'no-slot' : l.selected ? `${l.reach.toFixed(1)}m` : 'cap';
        markers.push({ x: pt[0], y: pt[1], color, label: tag, dot: true });
      }
    }
    const totalLights = inspect.lampCount ?? lamps.length;
    const totalSelected = inspect.selectedLampCount ?? shownSelected;
    const totalRejected = Math.max(0, totalLights - totalSelected);
    legend.push({ color: '#00e5ff', text: `shadow lights (${shadows})` });
    legend.push({ color: '#ffd43b', text: `active lights (${totalSelected}/${totalLights})` });
    if (totalRejected > 0) {
      const shownNote = inspect.lampsTruncated ? `, showing ${shownRejected}` : '';
      legend.push({ color: '#ff4d6d', text: `rejected lights (${totalRejected}${shownNote})` });
    }
  }

  return { width, height, modes: [...active], segments, markers, legend };
}

/** One-line plain summary for `orc see --inspect` text output using full uncapped totals and marking truncation. */
export function formatInspectLine(inspect, drawStats = null) {
  const thingTotal = inspect.thingCount ?? 0;
  const seenThings = inspect.seenThingCount ?? drawStats?.things?.seen ?? (inspect.things ?? []).filter((t) => t.inView).length;
  const lampTotal = inspect.lampCount ?? 0;
  const selLights = inspect.selectedLampCount ?? drawStats?.lights?.selected ?? (inspect.lamps ?? []).filter((l) => l.selected).length;
  const rejLights = Math.max(0, lampTotal - selLights);
  const shadLights = (inspect.lamps ?? []).filter((l) => l.selected && l.shadowSlot !== null && l.shadowSlot !== undefined).length;
  const top = (inspect.topTriangles ?? []).slice(0, 3).map((b) => `${b.name} (${b.triangles})`).join(', ');
  const tTrunc = inspect.thingsTruncated ? `, showing ${(inspect.things ?? []).length}` : '';
  const aTrunc = inspect.actorsTruncated ? ` (showing ${(inspect.actors ?? []).length})` : '';
  const lTrunc = inspect.lampsTruncated ? `, showing ${(inspect.lamps ?? []).length}` : '';
  const sTrunc = inspect.solidsTruncated ? ` (showing ${(inspect.solids ?? []).length})` : '';
  const rayTotal = inspect.rayCount;
  const rTrunc = inspect.raysTruncated ? ` (showing ${(inspect.rays ?? []).length})` : '';
  const rays = rayTotal === undefined ? '' : `, ${rayTotal} rays${rTrunc}`;
  return `inspect: ${thingTotal} things (${seenThings} in view${tTrunc}), ${inspect.actorCount ?? 0} actors${aTrunc}, ${selLights}/${lampTotal} lights (${shadLights} shadows${rejLights ? `, ${rejLights} rejected` : ''}${lTrunc}), ${inspect.solidCount ?? 0} solids${sTrunc}${rays}${top ? `; top triangles: ${top}` : ''}`;
}
