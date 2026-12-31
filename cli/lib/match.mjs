// orc see --match: how far the mood of the game's picture is from a target picture, in numbers, and which setting most likely moves it.
// It compares light and colour by areas, never what is where: the two pictures show different things. Colours are CIE L*a*b* (D65).
import { MAX_PNG_BYTES, MAX_PNG_DIM, MAX_PNG_PIXELS, validatePngBuffer } from './compare.mjs';

/** So many points of each picture are looked at, whatever its size and shape. */
export const POINTS = 320 * 180;
const big = (label, w, h) => (!w || !h || w > MAX_PNG_DIM || h > MAX_PNG_DIM || w * h > MAX_PNG_PIXELS ? { error: `${label} has a size that orc doesn't open (${w} x ${h}; at most ${MAX_PNG_DIM} a side and ${Math.round(MAX_PNG_PIXELS / 1e6)} million points)` } : null);
/** What kind of picture the bytes are, and how large, read from their head alone: { type, width, height } or { error }. */
export function pictureKind(bytes, label = 'the target') {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), text = (from, to) => b.toString('latin1', from, to);
  if (b.length > MAX_PNG_BYTES) return { error: `${label} is too large (${(b.length / 1e6).toFixed(1)} MB; at most ${Math.round(MAX_PNG_BYTES / 1e6)} MB)` };
  if (b.length > 8 && text(1, 4) === 'PNG') { const h = validatePngBuffer(b, label); return h.error ? h : { type: 'image/png', ...h }; }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    for (let at = 2; at + 9 < b.length;) {
      if (b[at] !== 0xff) break;
      const m = b[at + 1];
      if (m === 0xff) { at += 1; continue; }
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) { const height = b.readUInt16BE(at + 5), width = b.readUInt16BE(at + 7); return big(label, width, height) ?? { type: 'image/jpeg', width, height }; }
      at += m === 1 || (m >= 0xd0 && m <= 0xd7) ? 2 : 2 + b.readUInt16BE(at + 2);
    }
    return { error: `${label} is a damaged JPEG: it doesn't say how large it is` };
  }
  if (b.length > 12 && text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') {
    const kind = text(12, 16);
    const [width, height] = kind === 'VP8X' && b.length >= 30 ? [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1]
      : kind === 'VP8L' && b.length >= 25 && b[20] === 0x2f ? [(b.readUInt32LE(21) & 0x3fff) + 1, ((b.readUInt32LE(21) >>> 14) & 0x3fff) + 1]
        : kind === 'VP8 ' && b.length >= 30 && b.readUIntBE(23, 3) === 0x9d012a ? [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff] : [];
    if (width === undefined) return { error: `${label} is a damaged WebP: it doesn't say how large it is` };
    return big(label, width, height) ?? { type: 'image/webp', width, height };
  }
  if ((b.length > 12 && text(4, 8) === 'ftyp') || (b.length > 4 && b.readUInt32BE(0) === 0x1a45dfa3)) return { error: `${label} is a film or a kind of picture that orc doesn't read`, film: true };
  return { error: `${label} is no picture that orc reads` };
}

