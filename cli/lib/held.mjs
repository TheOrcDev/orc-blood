// What a figure holds or wears: read from the drawing commands, without a word from the game. Something in a hand keeps its place by one joint to the millimetre
// while that joint tilts, and nothing else does. So it takes two looks with another pose between them; until then nothing is said.
import { CREW } from './seen.mjs';

/** So near to the figure's box lies the origin of what it holds, in metres. */
const NEAR = 1;
/** So far off may it be by that joint: metres, and shares of its size. */
const SAME = 0.005, TURNED = 0.01;
/** So far must the joint have tilted between the two looks: the sine of 3 degrees. Who rides on a lift or turns with a cart doesn't tilt, and the crate beside them isn't held. */
const TILT = 0.052;
/** So many places by a joint are kept of each thing. */
const KEPT = 24;

const floats = (b) => new Float32Array(b.buffer, b.byteOffset, b.byteLength >> 2);
/** Three rows of four, turned back. Null when it is flat. */
export function undone([a, b, c, x, d, e, f, y, g, h, i, z]) {
  const p = e * i - f * h, q = f * g - d * i, r = d * h - e * g, all = a * p + b * q + c * r;
  if (!(Math.abs(all) > 1e-18)) return null;
  const m = [p, c * h - b * i, b * f - c * e, q, a * i - c * g, c * d - a * f, r, b * g - a * h, a * e - b * d].map((n) => n / all);
  return [0, 3, 6].flatMap((k) => [m[k], m[k + 1], m[k + 2], -(m[k] * x + m[k + 1] * y + m[k + 2] * z)]);
}
const times = (a, b) => [0, 4, 8].flatMap((r) => [0, 1, 2, 3].map((k) => a[r] * b[k] + a[r + 1] * b[4 + k] + a[r + 2] * b[8 + k] + (k === 3 ? a[r + 3] : 0)));
/** Where the sky is for this joint. */
const sky = (m) => { const l = Math.hypot(m[4], m[5], m[6]) || 1; return [m[4] / l, m[5] / l, m[6] / l]; };
const tilted = (a, b) => Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]) > TILT || a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < 0;

/** How many joints this skin is tied to. */
function jointsOf(skin) {
  const v = new DataView(skin.buffer, skin.byteOffset, skin.byteLength);
  let n = 0;
  for (let i = 0; i + 12 <= skin.byteLength; i += 12) for (let k = 0; k < 4; k++) if (v.getUint16(i + 4 + k * 2, true)) n = Math.max(n, v.getUint8(i + k) + 1);
  return n;
}

/** Who holds what in this picture: Map from the `k` of a thing to the `k` of the figure. `things` are those of picture(), `kept` is a Map that stays from look to look. */
export function held(reader, things, kept) {
  const out = new Map(), joints = reader.buffers.get(CREW + 1);
  if (!joints) return out;
  const rows = floats(joints), figures = things.flatMap((t) => t.parts.filter((one) => one.draw.crew).map((one) => ({ k: t.k, ...one.draw.crew })));
  const many = new Map();
  for (const { skin } of figures) if (!many.has(skin)) { const b = reader.buffers.get(skin); many.set(skin, b ? jointsOf(b) : 0); }
  for (const t of things) {
    const one = t.parts[0], r = one?.rows;
    if (!r || one.draw.body) continue;
    for (const f of figures) {
      if (out.has(t.k) || [3, 7, 11].some((at, i) => r[at] < f.lo[i] - NEAR || r[at] > f.hi[i] + NEAR)) continue;
      const key = `${one.draw.corners} ${one.draw.from} ${f.skin}`, by = kept.get(key) ?? [];
      kept.set(key, by);
      for (let j = 0; j < many.get(f.skin); j++) {
        const joint = rows.subarray((f.first + j) * 12, (f.first + j + 1) * 12), up = sky(joint), was = by[j] ??= [];
        let known = false, sure = false;
        for (const one of was) {
          const here = times(joint, one.place);
          if (!here.every((x, i) => Math.abs(x - r[i]) < (i % 4 === 3 ? SAME : TURNED * Math.max(0.1, Math.hypot(r[i % 4], r[4 + i % 4], r[8 + i % 4]))))) continue;
          known = true;
          // proved once, it holds as long as it keeps that place
          if (one.proved ||= tilted(one.up, up)) { sure = true; break; }
        }
        if (sure) { out.set(t.k, f.k); break; }
        const back = known ? null : undone(joint);
        if (back) { was.push({ place: times(back, r), up, proved: false }); if (was.length > KEPT) was.splice(Math.max(0, was.findIndex((x) => !x.proved)), 1); }
      }
    }
  }
  return out;
}
