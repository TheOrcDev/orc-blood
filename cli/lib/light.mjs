// How light a point of the picture is, worked out from the game's own drawing commands: sun, sky, lamps, haze, exposure and the tone curve, by the sums of
// kit/plain (thing.wgsl, air.wgsl, spot.wgsl, finish.wgsl) and packages/sun (light.wgsl). Left out is what only a graphics card has: shadows, relief, gloss,
// pictures on a surface and glow. So it is a guess with a known error, and never more than that.
import { CORNER_BYTES, FRAME } from './seen.mjs';

/** The buffer with sun and sky (plain.blood), and where in it and in the frame, in numbers, stands what is needed here. */
export const SUN = 900;
export const IN_SUN = { to: 0, light: 4, up: 8, down: 12, toward: 16, far: 20, side: 24, cool: 32, warm: 36 };
export const IN_LIGHT = { up: 20, ahead: 24, sun: 28, sunColor: 32, sky: 36, more: 44, tone: 48, nebula: 52, lamps: 68, painted: 348, cones: 428, soft: 492 };

const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
/** How light a colour of the screen is to the eye, 0 to 100 (the L of Lab). `c`: linear red, green, blue. */
export function lightness(c) {
  const y = 0.2126 * clamp(c[0]) + 0.7152 * clamp(c[1]) + 0.0722 * clamp(c[2]);
  return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y;
}
function tone(c, vivid) {
  const bend = (v, top, bent) => { const over = top - bent, white = 1 - Math.exp(-0.16 * over * over / (over + 4)); return v.map((x) => x * bent / top * (1 - white) + bent * white); };
  const first = Math.max(...c), knee = 0.76, a = first <= knee ? c : bend(c, first, 1 - (1 - knee) * Math.exp((knee - first) / (1 - knee)));
  if (vivid <= 0) return a;
  const least = Math.min(...c), toe = least < 0.08 ? least - 6.25 * least * least : 0.04, low = c.map((x) => x - toe), top = Math.max(...low), d = 1 - knee, b = top < knee ? low : bend(low, top, 1 - d * d / (top + d - knee));
  return a.map((x, i) => x + (b[i] - x) * vivid);
}

/** The light of the last picture, or null where no picture said it. */
export function lightOf(reader) {
  const bytes = reader.buffers.get(FRAME), sunny = reader.buffers.get(SUN), I = IN_LIGHT, S = IN_SUN;
  if (!bytes || !sunny || bytes.length < (I.soft + 64) * 4 || sunny.length < (S.warm + 4) * 4) return null;
  const f = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length >> 2), s = new Float32Array(sunny.buffer, sunny.byteOffset, sunny.length >> 2), three = (a, k) => [a[k], a[k + 1], a[k + 2]];
  const sky = three(f, I.sky), bright = 0.3 * sky[0] + 0.5 * sky[1] + 0.2 * sky[2], cool = sky.map((x) => Math.min(1 + (x / Math.max(bright, 0.004) - 1) * 0.62, 1.9));
  const to = three(s, S.to), flat = Math.hypot(to[0], to[2]) || 1, lamps = [];
  for (let i = 0; i < Math.min(f[I.nebula + 3], 16); i++) lamps.push({ at: three(f, I.lamps + i * 8), reach: f[I.lamps + i * 8 + 3], light: three(f, I.lamps + i * 8 + 4), size: f[I.lamps + i * 8 + 7], aim: three(f, I.cones + i * 4), outer: f[I.cones + i * 4 + 3], inner: f[I.soft + i * 4] });
  return { to, sun: three(s, S.light), up: three(s, S.up), down: three(s, S.down), toward: three(s, S.toward), far: three(s, S.far), side: three(s, S.side), flat: [to[0] / flat, to[2] / flat], cool, lamps,
    haze: f[I.more + 1], mist: f[I.ahead + 3], mistAt: f[I.sun + 3], mistThins: f[I.sunColor + 3], air: [three(s, S.cool), three(s, S.warm), s[S.warm + 3]], painted: f[I.painted] > 0, exposure: f[I.tone], vivid: f[I.up + 3], ahead: three(f, I.ahead) };
}