const LIGHT = Float64Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const bend = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (t * 24389 / 27 + 16) / 116);
/** L* 0 black to 100 white, a* and b*, from sRGB. */
export function lab(r, g, b) {
  const [R, G, B] = [LIGHT[r], LIGHT[g], LIGHT[b]];
  const x = bend((0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047), y = bend(0.2126729 * R + 0.7151522 * G + 0.072175 * B), z = bend((0.0193339 * R + 0.119192 * G + 0.9503041 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
/** How much light a brightness L* is, 0 to 1. */
const lightOf = (l) => (l > 8 ? ((l + 16) / 116) ** 3 : l * 27 / 24389);
const brightOf = (y) => 116 * bend(y) - 16;
/** From blue (below 0) to orange, and from green (below 0) to pink: the two ways that a mood leans, a quarter turn apart. */
const [WARM, TINT] = [65, -25].map((d) => [Math.cos(d * Math.PI / 180), Math.sin(d * Math.PI / 180)]);

/** Black bars above and below or at both sides, as films have them: how many rows and columns to leave out, [top, bottom, left, right]. */
function bars(p, w, h) {
  const flat = (n, at) => { let lo = 255, hi = 0; for (let i = 0; i < n; i++) { const o = at(i) * 4; for (let c = 0; c < 3; c++) { lo = Math.min(lo, p[o + c]); hi = Math.max(hi, p[o + c]); } } return hi <= 26 && hi - lo <= 12; };
  const run = (most, is) => { let n = 0; while (n < most && is(n)) n++; return n; };
  const pair = (a, b, all) => (Math.min(a, b) >= all * 0.02 && Math.abs(a - b) <= all * 0.03 && a + b < all * 0.6 ? [a, b] : [0, 0]);
  const rows = pair(run(h, (n) => flat(w, (i) => n * w + i)), run(h, (n) => flat(w, (i) => (h - 1 - n) * w + i)), h);
  return [...rows, ...pair(run(w, (n) => flat(h, (i) => i * w + n)), run(w, (n) => flat(h, (i) => i * w + w - 1 - n)), w)];
}

/** Which points are sky: 1 for each. It knows no sky. It finds what is smooth, joined to the top edge and nearly one colour from point to point, above the ground. */
function skyOf(L, A, B, w, h, ground) {
  if (ground < h * 0.05) return { is: new Uint8Array(w * h), share: 0 };
  const n = w * h, none = { is: new Uint8Array(n), share: 0 }, soft = [L, A, B].map((v) => {
    const o = new Float32Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, m = 0; for (let j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(w - 1, x + 1); i++) { s += v[j * w + i]; m++; } o[y * w + x] = s / m; }
    return o;
  });
  const apart = (p, q) => Math.hypot(soft[0][p] - soft[0][q], soft[1][p] - soft[1][q], soft[2][p] - soft[2][q]);
  const smooth = (p) => Math.hypot(L[p] - soft[0][p], A[p] - soft[1][p], B[p] - soft[2][p]) < 3;
  // Trees may cover more of the top edge than the sky does, and the sky is nearly always the brighter of the two.
  const edge = Array.from({ length: w }, (_, x) => x).sort((a, b) => soft[0][a] - soft[0][b]), top = edge[Math.floor(w * 0.75)];
  // A dark top may be a night sky, a ceiling, a wood or a floor seen from above: nobody can tell, so there is no sky then.
  if (soft[0][top] < 25) return none;
  const is = new Uint8Array(n), next = edge.filter((x) => apart(x, top) < 25 && smooth(x));
  for (const x of next) is[x] = 1;
  while (next.length) {
    const p = next.pop(), x = p % w;
    for (const q of [p + w, p - w, x ? p - 1 : -1, x < w - 1 ? p + 1 : -1]) if (q >= 0 && q < ground * w && !is[q] && smooth(q) && apart(p, q) < 4 && apart(q, top) < 50 && soft[0][q] > soft[0][top] - 14) { is[q] = 1; next.push(q); }
  }
  // Birds, stars and the edges of clouds are holes in it, single points in a wood are none of it: each goes by most of those around.
  const all = Uint8Array.from(is, (_, p) => { const x = p % w, y = Math.floor(p / w); if (y >= ground) return 0; let s = 0, m = 0; for (let j = Math.max(0, y - 3); j <= Math.min(ground - 1, y + 3); j++) for (let i = Math.max(0, x - 3); i <= Math.min(w - 1, x + 3); i++) { s += is[j * w + i]; m++; } return s * 2 > m ? 1 : 0; });
  const share = all.reduce((a, b) => a + b, 0) / n;
  return share < 0.04 ? none : { is: all, share };
}

const sorted = (v) => Float64Array.from(v).sort();
const part = (s, q) => (s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0);
const r1 = (x) => Math.round(x * 10) / 10 + 0;

/** Where the horizon is in the game's own picture, 0 its top edge and 1 its bottom: no sky lies below it, and none at all in a view from above. */
export function horizonOf({ ahead: [x, y, z], lens }) {
  const at = 0.5 + 0.5 * (y / Math.max(1e-6, Math.hypot(x, z))) / Math.tan(lens * Math.PI / 360);
  return Math.min(1, Math.max(0, at + 0.02));
}

/** The mood of a picture in numbers. `p`: four bytes a point. `horizon`: no sky below it. */
export function measure(p, width, height, { horizon = 1 } = {}) {
  const [top, bottom, left, right] = bars(p, width, height), w = width - left - right, h = height - top - bottom, n = w * h;
  const L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n), rgb = new Uint32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = ((y + top) * width + x + left) * 4, i = y * w + x; [L[i], A[i], B[i]] = lab(p[o], p[o + 1], p[o + 2]); rgb[i] = o; }
  const ground = Math.floor(h * 0.7), sky = skyOf(L, A, B, w, h, Math.min(ground, Math.floor(h * horizon))), band = Math.max(4, Math.round(h * 0.14));
  const ends = Int32Array.from({ length: w }, (_, x) => { for (let y = ground - 1; y >= 0; y--) if (sky.is[y * w + x]) return y + 1; return 0; });
  const list = { whole: [], sky: [], land: [], middle: [], ground: [], far: [] };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, up = sky.is[i];
    list.whole.push(i);
    (up ? list.sky : list.land).push(i);
    if (up) continue;
    (y >= ground ? list.ground : list.middle).push(i);
    if (sky.share ? ends[x] > 0 && y >= ends[x] && y < Math.min(ground, ends[x] + band) : y > h * 0.3 && y < h * 0.6 && x > w * 0.25 && x < w * 0.75) list.far.push(i);
  }
  const mean = (v, of) => { let s = 0; for (const i of v) s += of(i); return v.length ? s / v.length : 0; };
  const way = ([a, b]) => (i) => A[i] * a + B[i] * b;
  /** How much brightness changes within small squares: haze takes it away. */
  const clear = (v) => {
    const cells = new Map(), row = Math.ceil(w / 9);
    for (const i of v) { const k = Math.floor(Math.floor(i / w) / 9) * row + Math.floor((i % w) / 9); const c = cells.get(k) ?? [0, 0, 0]; c[0]++; c[1] += L[i]; c[2] += L[i] * L[i]; cells.set(k, c); }
    const all = [...cells.values()].filter((c) => c[0] >= 40).map(([m, s, q]) => Math.sqrt(Math.max(0, q / m - (s / m) ** 2)));
    return all.length ? all.reduce((x, y) => x + y, 0) / all.length : 0;
  };
  const area = (v) => {
    if (v.length < n * 0.015) return null;
    const s = sorted(v.map((i) => L[i])), a = mean(v, (i) => A[i]), b = mean(v, (i) => B[i]);
    return {
      share: v.length / n, light: part(s, 0.5), dark: part(s, 0.05), bright: part(s, 0.95), steps: [0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.95].map((q) => part(s, q)),
      warmth: mean(v, way(WARM)), tint: mean(v, way(TINT)), colour: mean(v, (i) => Math.hypot(A[i], B[i])), spread: Math.sqrt(mean(v, (i) => (A[i] - a) ** 2 + (B[i] - b) ** 2)), clarity: clear(v),
      // light itself is averaged, not its bent number on the screen
      rgb: [0, 1, 2].map((c) => mean(v, (i) => LIGHT[p[rgb[i] + c]])),
    };
  };
  const out = Object.fromEntries(Object.entries(list).map(([k, v]) => [k, area(v)])), land = out.land ?? out.whole, from = out.land ? list.land : list.whole;
  out.land = land;
  // What the light falls on and what lies in the shade: the brightest and the darkest third of the land, without what is burnt out or black.
  const cut = sorted(from.map((i) => L[i])), low = part(cut, 0.33), high = part(cut, 0.67);
  out.lit = area(from.filter((i) => L[i] >= high && L[i] < 98)) ?? land;
  out.shade = area(from.filter((i) => L[i] <= low && L[i] > 1)) ?? land;
  if (sky.share) { const rows = list.sky, split = (at) => rows.filter((i) => { const x = i % w, y = Math.floor(i / w); return at(y / ends[x]); }); out.high = area(split((t) => t < 0.4)) ?? out.sky; out.low = area(split((t) => t > 0.7)) ?? out.sky; }
  return { areas: out, bars: Boolean(top || left), shape: [w, h], edges: [top, left], where: list };
}

/** How far apart two scenes of one mood mostly are, for each number: measured on our own games' pictures, each from several cameras. */
export const SPAN = { light: 7, shadows: 8, lights: 7, litWarmth: 8, shadeWarmth: 8, tint: 4, colour: 5, spread: 4, skyLight: 8, skyWarmth: 8, skyTint: 6, skyColour: 8, height: 14, far: 5 };

const hex = (light) => `0x${light.map((c) => { const v = Math.min(1, Math.max(0, c)); return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)).toString(16).padStart(2, '0'); }).join('').toUpperCase()}`;
const lightsOf = (colour) => [16, 8, 0].map((s) => LIGHT[(colour >> s) & 255]);
const r2 = (x) => Math.round(x * 100) / 100 + 0;

/** What differs, the biggest first. `look`: the picture's own settings as `orc_inspect` tells them, or null: then the hints say which way, not from where. */
export function differences(game, target, look = null) {
  const G = game.areas, T = target.areas, out = [], notes = [], dark = look && !look.sunColor;
  const add = (what, area, span, g, t, says, settings) => out.push({ what, area, game: r1(g), target: r1(t), off: r2(Math.abs(g - t) / span), says, settings: settings.map((s) => ({ ...s })) });
  // The kit counts in 32 bits: 1.42 comes as 1.4199999570846558.
  const set = (name, how, now, to) => { const is = typeof now === 'number' ? Number(now.toPrecision(4)) : now ?? null; return { name, how, ...(is !== null && { now: is }), ...(to !== undefined && to !== null && to !== is && { try: to }) }; };
  // Brightness first: by how much all the light would have to grow for the middle tones to be the same.
  const [g, t] = [G.land, T.land], mid = [2, 3, 4], floor = 0.003;
  const times = Math.exp(mid.reduce((s, k) => s + Math.log((lightOf(t.steps[k]) + floor) / (lightOf(g.steps[k]) + floor)), 0) / mid.length);
  const step = Math.min(3, Math.max(0.33, times)), as = (l) => brightOf(Math.min(1, lightOf(l) * times));
  const more = (x) => (x > 1 ? 'up' : 'down');
  const exposure = look?.exposure, now = (c) => (c === undefined || c === null ? null : hex(lightsOf(c)));
  // What each setting does besides, tried one at a time: exposure moves the sky too, haze veils what is far, light from everywhere takes the
  // warmth away and leaves the brightness, and a low sun leaves the ground dark.
  const skies = G.sky && T.sky, dl = t.light - g.light, up = skies ? T.sky.light - G.sky.light : 0, still = skies && Math.abs(dl) > SPAN.light && up * Math.sign(dl) < 0.2 * Math.abs(dl);
  // A brighter sky over a darker ground, or the other way round: exposure can only follow one of them, and nothing else moves the whole sky as well.
  const split = still && Math.abs(up) > SPAN.skyLight, skyStep = split ? Math.min(3, Math.max(0.33, (lightOf(T.sky.light) + floor) / (lightOf(G.sky.light) + floor))) : 1;
  const scale = (m) => (m.far && m.ground?.clarity > 1 ? m.far.clarity / Math.max(4, m.ground.clarity) : null), [fg, ft] = [scale(G), scale(T)];
  const veiled = fg !== null && ft !== null && ft < fg * 0.85, nearer = Math.min(3, Math.max(1.2, (fg / Math.max(0.01, ft)) ** 1.5));
  const hazier = () => (look?.haze === 0 ? set('p.haze', 'on: 0 is off, and of all other numbers a smaller one is thicker', 0, 250) : set('p.haze', 'nearer (a smaller number)', look?.haze, look?.haze ? Math.max(1, Math.round(look.haze / nearer)) : null));
  const sun = (how) => set('p.sun', how, look?.sunHeight === undefined ? null : `${look.sunHeight} degrees high`);
  const stands = G.ground && T.ground && G.middle && T.middle && !dark ? [as(G.ground.light) - as(G.middle.light), T.ground.light - T.middle.light] : null;
  // Darker with lit parts that stand out more, or brighter with less of that: both at once is what the light from everywhere does.
  const shade = look?.shade, stand = t.steps[5] - as(g.steps[5]), both = !dark && Math.abs(dl) > SPAN.light && Math.abs(stand) > SPAN.lights && dl * stand < 0;
  const everywhere = (why) => set('p.shade', `${dl < 0 ? 'down' : 'up'}, ${why}`, shade, shade === undefined ? null : r2(Math.min(1, Math.max(0.02, dl < 0 ? shade * 0.6 : shade + 0.15))));
  // The clues for haze and for a low sun are the more certain ones, so they go first.
  const land = !still || dark ? [] : [
    ...(dl > 0 && veiled ? [hazier()] : []),
    ...(dl < 0 && stands && stands[1] < stands[0] - 7 ? [sun('perhaps lower: the ground gets less of it')] : []),
    both ? everywhere(dl < 0 ? 'it makes the picture darker and lets the lit parts stand out' : 'it makes the picture brighter and lets the lit parts stand out less') : set('p.sun_color', `${dl < 0 ? 'darker' : 'brighter'}, for the sky fits already`, now(look?.sunColor)),
    ...(dl < 0 && !(stands && stands[1] < stands[0] - 7) ? [sun('perhaps lower')] : [])];
  add('brightness', 'all but the sky', SPAN.light, g.light, t.light, `Your picture is ${g.light < t.light ? 'darker' : 'brighter'}`, [...land, ...(split && land.length ? [] : [set('p.exposure', `${more(step)}, about ${r2(step)} times what it is${step === times ? '' : ', a first step: go on from there'}`, exposure, exposure ? r2(exposure * step) : null)])]);
  // With the brightness made even: how deep the shadows are, and how far the lit parts stand out.
  const [gd, td] = [as(g.steps[1]), t.steps[1]], deeper = gd < td;
  const vivid = look?.vivid;
  add('shadow depth', 'the darkest tenth', SPAN.shadows, gd, td, `Your shadows are ${deeper ? 'deeper' : 'paler'} once the brightness is even`, [
    set('p.shade', deeper ? 'up, more light from everywhere' : 'down, less light from everywhere', shade, shade !== undefined ? r2(Math.min(1, Math.max(0.02, shade + (deeper ? 0.12 : -0.12)))) : null),
    ...(deeper ? (vivid > 0 ? [set('p.vivid', 'down', vivid, r2(Math.max(0, vivid - 0.4)))] : []) : vivid === 1 ? [] : [set('p.vivid', 'up, it makes the dark really dark', vivid, vivid !== undefined ? r2(Math.min(1, vivid + 0.5)) : null)]),
  ]);
  const [gb, tb] = [as(g.steps[5]), t.steps[5]];
  add('contrast', 'the brightest tenth', SPAN.lights, gb, tb, `Your lit parts stand out ${gb < tb ? 'less' : 'more'} once the brightness is even`, [
    dark ? set('the lamps\' `bright`', `${gb < tb ? 'up' : 'down'}, about ${r2(Math.min(3, Math.max(0.33, lightOf(tb) / Math.max(0.001, lightOf(gb)))))} times what it is${gb < tb ? ', and fewer of them' : ''}`) : both ? everywhere(gb < tb ? 'then the lit parts stand out more' : 'then the lit parts stand out less') : gb < tb && look?.sunColor && Math.max(...lightsOf(look.sunColor)) > 0.95 ? set('p.shade', 'down, for the sun is at its brightest; then p.exposure up a little', shade, r2(Math.max(0.02, shade * 0.6))) : set('p.sun_color', gb < tb ? 'brighter, with p.shade down: more sun against less sky light' : 'darker, with p.shade up: less sun against more sky light', look?.sunColor && hex(lightsOf(look.sunColor))),
  ]);
  /** A colour setting moved by as much as the light on the picture differs. `keep`: as bright as it was, for a sun or a lamp; if not, `already` is what the
   *  new exposure does. From a blue to an orange no ratio leads, it would end in green: the further apart the two are, the more the target's own hue counts. */
  const toward = (colour, a, b, keep = true, already = 1) => {
    if (colour === undefined || colour === null || !a || !b) return null;
    const sum = (v) => v.reduce((x, y) => x + y, 0), bright = ([x, y, z]) => 0.2126 * x + 0.7152 * y + 0.0722 * z, some = (m) => m.rgb.map((v) => v + 0.004);
    // Black says nothing about its hue, and as bright as before it would stay black.
    if (keep && !(colour & 0xffffff)) return null;
    const old = lightsOf(colour).map((v) => Math.max(v, 0.002)), [from, to] = [some(a), some(b)], even = keep ? sum(from) / sum(to) : 1 / already, far = keep ? 0 : Math.min(1, Math.max(0, (Math.abs(a.warmth - b.warmth) - 30) / 30));
    const c = old.map((v, i) => (v * Math.min(4, Math.max(0.15, even * to[i] / from[i]))) ** (1 - far) * (to[i] * sum(old) / sum(from) / already) ** far);
    const most = 1 / Math.max(...c);
    return hex(c.map((v) => v * Math.min(most, keep ? bright(old) / bright(c) : 1)));
  };
  const lean = (d) => (d < 0 ? 'colder, more blue' : 'warmer, more orange');
  const lw = G.lit.warmth - T.lit.warmth, sw = G.shade.warmth - T.shade.warmth, skyLean = skies ? G.sky.warmth - T.sky.warmth : 0;
  const pale = g.colour < t.colour, even = skies && Math.abs(dl) < SPAN.light && Math.abs(skyLean) < 5;
  // The same sky and the same brightness, but colder and paler in the light and in the shade, or warmer and fuller: that is no other sun, which leaves the shade as it is. Only under a blue sky: under an orange one the light from everywhere is warm itself.
  const veil = lw > 0 && !pale && veiled ? [hazier()] : even && G.sky.warmth < 0 && lw * sw > 0 && Math.abs(sw) > 0.4 * Math.abs(lw) && lw > 0 === !pale ? [set('p.shade', lw > 0 ? 'up: more light from everywhere takes the warmth away' : 'down: less light from everywhere leaves the sun its warmth', shade, shade === undefined ? null : r2(Math.min(1, Math.max(0.02, shade + (lw > 0 ? 0.15 : -0.12)))))] : [];
  add('warmth of the light', 'the lit parts', SPAN.litWarmth, G.lit.warmth, T.lit.warmth, `What is lit is ${lean(lw)}`, dark ? [set('the lamps\' `color`', `${lw < 0 ? 'warmer' : 'colder'}${look.lamp === undefined ? '' : ', here the strongest one\'s: turn the others the same way'}`, now(look.lamp), toward(look.lamp, G.lit, T.lit)), set('the things\' `color`', `${lw < 0 ? 'warmer' : 'colder'}, where the lamps no longer move it`)] : [
    ...veil, set('p.sun_color', lw < 0 ? 'warmer' : 'colder', now(look?.sunColor), toward(look?.sunColor, G.lit, T.lit)),
    ...(Math.abs(skyLean) > SPAN.skyWarmth && skyLean * lw > 0 ? [set('p.horizon', `${lw < 0 ? 'warmer' : 'colder'}, for its light falls on everything`, now(look?.horizon), toward(look?.horizon, G.low, T.low, false))] : []),
    set('p.daylight', `an hour nearer to ${lw < 0 ? 'sunset' : 'noon'}, if the game sets its light with it`)]);
  add('warmth of the shade', 'the shaded parts', SPAN.shadeWarmth, G.shade.warmth, T.shade.warmth, `Your shade is ${lean(sw)}`, [
    // A sky that fits is not given away for the shade under it: the last round of our own trial got worse by that.
    ...(skies && Math.abs(skyLean) <= SPAN.skyWarmth ? [set('the things\' `color`', `${sw < 0 ? 'warmer' : 'colder'}: p.sky lights the shade, but the sky fits already`)]
      : [set('p.sky', `${sw < 0 ? 'less blue' : 'bluer'}, for the sky lights the shade; the sky itself changes with it`, now(look?.sky), toward(look?.sky, G.shade, T.shade))])]);
  const dt = g.tint - t.tint;
  // A deep blue, as nights have it, is cold and pink at once in these numbers, and nobody would call it pink.
  const deep = [t, g][dt < 0 ? 0 : 1].warmth < -5;
  add('tint', 'all but the sky', SPAN.tint, g.tint, t.tint, `Your picture is ${deep ? (dt < 0 ? 'less of a deep blue' : 'more of a deep blue') : dt < 0 ? 'greener' : 'pinker'}`, [...(dark ? [] : [set('p.sun_color', deep ? (dt < 0 ? 'bluer' : 'less blue') : dt < 0 ? 'pinker' : 'greener', now(look?.sunColor), toward(look?.sunColor, G.lit, T.lit))]), ...(deep && !dark ? [] : [set('the things\' `color`', `${dt < 0 ? 'less green' : 'less red'}, the ground and the largest things first`)])]);
  add('fullness of colour', 'all but the sky', SPAN.colour, g.colour, t.colour, `Your colours are ${pale ? 'paler' : 'fuller'}`, [
    ...(pale ? (vivid === 1 ? [] : [set('p.vivid', 'up', vivid, vivid !== undefined ? r2(Math.min(1, vivid + 0.5)) : null)]) : vivid === 0 ? [] : [set('p.vivid', 'down; the lit parts stand out less then', vivid, vivid !== undefined ? r2(Math.max(0, vivid - 0.5)) : null)]),
    set('the things\' `color`', `${pale ? 'fuller' : 'greyer'}, the ground and the largest things first`)]);
  const same = g.spread < t.spread;
  add('spread of colours', 'all but the sky', SPAN.spread, g.spread, t.spread, `Your colours lie ${same ? 'closer together' : 'further apart'}`, [set(same ? 'a second colour' : 'the things\' `color`', same ? 'one of its own for the lamps or for one large thing, against the colour of the light' : 'fewer different ones: all a little towards the colour of the light')]);
  if (skies) {
    const lit = split && land.length ? skyStep : Math.abs(dl) > SPAN.light && !land.length ? step : 1, fresh = lit === 1 ? '' : `, meant for ${exposure ? `p.exposure ${r2(exposure * lit)}` : 'the new p.exposure'}`;
    const ds = G.sky.light - T.sky.light, w = G.sky.warmth - T.sky.warmth, painted = look?.painted;
    const settings = painted ? [set('p.painted', ds < 0 ? '`bright` up' : '`bright` down')] : [
      set('p.horizon', `the sky low down, the far haze and some light on everything${fresh}`, now(look?.horizon), toward(look?.horizon, G.low, T.low, false, lit)),
      set('p.sky', `the sky high up${fresh}`, now(look?.sky), toward(look?.sky, G.high, T.high, false, lit))];
    // The part of the sky that is further off goes first.
    const gap = (a, b) => Math.hypot(a.light - b.light, a.warmth - b.warmth, a.tint - b.tint);
    if (!painted && gap(G.high, T.high) > gap(G.low, T.low)) settings.reverse();
    // Clouds are what makes a sky grey: a colour of its own would only be mixed into them.
    const grey = (a, b) => a.sky.colour < 10 && b.sky.colour > a.sky.colour + 8, clouded = painted || !(grey(T, G) || grey(G, T)) ? [] : [set('p.clouds', grey(T, G) ? 'more, the sky of the target is grey' : 'fewer, the sky of the target is no grey one', look?.clouds, look ? r2(Math.min(1, Math.max(0, look.clouds + (grey(T, G) ? 0.4 : -0.4)))) : null)];
    add('brightness of the sky', 'the sky', SPAN.skyLight, G.sky.light, T.sky.light, `Your sky is ${ds < 0 ? 'darker' : 'brighter'}`, split && land.length ? [set('p.exposure', `${more(skyStep)}, about ${r2(skyStep)} times what it is: let it follow the sky, and p.sun_color and p.shade the ground`, exposure, exposure ? r2(exposure * skyStep) : null), ...settings] : settings);
    add('warmth of the sky', 'the sky', SPAN.skyWarmth, G.sky.warmth, T.sky.warmth, `Your sky is ${lean(w)}`, painted ? [set('.sky(..) in about', 'another painted sky, one of that hour')] : [...clouded, ...settings]);
    const st = G.sky.tint - T.sky.tint, blue = [T, G][st < 0 ? 0 : 1].sky.warmth < -5;
    add('tint of the sky', 'the sky', SPAN.skyTint, G.sky.tint, T.sky.tint, `Your sky is ${blue ? (st < 0 ? 'less of a deep blue' : 'more of a deep blue') : st < 0 ? 'greener' : 'pinker'}`, painted ? [set('.sky(..) in about', 'another painted sky')] : settings);
    add('fullness of the sky', 'the sky', SPAN.skyColour, G.sky.colour, T.sky.colour, `Your sky is ${G.sky.colour < T.sky.colour ? 'greyer' : 'fuller in colour'}`, painted ? [set('.sky(..) in about', 'another painted sky')] : [...clouded, ...settings]);
  } else if (Boolean(G.sky) !== Boolean(T.sky)) notes.push(`${T.sky ? 'The target shows a sky and yours shows none' : 'Your picture shows a sky and the target shows none'} that orc can find, so no sky is compared. ${T.sky || T.whole.light > 30 ? '' : 'The target is dark, and a night sky can\'t be told from the ground. '}Take a moment or a camera whose view is more like the target's.`);
  if (stands) {
    const [a, b] = stands;
    // From one side a high sun makes the ground brighter against the walls and from another darker, so no direction is claimed.
    add('light on the ground', 'the ground against what stands on it', SPAN.height, a, b, `Your ground is ${a > b ? 'brighter' : 'darker'} against what stands on it`, [sun('another height or another side, and which one only trying shows. The ground\'s own colour does the same')]);
  }
  if (fg !== null && ft !== null) {
    // A dark picture has less of everything on the screen: what is far is measured against what is near.
    const less = fg < ft, haze = look?.haze;
    out.push({ what: 'clarity far away', area: 'what stands under the sky, against the ground near by', game: r2(fg), target: r2(ft), off: r2(Math.abs(G.far.clarity - ft * Math.max(4, G.ground.clarity)) / SPAN.far), says: `What is far away is ${less ? 'more washed out' : 'clearer'}`, settings: less ? [
      set('p.haze', haze === 0 ? 'it is off, so look at p.mist and at what stands there' : 'further away (a larger number), or 0 for none', haze, haze ? Math.round(haze * Math.min(3, Math.max(1.2, (ft / Math.max(0.01, fg)) ** 1.5))) : null),
      ...(look?.mist > 0 ? [set('p.mist', 'less', look.mist)] : [])] : [hazier()] });
  }
  for (const [side, m] of [['your picture', game], ['the target', target]]) if (m.bars) notes.push(`Black bars at the edges of ${side} were left out.`);
  out.sort((x, y) => y.off - x.off);
  // One setting, one proposal: where a smaller point would move it elsewhere, the bigger one goes first. Without a value the direction tells.
  const taken = new Map(), way = (s) => /^(up|down|brighter|darker|warmer|colder|pinker|greener|bluer|less blue|on|nearer|further|more|fewer)\b/.exec(s.how)?.[1];
  for (const d of out) for (const s of d.settings.filter((x) => x.name.startsWith('p.'))) {
    const by = taken.get(s.name), first = by?.find((x) => x.to !== undefined);
    if (!by) taken.set(s.name, [{ what: d.what, to: s.try, way: way(s) }]);
    else {
      const against = s.try !== undefined && first ? (first.to === s.try ? null : first) : by.find((x) => x.way && way(s) && x.way !== way(s));
      if (against) { s.after = against.what; if (first) delete s.try; }
      by.push({ what: d.what, to: s.try, way: way(s) });
    }
  }
  // The three biggest say how far the mood is. A mean of all would hide a night among many small things that fit.
  const top = out.slice(0, 3), distance = r2(Math.sqrt(top.reduce((s, d) => s + d.off * d.off, 0) / top.length));
  return { near: distance <= 1, distance, differences: out, notes };
}