/** What comes back to the eye from a matt surface: linear, before the exposure. `place` from the eye, `n` its normal, `paint` its colour. `sunny`: how much of the sun and the lamps gets there. */
export function seenFrom(light, place, n, paint, sunny = 1, lampy = 1) {
  const { to, up, down, toward, far, side, flat, cool } = light, s = n[0] * flat[0] + n[2] * flat[1], ny = n[1] * n[1], across = Math.max(1 - ny - s * s, 0), face = Math.max(n[0] * to[0] + n[1] * to[1] + n[2] * to[2], 0);
  const given = [0, 0, 0];
  for (const l of light.lamps) {
    const x = l.at[0] - place[0], y = l.at[1] - place[1], z = l.at[2] - place[2], d2 = x * x + y * y + z * z;
    if (d2 >= l.reach * l.reach) continue;
    const d = Math.max(Math.sqrt(d2), 0.001), along = (x * n[0] + y * n[1] + z * n[2]) / d;
    if (along <= 0) continue;
    let weight = 1;
    // one without a direction shines all round: a game without cones of light says nothing of them
    if (l.outer > -1.5 && (l.aim[0] || l.aim[1] || l.aim[2])) { const c = -(x * l.aim[0] + y * l.aim[1] + z * l.aim[2]) / d, t = clamp((c - l.outer) / Math.max(l.inner - l.outer, 1e-4)); weight = t * t * (3 - 2 * t); }
    const left = clamp(1 - (d / l.reach) ** 4), much = weight * left * left / (d2 + l.size * l.size + 0.15) * along / Math.PI * lampy;
    for (let i = 0; i < 3; i++) given[i] += l.light[i] * much;
  }
  const even = 0.33 * (given[0] + given[1] + given[2]), mixed = given.map((g) => g + (even - g) * 0.42), less = 1 + Math.max(...mixed) / 0.34;
  return paint.map((c, i) => {
    const around = (n[1] > 0 ? up : down)[i] * ny + (s > 0 ? toward : far)[i] * s * s + side[i] * across;
    return c * (0.96 * around * cool[i] + light.sun[i] * face * sunny / Math.PI + mixed[i] / less) + 0.02 * around;
  });
}
/** The same through the air between, as the screen shows it. */
export function onScreen(light, place, c, edge = 1) {
  const long = Math.hypot(...place), far = long * light.haze;
  let mist = 0;
  if (light.mist > 0) { const rise = Math.abs(place[1]) * light.mistThins, low = Math.exp(Math.min((light.mistAt - Math.min(place[1], 0)) * light.mistThins, 3)); mist = Math.min(light.mist * low * (rise < 0.001 ? 1 : (1 - Math.exp(-rise)) / rise) * long, 20); }
  const much = 1 - Math.exp(-far * far - mist), [cold, warm, narrow] = light.air, glow = clamp(Math.max((place[0] * light.to[0] + place[1] * light.to[1] + place[2] * light.to[2]) / (long || 1), 0) ** narrow);
  return tone(c.map((x, i) => Math.max((x + (cold[i] + (warm[i] - cold[i]) * glow - x) * much) * light.exposure * edge, 0)), light.vivid).map((x) => clamp(x));
}