/** The figure that counts: the largest with a skeleton that is in sight, as { file, box } with its box from 0 to 1, or null. One put together from single things isn't known as one. */
export function figureOf(actors = [], width, height) {
  const seen = actors.filter((a) => a.inView && a.screenBox).map((a) => { const [x0, y0, x1, y1] = a.screenBox; return { file: a.file, box: [x0 / width, y0 / height, x1 / width, y1 / height], share: (x1 - x0) * (y1 - y0) / (width * height) }; }).filter((a) => a.share > 0.002);
  return seen.sort((a, b) => b.share - a.share)[0] ?? null;
}

/** How well what is near can be read, in the lowest three tenths of the game's picture: fine contrast, its darkest and its brightest tenth, its colour, and how
 *  far the figure stands out from what is round it. */
export function readable(p, w, h, figure = null) {
  const at = (x, y) => { const o = (y * w + x) * 4; return lab(p[o], p[o + 1], p[o + 2]); }, light = [], cells = new Map(), row = Math.ceil(w / 9);
  let colour = 0;
  for (let y = Math.floor(h * 0.7); y < h; y++) for (let x = 0; x < w; x++) {
    const [l, a, b] = at(x, y), k = Math.floor(y / 9) * row + Math.floor(x / 9), c = cells.get(k) ?? [0, 0, 0];
    light.push(l); colour += Math.hypot(a, b);
    c[0]++; c[1] += l; c[2] += l * l; cells.set(k, c);
  }
  const s = sorted(light), fine = [...cells.values()].filter((c) => c[0] >= 40).map(([m, t, q]) => Math.sqrt(Math.max(0, q / m - (t / m) ** 2)));
  let stands = null;
  if (figure) {
    // In bands from head to foot, the middle of its box against what is left and right of it at the same height. One mean of all round it would mix a bright
    // sky above with a dark wall beside it to a tone that is nowhere, and a dark figure on that wall would seem easy to see.
    const [x0, y0, x1, y1] = [figure.box[0] * w, figure.box[1] * h, figure.box[2] * w, figure.box[3] * h], bw = x1 - x0, apart = [];
    for (let k = 0; k < 6; k++) {
      const [from, to] = [y0 + (y1 - y0) * k / 6, y0 + (y1 - y0) * (k + 1) / 6], sums = [[0, 0, 0, 0], [0, 0, 0, 0]];
      for (let y = Math.max(0, Math.floor(from)); y < Math.min(h, Math.max(to, Math.floor(from) + 1)); y++) for (let x = Math.max(0, Math.floor(x0 - bw * 0.5)); x < Math.min(w, x1 + bw * 0.5); x++) {
        const inside = x > x0 + bw * 0.25 && x < x1 - bw * 0.25;
        if (!inside && x >= x0 && x <= x1) continue;
        const t = sums[inside ? 0 : 1], v = at(x, y);
        t[0]++; for (const i of [0, 1, 2]) t[i + 1] += v[i];
      }
      if (sums.every((t) => t[0] > 2)) { const [a, b] = sums.map((t) => t.slice(1).map((v) => v / t[0])); apart.push(Math.hypot(...a.map((v, i) => v - b[i]))); }
    }
    if (apart.length > 2) stands = r1(apart.reduce((a, b) => a + b, 0) / apart.length);
  }
  return { contrast: r1(fine.length ? fine.reduce((x, y) => x + y, 0) / fine.length : 0), darkest: r1(part(s, 0.1)), brightest: r1(part(s, 0.9)), colour: r1(colour / light.length), ...(stands !== null && { figure: stands }) };
}

/** The remembered first pictures of the views out of the text of .orc/see/match.json. Anything can stand in a file: only what is whole counts, and of that only the numbers known here. */
export function viewsOf(text) {
  const out = {}, whole = (v) => v !== null && typeof v === 'object' && !Array.isArray(v), kinds = ['contrast', 'darkest', 'brightest', 'colour'];
  let views = null;
  try { views = JSON.parse(text)?.views; } catch { /* not whole: nothing is known */ }
  for (const [key, v] of whole(views) ? Object.entries(views) : []) {
    const r = v?.first?.readable;
    if (!/^[0-9a-f]{64}$/.test(key) || !Number.isFinite(v?.first?.distance) || !Number.isFinite(v.last?.distance) || !whole(r) || !kinds.every((k) => Number.isFinite(r[k])) || (r.figure !== undefined && !Number.isFinite(r.figure))) continue;
    out[key] = { first: { distance: v.first.distance, readable: Object.fromEntries([...kinds, 'figure'].filter((k) => r[k] !== undefined).map((k) => [k, r[k]])) }, last: { distance: v.last.distance } };
  }
  return out;
}

/** What the picture has lost on its way to the target. The limits come from three games that a blind judge found nearer to their targets and worse to look at. */
export function lost(now, first = null) {
  const out = [], say = (what, a, b, says, fix) => out.push({ what, ...(a !== null && { first: a }), now: b, says, fix });
  const kept = (k) => (first && first[k] > 0 && now[k] !== undefined ? now[k] / first[k] : 1);
  if (now.brightest < 25 && now.brightest - now.darkest < 14) say('foreground', null, now.brightest, 'What is near lies in the dark: even its brightest tenth is nearly black', 'p.exposure up, or a lamp on what matters in play');
  else if (first && kept('contrast') < 0.85 && now.darkest > first.darkest + 4 && now.darkest > first.darkest * 1.12) say('haze over near things', first.darkest, now.darkest, 'Haze lies over what is near: its dark parts have become pale and it has less contrast', 'p.haze further away and p.mist less, so that they begin behind what is near');
  else if (kept('contrast') < 0.7) say('foreground', first.contrast, now.contrast, 'What is near has lost contrast', 'p.exposure or p.sun_color back a step, or a lamp on what matters in play');
  if (first && first.colour > 6 && kept('colour') < 0.7) say('colour of near things', first.colour, now.colour, 'What is near has lost its colour: leaves look chalky, food and skin look cold', 'p.vivid, p.sun_color or the lamps back a step');
  if (now.figure !== undefined && (now.figure < 6 || (kept('figure') < 0.7 && now.figure < 20))) say('figure', first?.figure ?? null, now.figure, 'The figure hardly stands out from what is behind it', 'a light of its own from behind or from the side, or a quieter place behind it');
  return out;
}