const CORNER = CORNER_BYTES / 4, LINEAR = Array.from({ length: 256 }, (_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
/** What one sees at a point of the picture of names: { place, n, paint, glow }, from the eye, or null where there is nothing. */
export function surfaceAt(reader, pic, p, near = pic.near[p], one = pic.parts[pic.part[p]], k = pic.from[p]) {
  if (!one || !near) return null;
  const { v } = pic, x = (p % v.wide + 0.5 - v.wide / 2) / v.fx / near, y = (v.high / 2 - (Math.floor(p / v.wide) + 0.5)) / v.fx / near, place = [0, 1, 2].map((i) => v.right[i] * x + v.up[i] * y + v.ahead[i] / near);
  const faces = one.faces ??= new Map();
  let face = faces.get(k);
  if (!face) {
    const { corners, indices } = reader.mesh(one.draw), r = one.rows, at = [0, 1, 2].map((i) => (indices[k + i] + one.draw.base) * CORNER);
    const [a, b, c] = at.map((o) => [0, 4, 8].map((i) => r[i] * corners[o] + r[i + 1] * corners[o + 1] + r[i + 2] * corners[o + 2])), e = b.map((q, i) => q - a[i]), g = c.map((q, i) => q - a[i]);
    const n = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]], long = Math.hypot(...n) || 1, own = one.look ?? [1, 1, 1, 0], plain = corners[at[0] + 11] < 0;
    const paint = [0, 1, 2].map((i) => at.reduce((sum, o) => sum + corners[o + 8 + i], 0) / 3 * own[i]), shine = [0, 1, 2].map((i) => at.reduce((sum, o) => sum + Math.max(corners[o + 12 + i], 0), 0) / 3);
    const uv = at.map((o) => [corners[o + 6], corners[o + 7]]), world = [a, b, c].map((q) => [q[0] + r[3], q[1] + r[7], q[2] + r[11]]);
    faces.set(k, face = { world, uv, area: n, sq: long * long, n: n.map((q) => q / long), paint, glow: plain ? paint.map((q) => q * Math.max(own[3], 0)) : shine.map((q, i) => (corners[at[0] + 12] < 0 ? 0 : q * own[i] * 4 * Math.max(1 + own[3], 0))) });
  }
  // either side of a leaf or a cloth is lit as the one that is seen
  const back = face.n[0] * place[0] + face.n[1] * place[1] + face.n[2] * place[2] > 0;
  // where in its pictures the point lies
  const spread = (i, j) => { const e = face.world[i].map((q, o) => q - place[o]), g = face.world[j].map((q, o) => q - place[o]); return ((e[1] * g[2] - e[2] * g[1]) * face.area[0] + (e[2] * g[0] - e[0] * g[2]) * face.area[1] + (e[0] * g[1] - e[1] * g[0]) * face.area[2]) / (face.sq || 1); };
  const s0 = spread(1, 2), s1 = spread(2, 0), u = s0 * face.uv[0][0] + s1 * face.uv[1][0] + (1 - s0 - s1) * face.uv[2][0], w = s0 * face.uv[0][1] + s1 * face.uv[1][1] + (1 - s0 - s1) * face.uv[2][1];
  const [colour, , like, shine] = (reader.surfaces.get(one.draw.surface) ?? []).map((id) => reader.textures.get(id)), dot = (of) => { if (!of) return null; const o = (Math.min(of.high - 1, Math.floor((w - Math.floor(w)) * of.high)) * of.wide + Math.min(of.wide - 1, Math.floor((u - Math.floor(u)) * of.wide))) * 4; return [of.dots[o], of.dots[o + 1], of.dots[o + 2]]; };
  const c = dot(colour), g = dot(shine), l = dot(like);
  // a picture gets a little darker towards its corners (finish.wgsl)
  const off = ((p % v.wide + 0.5) / v.wide - 0.5) ** 2 + ((Math.floor(p / v.wide) + 0.5) / v.high - 0.5) ** 2;
  return { edge: 1 - 0.45 * off, place, n: back ? face.n.map((q) => -q) : face.n, paint: c ? face.paint.map((q, i) => q * LINEAR[c[i]]) : face.paint, glow: g ? face.glow.map((q, i) => q * LINEAR[g[i]]) : face.glow, open: l ? l[0] / 255 : 1 };
}
/** How light the picture is there, 0 to 100, as far as its commands say it. */
export function lightAt(light, s, lampy = 1, sunny = 1) { return lightness(onScreen(light, s.place, seenFrom(light, s.place, s.n, s.paint, sunny, lampy).map((c, i) => c + s.glow[i]), s.edge)); }
/** The colour of the screen there, in the eye's own measure (Lab): two colours that are 5 apart can be told from each other. */
export function labOf(c) {
  const f = (x) => (x > 0.008856 ? Math.cbrt(x) : 7.787 * x + 16 / 116), x = f((0.4124 * c[0] + 0.3576 * c[1] + 0.1805 * c[2]) / 0.95047), y = f(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]), z = f((0.0193 * c[0] + 0.1192 * c[1] + 0.9505 * c[2]) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const shown = (light, s, sunny) => labOf(onScreen(light, s.place, seenFrom(light, s.place, s.n, s.paint, sunny).map((c, i) => c + s.glow[i]), s.edge));
/** At each point of these things what is seen there, and what would be seen without them: [front, behind], in Lab. `behind` is null where there is only the sky. */
export function against(reader, pic, light, ks, sunny = 1) {
  const all = [];
  for (let p = 0; p < pic.who.length; p++) {
    if (!ks.has(pic.who[p])) continue;
    const a = surfaceAt(reader, pic, p), b = surfaceAt(reader, pic, p, pic.back.near[p], pic.parts[pic.back.part[p]], pic.back.from[p]);
    if (a) all.push([shown(light, a, sunny), b && shown(light, b, sunny)]);
  }
  return all;
}