const shown = (a) => a && { share: r2(a.share), brightness: r1(a.light), darkest: r1(a.dark), brightest: r1(a.bright), warmth: r1(a.warmth), tint: r1(a.tint), colour: r1(a.colour), spread: r1(a.spread), clarity: r1(a.clarity) };
/** The areas of both pictures for --json, in the words of the text. */
export const areasOf = (m) => Object.fromEntries(['whole', 'sky', 'far', 'middle', 'ground', 'lit', 'shade'].map((k) => [k, shown(m.areas[k]) ?? null]));

/** The settings that `orc_inspect` tells under `look`, as `differences` takes them, or null. `lamps`: its lamps, the strongest first. */
export function lookOf(l, lamps = []) {
  if (!l || !['exposure', 'shade', 'vivid', 'haze', 'mist', 'clouds'].every((k) => Number.isFinite(l[k])) || !['sunColor', 'sky', 'horizon'].every((k) => /^[0-9A-F]{6}/i.test(l[k]))) return null;
  const colour = (k) => parseInt(l[k].slice(0, 6), 16), [x, y, z] = Array.isArray(l.sun) ? l.sun.map(Number) : [];
  const lamp = lamps.find((m) => m.source === 'lamp' && m.selected && m.color?.length === 3 && m.color.every((v) => v >= 0 && v <= 1));
  return {
    exposure: l.exposure, shade: l.shade, vivid: l.vivid, haze: l.haze, mist: l.mist, clouds: l.clouds, painted: Boolean(l.painted),
    sunColor: colour('sunColor'), sky: colour('sky'), horizon: colour('horizon'),
    // a lamp's colour comes as the root of its light
    ...(lamp && { lamp: parseInt(hex(lamp.color.map((v) => v * v)).slice(2), 16) }),
    ...(Number.isFinite(x + y + z) && Math.hypot(x, y, z) > 0 && { sunHeight: Math.round(Math.asin(y / Math.hypot(x, y, z)) * 180 / Math.PI) }),
  };
}

/** The answer in words. */
export function matchLines(m) {
  const over = m.differences.filter((d) => d.off > 1), lines = [`match: ${m.near ? 'NEAR ENOUGH' : 'not near yet'}, ${m.distance} from the mood of ${m.target} (1 or less is near: as two cameras in one scene)${m.before ? `; ${m.before.last} last time, ${m.before.first} at first` : ''}`];
  const signed = (d) => `${d.game} against ${d.target}`;
  for (const [n, d] of over.slice(0, 6).entries()) {
    lines.push(`  ${n + 1}. ${d.says}: ${d.what} ${signed(d)} in the target (${d.area}), ${d.off} times what is near`);
    for (const [k, s] of d.settings.entries()) lines.push(`     ${k ? 'or ' : 'try'} ${s.name} ${s.how}${s.now !== undefined ? ` (now ${s.now}${s.try !== undefined ? `, try ${s.try}` : ''})` : ''}${s.after ? `; ${s.after} moves it first` : ''}`);
  }
  if (over.length > 6) lines.push(`  and smaller: ${over.slice(6).map((d) => `${d.what} ${signed(d)}`).join(', ')}`);
  const good = m.differences.filter((d) => d.off <= 1).map((d) => (d.off > 0.5 ? `${d.what} (${signed(d)})` : d.what));
  if (good.length) lines.push(`  near already: ${good.join(', ')}`);
  for (const n of m.notes) lines.push(`  ${n}`);
  for (const l of m.lost ?? []) lines.push(`  LOST: ${l.says} (${l.what} ${l.first !== undefined ? `${l.first} at first, now ` : ''}${l.now}). Try ${l.fix}`);
  if (m.lost?.length) lines.push('  Stop here and keep the picture readable: that matters more than the last bit of nearness. Give back what is lost, even if the number rises.');
  else lines.push(m.near ? `  ${over.length ? 'What is listed above may stay as it is. ' : ''}It compares mood, not content. Now look at the picture: whether it looks good, only an eye can say.` : '  Change the first one or two, look at the picture, and run it again: one setting moves several of these. "Or" means one of them, not both.');
  return lines;
}
