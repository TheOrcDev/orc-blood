// What is wrong with how a figure moves, in words: soles that slide, a paw or a tail in the ground, skin that tears or folds, a round that jumps where it begins
// anew. It reckons on the finished file, as the engine plays it (packages/model: 30 moments a second, straight blends between them), and looks in between
// as well. Every number of the file is somebody else's: nothing is made as large as the file says before that is looked at.
import { plainly } from './apart.mjs';
import { numbers, readGlb } from './glb.mjs';
import { MOVE_GENERATOR } from './skeleton.mjs';

/** What it takes on at most. More isn't wrong, only not looked at, and then that is said. `work`: corners and joints times moments, in all clips together: some seconds. */
export const MOST = { corners: 400e3, indices: 2.4e6, nodes: 4096, slots: 4096, clips: 100, numbers: 20e6, seconds: 20, held: 1000, feet: 32, watched: 60e3, faces: 40e3, some: 10e3, work: 500e6 };
const RATE = 30, NEAR = 1e-4, SOLE = 48, SEAMS = 1200, FAR = 5;
/** From where on something is said, as shares: of a leg's height, of the figure's height; `stretched`: how often its own area skin has become, `squeezed`: which part of its
 *  length is left. Then how much skin has to be so: `patch` of all of it, or `most` of what hangs on that joint, unless that is less than `least` of the whole. Set by
 *  figures that people have judged: what they saw is named, what they passed is not. For arms, in degrees: `flips`, how far a joint turns in one moment while it is still before
 *  and after, and `always` however fast it is around it; `wrung`, how far a hand is turned against its upper arm, for people turn it by some 80 to 90 to either side. `together`: how
 *  alike a hand and the foot of its side go, 1 for quite alike, if each `swings` by more than that share of a leg. `coarse`: a triangle this long, as a share of the figure's longest side, can't bend.
 *  `torn`: with so much of all skin grown to more than so many times its size it is no figure any more. In the hardest leaps and blows of eleven good ones that was 0.004 of it, in one
 *  whose joints had been mixed up 0.08, and that one only stood there. */
const LIMIT = { slides: 0.017, slips: 0.01, seems: 0.04, sinks: 0.03, hangs: 0.03, stretched: 2, squeezed: 0.2, jumps: 0.01, jolts: 0.006, patch: { stretched: 0.02, squeezed: 0.008, folded: 0.008 }, most: { stretched: 0.3, squeezed: 0.12, folded: 0.12 }, least: 0.0015, torn: { grown: 4, part: 0.02 }, coarse: 0.12, flips: 45, always: 100, wrung: 100, together: 0.5, swings: 0.1 };

class Refused extends Error {}
const refuse = (what) => { throw new Refused(what); };
const index = (i, n) => Number.isInteger(i) && i >= 0 && i < n;
/** What stands at a place of a list, if the place is one: in a strange file it may be a word such as `constructor`, and every list has something by that name. */
const nth = (list, i) => (Array.isArray(list) && index(i, list.length) ? list[i] : undefined);
const named = (name) => (typeof name === 'string' ? plainly(name, 64) : '');
const WAYS = new Map([['translation', 0], ['rotation', 3], ['scale', 7]]);

// --- the file ---

/** Joints with the one they hang on, and an order in which that one always comes first. Without recursion: a chain may be as long as it likes. */
function skeleton(json) {
  const nodes = json.nodes ?? [], n = nodes.length;
  if (!n || n > MOST.nodes) refuse(`it has ${n} parts and joints, and at most ${MOST.nodes} are looked at`);
  const up = new Int32Array(n).fill(-1);
  nodes.forEach((node, i) => { for (const c of node.children ?? []) { if (!index(c, n)) refuse('a joint hangs on one that isn\'t there'); if (up[c] >= 0) refuse('a joint hangs on two others'); up[c] = i; } });
  const order = [...up.keys()].filter((i) => up[i] < 0);
  for (let k = 0; k < order.length; k++) for (const c of nodes[order[k]].children ?? []) order.push(c);
  if (order.length !== n) refuse('its joints hang on each other in a ring');
  // a place, a turn and a size for each: 3 + 4 + 3 numbers
  const rest = new Float64Array(n * 10);
  nodes.forEach((node, i) => {
    // where the skin itself lies says nothing: it goes with its joints
    if (node.matrix && node.skin === undefined) refuse('its joints are placed with matrices');
    rest.set([...(node.translation ?? [0, 0, 0]), ...(node.rotation ?? [0, 0, 0, 1]), ...(node.scale ?? [1, 1, 1])], i * 10);
  });
  if (!rest.every(Number.isFinite)) refuse('a joint stands at a place that is no number');
  return { n, up, order, rest, names: nodes.map((node, i) => named(node.name) || `joint ${i}`) };
}

/** The skin: corners with their joints, and the triangles between them. A `slot` is one joint of one skin, with what brings a corner to it. */
function skinned(glb, bones, read) {
  const { json } = glb, meshes = [];
  let corners = 0, many = 0, slots = 0;
  for (const node of json.nodes) {
    if (node.skin === undefined || node.mesh === undefined) continue;
    const skin = nth(json.skins, node.skin), mesh = nth(json.meshes, node.mesh);
    if (!skin || !mesh) refuse('a part asks for a skin that isn\'t there');
    if (skin.joints.some((j) => !index(j, bones.n))) refuse('its skin names a joint that isn\'t there');
    slots += skin.joints.length;
    for (const p of mesh.primitives) {
      if ((p.mode ?? 4) !== 4 || p.attributes.JOINTS_0 === undefined) continue;
      const count = nth(json.accessors, p.attributes.POSITION)?.count, all = p.indices === undefined ? count : nth(json.accessors, p.indices)?.count;
      if (!Number.isInteger(count) || !Number.isInteger(all) || count < 0 || all < 0) refuse('its skin has impossible sizes');
      corners += count;
      many += all;
      meshes.push({ p, count, skin, all, slot: slots - skin.joints.length });
    }
  }
  if (!many) refuse('nothing of it hangs on its joints');
  if (corners > MOST.corners || many > MOST.indices || slots > MOST.slots) refuse(`it has ${corners} corners and ${Math.round(many / 3)} triangles on ${slots} joints, and at most ${MOST.corners}, ${MOST.indices / 3} and ${MOST.slots} are looked at`);
  const at = new Float32Array(corners * 3), slotOf = new Uint16Array(corners * 4), share = new Float32Array(corners * 4), order = new Uint32Array(many), node = new Uint16Array(slots), bind = new Float64Array(slots * 16), done = new Set();
  let c = 0, t = 0;
  for (const { p, count, skin, all, slot } of meshes) {
    if (!done.has(slot)) {
      done.add(slot);
      const ibm = skin.inverseBindMatrices === undefined ? null : read(skin.inverseBindMatrices, 16, 'what binds its skin');
      if (ibm && ibm.length < skin.joints.length * 16) refuse('its skin is bound to fewer joints than it names');
      skin.joints.forEach((j, i) => { node[slot + i] = j; for (let k = 0; k < 16; k++) bind[(slot + i) * 16 + k] = ibm ? ibm[i * 16 + k] : +(k % 5 === 0); });
    }
    const place = read(p.attributes.POSITION, 3, 'its corners'), joints = read(p.attributes.JOINTS_0, 4, 'the joints of its skin'), much = read(p.attributes.WEIGHTS_0, 4, 'how much its skin hangs on each joint');
    if (joints.length !== count * 4 || much.length !== count * 4) refuse('not every corner of its skin has joints');
    at.set(place, c * 3);
    for (let i = 0; i < count; i++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) { const w = much[i * 4 + k]; if (!(w >= 0 && w < 1e6)) refuse('its skin hangs on a joint by a number that can\'t be'); sum += w; }
      if (!(sum > 0)) refuse('a corner of its skin hangs on no joint');
      for (let k = 0; k < 4; k++) {
        const w = much[i * 4 + k] / sum, j = joints[i * 4 + k];
        if (w > 0 && !index(j, skin.joints.length)) refuse('a corner hangs on a joint that isn\'t there');
        share[(c + i) * 4 + k] = w;
        slotOf[(c + i) * 4 + k] = w > 0 ? slot + j : slot;
      }
    }
    const list = p.indices === undefined ? null : read(p.indices, 1, 'its triangles');
    for (let i = 0; i < all; i++) { const v = list ? list[i] : i; if (!index(v, count)) refuse('a triangle names a corner that isn\'t there'); order[t++] = c + v; }
    c += count;
  }
  if (!at.every(Number.isFinite) || !bind.every(Number.isFinite)) refuse('a corner stands at a place that is no number');
  return { corners, at, slotOf, share, order: order.subarray(0, many - many % 3), slots, node, bind };
}

/** One clip: what it does to which joint, and until when. */
function clipOf(json, a, bones, read) {
  const { channels, samplers } = a, tracks = [], seen = new Set();
  if (!Array.isArray(channels) || !Array.isArray(samplers) || channels.length > bones.n * 4) refuse('its order is broken');
  let end = 0;
  for (const c of channels) {
    const node = c?.target?.node, way = WAYS.get(c?.target?.path), s = nth(samplers, c?.sampler);
    if (way === undefined || node === undefined) continue;      // faces, and what an extension moves
    if (!index(node, bones.n) || !s || seen.has(node * 10 + way)) refuse('it moves a joint that isn\'t there, or one twice');
    seen.add(node * 10 + way);
    const wide = way === 3 ? 4 : 3, cubic = s.interpolation === 'CUBICSPLINE', times = read(s.input, 1, 'its times'), values = read(s.output, wide, 'what its joints do');
    if (!times.length || values.length !== times.length * wide * (cubic ? 3 : 1) || !values.every(Number.isFinite)) refuse('it has not as many places as times');
    for (let i = 0; i < times.length; i++) if (!(times[i] >= 0 && times[i] <= 1e5) || (i && !(times[i] > times[i - 1]))) refuse('its times don\'t go up');
    end = Math.max(end, times.at(-1));
    tracks.push({ node, way, wide, cubic, step: s.interpolation === 'STEP', times, values });
  }
  return { tracks, end };
}

// --- how it stands at a moment, as the engine has it ---

/** From one turn to the other by the short way, or straight when they are nearly the same. Into `out`. */
function slerp(a, i, b, k, s, out, o) {
  let dot = a[i] * b[k] + a[i + 1] * b[k + 1] + a[i + 2] * b[k + 2] + a[i + 3] * b[k + 3];
  const sign = dot < 0 ? -1 : 1;
  dot *= sign;
  let p = 1 - s, q = s;
  if (1 - dot > 1e-5) { const w = Math.acos(Math.min(1, dot)), d = Math.sin(w); p = Math.sin((1 - s) * w) / d; q = Math.sin(s * w) / d; }
  let x = p * a[i] + q * sign * b[k], y = p * a[i + 1] + q * sign * b[k + 1], z = p * a[i + 2] + q * sign * b[k + 2], w = p * a[i + 3] + q * sign * b[k + 3];
  const long = Math.hypot(x, y, z, w);
  if (long > 1e-9) { x /= long; y /= long; z /= long; w /= long; } else { x = y = z = 0; w = 1; }
  out[o] = x; out[o + 1] = y; out[o + 2] = z; out[o + 3] = w;
}
/** All joints at the second `t` of a clip, each against the one it hangs on. */
function pose(bones, { tracks }, t, out) {
  out.set(bones.rest);
  for (const { node, way, wide, cubic, step, times, values } of tracks) {
    let lo = 0, hi = times.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (times[mid] <= t + 1e-5) lo = mid; else hi = mid - 1; }
    const next = t <= times[0] ? lo : Math.min(lo + 1, times.length - 1), gap = times[next] - times[lo], s = next === lo || step ? 0 : Math.max(0, Math.min(1, (t - times[lo]) / gap));
    const key = (k) => (cubic ? k * 3 + 1 : k) * wide, a = key(lo), b = key(next), o = node * 10 + way;
    if (wide === 4) { slerp(values, a, values, b, s, out, o); continue; }
    if (cubic && s) { const s2 = s * s, s3 = s2 * s; for (let k = 0; k < 3; k++) out[o + k] = (2 * s3 - 3 * s2 + 1) * values[a + k] + (s3 - 2 * s2 + s) * gap * values[a + 3 + k] + (3 * s2 - 2 * s3) * values[b + k] + (s3 - s2) * gap * values[b - 3 + k]; } else for (let k = 0; k < 3; k++) out[o + k] = values[a + k] + (values[b + k] - values[a + k]) * s;
  }
}
/** How far the place `i` of a list lies beside the straight way from the one before it to the one after it. How far along that way it is doesn't matter. */
function aside(places, i) {
  const at = (n) => [0, 1, 2].map((k) => places[n * 3 + k]), [a, p, b] = [at(i - 1), at(i), at(i + 1)], way = b.map((x, k) => x - a[k]), to = p.map((x, k) => x - a[k]);
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2], long = dot(way, way), share = long > 1e-12 ? Math.max(0, Math.min(1, dot(to, way) / long)) : 0;
  return Math.hypot(...to.map((x, k) => x - way[k] * share));
}
/** Halfway between two of them, as the engine blends. */
function halfway(a, b, out) {
  for (let i = 0; i < a.length; i += 10) { for (const k of [0, 1, 2, 7, 8, 9]) out[i + k] = (a[i + k] + b[i + k]) / 2; slerp(a, i + 3, b, i + 3, 0.5, out, i + 3); }
}
/** From there to where each joint stands in the world: 3 rows of 4. */
function stand(bones, local, out) {
  for (const i of bones.order) {
    const o = i * 10, x = local[o + 3], y = local[o + 4], z = local[o + 5], w = local[o + 6], long = x * x + y * y + z * z + w * w || 1, s = 2 / long, [a, b, c] = [local[o + 7], local[o + 8], local[o + 9]];
    const m = [(1 - s * (y * y + z * z)) * a, s * (x * y - z * w) * b, s * (x * z + y * w) * c, local[o], s * (x * y + z * w) * a, (1 - s * (x * x + z * z)) * b, s * (y * z - x * w) * c, local[o + 1], s * (x * z - y * w) * a, s * (y * z + x * w) * b, (1 - s * (x * x + y * y)) * c, local[o + 2]];
    const u = bones.up[i] * 12, to = i * 12;
    if (u < 0) { for (let k = 0; k < 12; k++) out[to + k] = m[k]; continue; }
    for (let r = 0; r < 12; r += 4) for (let k = 0; k < 4; k++) out[to + r + k] = out[u + r] * m[k] + out[u + r + 1] * m[4 + k] + out[u + r + 2] * m[8 + k] + (k === 3 ? out[u + r + 3] : 0);
  }
}
/** What each slot does to a corner of the skin. */
function palette(skin, world, out) {
  const { bind } = skin;
  for (let s = 0; s < skin.slots; s++) { const g = skin.node[s] * 12, b = s * 16; for (let r = 0; r < 12; r += 4) for (let k = 0; k < 4; k++) out[s * 12 + r + k] = world[g + r] * bind[b + k * 4] + world[g + r + 1] * bind[b + k * 4 + 1] + world[g + r + 2] * bind[b + k * 4 + 2] + (k === 3 ? world[g + r + 3] : 0); }
}
/** Where corners stand: all, or those of `list`. */
function placed({ at, slotOf, share, corners }, m, out, list = null) {
  const n = list ? list.length : corners;
  for (let i = 0; i < n; i++) {
    const v = list ? list[i] : i, x = at[v * 3], y = at[v * 3 + 1], z = at[v * 3 + 2];
    let a = 0, b = 0, c = 0;
    for (let k = v * 4; k < v * 4 + 4; k++) { const w = share[k]; if (w === 0) continue; const s = slotOf[k] * 12; a += w * (m[s] * x + m[s + 1] * y + m[s + 2] * z + m[s + 3]); b += w * (m[s + 4] * x + m[s + 5] * y + m[s + 6] * z + m[s + 7]); c += w * (m[s + 8] * x + m[s + 9] * y + m[s + 10] * z + m[s + 11]); }
    out[i * 3] = a; out[i * 3 + 1] = b; out[i * 3 + 2] = c;
  }
}

// --- what it is made of, at rest ---

/** What is watched of the skin, in every clip: all of it, or of a very fine one an even sample. `which`: its corners, or null for all; and by their number among those `faces`
 *  (triangles), with their area and how they lie at rest, the way they look in the file, and the joint that has most of each. */
function sheet({ at, corners, order }, rest, holder) {
  const many = order.length / 3, by = many > MOST.faces ? many / MOST.some : 1, all = corners <= MOST.watched, place = new Map(), list = [];
  const of = (v) => { if (all) return v; let i = place.get(v); if (i === undefined) { i = list.length; place.set(v, i); list.push(v); } return i; };
  if (!all) for (let v = 0, step = corners / (MOST.watched / 2); v < corners; v += step) of(Math.floor(v));
  const faces = new Uint32Array(Math.floor(many / by) * 3), n = faces.length / 3, corner = (i) => (all ? i : list[i]), lies = new Float64Array(n * 3), looks = new Float64Array(n * 3), area = new Float64Array(n), joint = new Uint16Array(n), held = new Map();
  let whole = 0;
  for (let i = 0; i < n; i++) {
    const [a, b, c] = [0, 1, 2].map((k) => order[Math.floor(i * by) * 3 + k]);
    faces.set([of(a), of(b), of(c)], i * 3);
    lying(rest, a * 3, b * 3, c * 3, lies, i * 3);
    normal(rest, a * 3, b * 3, c * 3, looks, i * 3);
    area[i] = Math.hypot(looks[i * 3], looks[i * 3 + 1], looks[i * 3 + 2]) / 2;
    // its joints carry it from where it lies in the file, and there it may be turned and of another size
    normal(at, a * 3, b * 3, c * 3, looks, i * 3);
    whole += area[i];
    joint[i] = holder[a];
    held.set(holder[a], (held.get(holder[a]) ?? 0) + area[i]);
  }
  return { which: all ? null : Uint32Array.from(list), watched: all ? corners : list.length, corner, faces, lies, looks, area, joint, whole, held, thinned: Math.max(by, all ? 1 : corners / list.length) };
}
/** Two sides of a triangle by their lengths and how they lie to each other: what of it stays the same however it is turned. */
function lying(p, a, b, c, out, o) {
  const x = p[b] - p[a], y = p[b + 1] - p[a + 1], z = p[b + 2] - p[a + 2], u = p[c] - p[a], v = p[c + 1] - p[a + 1], w = p[c + 2] - p[a + 2];
  out[o] = x * x + y * y + z * z; out[o + 1] = x * u + y * v + z * w; out[o + 2] = u * u + v * v + w * w;
}
function normal(p, a, b, c, out, o) {
  const x = p[b] - p[a], y = p[b + 1] - p[a + 1], z = p[b + 2] - p[a + 2], u = p[c] - p[a], v = p[c + 1] - p[a + 1], w = p[c + 2] - p[a + 2];
  out[o] = y * w - z * v; out[o + 1] = z * u - x * w; out[o + 2] = x * v - y * u;
}
/** Whether a triangle has been turned over: it looks another way (`n`) than its joints would carry it from the way it looks in the file (`looks`). */
function turnedOver({ slotOf, share }, m, v, looks, o, n) {
  let a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, h = 0, i = 0;
  for (let k = v * 4; k < v * 4 + 4; k++) { const w = share[k]; if (w === 0) continue; const s = slotOf[k] * 12; a += w * m[s]; b += w * m[s + 1]; c += w * m[s + 2]; d += w * m[s + 4]; e += w * m[s + 5]; f += w * m[s + 6]; g += w * m[s + 8]; h += w * m[s + 9]; i += w * m[s + 10]; }
  const [x, y, z] = [looks[o], looks[o + 1], looks[o + 2]];
  return ((e * i - f * h) * x + (f * g - d * i) * y + (d * h - e * g) * z) * n[0] + ((h * c - i * b) * x + (i * a - g * c) * y + (g * b - h * a) * z) * n[1] + ((b * f - c * e) * x + (c * d - a * f) * y + (a * e - b * d) * z) * n[2] < 0;
}

/** Of a file from elsewhere nobody says which joints are feet. As orc model finds them (figure/card.blood): what holds the lowest skin, heel and toes as one, and no hem. */
function feetOf(bones, world, holder, rest, corners, low, tall) {
  const holds = new Set();
  for (let v = 0; v < corners; v++) if (rest[v * 3 + 1] <= low + tall * 0.035) holds.add(holder[v]);
  const top = new Map(), hems = new Set();
  for (const j of holds) {
    let best = j;
    for (let u = bones.up[j]; u >= 0; u = bones.up[u]) if (holds.has(u)) { if (world[u * 12 + 7] - low < tall * 0.2) best = u; else hems.add(u); }
    top.set(j, best);
  }
  return [...new Set(top.values())].filter((j) => !hems.has(j)).slice(0, MOST.feet);
}

// --- words ---

const metres = (x) => (x < 0.0995 ? `${Number((x * 1000).toPrecision(2))} mm` : x < 0.995 ? `${Math.round(x * 100)} cm` : `${Number(x.toPrecision(3))} m`), second = (t) => `${Number(t.toFixed(2))} s`;
/** The joints that orc make names by itself: trunk, neck and limbs. Any other one is a line that says its own name, such as a weapon, and what is stiff wants skin of its own. */
const LIVING = /^(?:hips|chest|head|(?:back|neck)\.\d+)$|\.(?:upper|lower|heel|foot|hand)$/;
const alone = (joint, moved) => (moved || LIVING.test(joint) ? '' : 'If it is stiff, such as a weapon, give it a zone of its own, in zone(f, p) and on its line. ');
const skinFix = (moved, joint) => alone(joint, moved) + (moved
  ? 'Turn that joint less, or adjust the skin weights around it in the source model and export it again.'
  : 'Turn that joint less, or give its line a larger thick, so that more skin takes part.');
const WORDS = {
  slides: (f) => [`${f.joint} slides ${f.size} at ${second(f.at)} while it stands`, 'Nothing may ease or turn a foot while it stands: take out what pose adds to that leg. Else slower, or longer legs.'],
  slips: (f) => [`${f.joint} slips ${f.size} at ${second(f.at)} ${f.other ? `on ${f.other}, which it holds` : 'from where it holds on'}`, 'Nothing may move it while it is held: take out what pose adds to that limb, or bring what it holds nearer to its shoulder, for an arm is only so long.'],
  seems: (f) => [`${f.joint} seems to slide ${f.size} at ${second(f.at)} while it is down`],
  hangs: (f) => [`${f.joint} hangs ${f.size} above the ground at ${second(f.at)}, and it should stand there`, 'Carve that foot down to the ground, or make the leg longer. If pose lifts it, take that out.'],
  sole: (f) => [`${f.joint} goes ${f.size} into the ground at ${second(f.at)}`, 'Lift it there, or turn it less.'],
  sinks: (f) => [`the skin at ${f.joint} goes ${f.size} into the ground at ${second(f.at)}`, 'Hold it higher there, or let the body go down less.'],
  stretched: (f, moved) => [`the skin at ${f.joint} is stretched to ${f.much.toFixed(1)} times its area at ${second(f.at)}`, skinFix(moved, f.joint)],
  grown: (f) => [`${f.other} and ${f.joint} pull at one skin, ${f.much.toFixed(1)} times as large as at rest at ${second(f.at)}: they have grown together`, 'Carve them apart: between a hand and a thigh, or a belly and a leg, there has to be room.'],
  coarse: (f) => [`the skin at ${f.joint} crumples at ${second(f.at)}: its triangles are too long to bend there`, 'More triangles: orc make NAME --triangles 25000. Or give the limb some shape, such as a knee and a calf: where it is quite straight, few triangles are left.'],
  squeezed: (f, moved) => [`the skin at ${f.joint} is squeezed to ${Math.max(1, Math.round(f.much * 100))} hundredths of its length at ${second(f.at)}`, skinFix(moved, f.joint)],
  folded: (f, moved) => [`the skin at ${f.joint} folds over at ${second(f.at)}`, alone(f.joint, moved) + 'Turn that joint less, or keep its parts further from each other: the body has to have room where it bends.'],
  flips: (f) => [`${f.joint} turns ${Math.round(f.much)} degrees from one moment to the next at ${second(f.at)}`, 'Give it a key in between. If it still does, say with .Elbow where its elbow points there, and in the keys on both sides.'],
  wrung: (f) => [`${f.joint} is turned ${Math.round(f.much)} degrees against its upper arm at ${second(f.at)}, further than people can`, 'Turn that hand less, or let its elbow point elsewhere with .Elbow.'],
  together: (f) => [`${f.joint} goes ahead together with ${f.other}, on the same side`, 'People swing an arm against the leg of its side: give its .Swing half a round more phase, or leave the arm free.'],
  jumps: (f) => [`it jumps ${f.size} at ${f.joint} where it begins anew`, 'Its last moment has to be its first one again: what pose adds at 1 has to be what it adds at 0.'],
  jolts: (f) => [`${f.joint} jolts where it begins anew: from one moment to the next it goes ${f.size} another way`, 'It has to come to its end as fast as it goes on at its beginning: use whole waves, such as (part * TAU).sin().'],
};
/** Whether a clip goes round and round. One with a speed does. Of the others their maker may say so (`round`), else only the name tells: Idle does, StandUp doesn't. */
export function isRound({ name, speed = 0, round }) {
  if (round !== undefined || speed > 0) return round ?? true;
  const words = String(name).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/);
  return words.some((w) => /^(idles?|stand|standing|breathe?|breathing|walk|walking|run|running|jog|trot|gallop|sprint|loop|cycle|swim|swimming|fly|flying|hover|crawl|sneak)$/.test(w)) && !words.some((w) => /^(up|down|start|begin|stop|end|to|from|in|out|jump|turn|attack|strike|hit|shoot)$/.test(w));
}

// --- arms ---

const DEG = 180 / Math.PI, times = ([a, b, c, d], [x, y, z, w]) => [d * x + a * w + b * z - c * y, d * y - a * z + b * w + c * x, d * z + a * y - b * x + c * w, d * w - a * x - b * y - c * z], undone = ([x, y, z, w]) => [-x, -y, -z, w];
const ownTurn = (local, j) => { const q = [...local.subarray(j * 10 + 3, j * 10 + 7)], long = Math.hypot(...q); return long > 1e-9 ? q.map((x) => x / long) : [0, 0, 0, 1]; };
/** How a joint is turned in the world. */
function worldTurn(bones, local, j) {
  let q = ownTurn(local, j);
  for (let u = bones.up[j]; u >= 0; u = bones.up[u]) q = times(ownTurn(local, u), q);
  return q;
}
/** How far a hand is turned against its upper arm about the length of its forearm, from how it was at rest, in degrees; it doesn't matter how the elbow is bent. */
function wrungBy({ upper, hand, along }, bones, local) {
  const q = times(times(upper, undone(worldTurn(bones, local, upper.j))), times(worldTurn(bones, local, hand.j), undone(hand))), s = q[0] * along[0] + q[1] * along[1] + q[2] * along[2];
  // an elbow bent shut leaves no length to turn about
  if (Math.hypot(s, q[3]) < 0.2) return 0;
  const by = 2 * Math.atan2(s, q[3]) * DEG;
  return Math.abs(by - 360 * Math.round(by / 360));
}
/** Where a joint turns over at once: `turned`, the degrees from each moment to the next. A fast blow has speed before it or after it, and stands in more than two of them.
 *  Gives { much, k }, the worst, or null. `seam`: after the last comes the first. */
function flip(turned, seam) {
  const n = turned.length, of = (k) => (seam ? turned[(k + n) % n] : turned[k] ?? 0);
  let worst = null;
  if (n >= 4) for (let k = 0; k < n; k++) {
    const [before, a, b, after] = [of(k - 1), of(k), of(k + 1), of(k + 2)];
    const one = a >= LIMIT.always || (a >= LIMIT.flips && a > 2 * before && a > 2 * b), two = a + b >= 2 * LIMIT.flips && Math.max(a, b) >= LIMIT.flips && Math.min(a, b) > 2 * Math.max(before, after);
    const much = one ? a : two ? a + b : 0;
    if (much > (worst?.much ?? 0)) worst = { much, k };
  }
  return worst;
}
/** How alike two rows of numbers go, from -1 to 1, and how far each goes. */
function alike(a, b) {
  const mean = (l) => l.reduce((x, y) => x + y, 0) / l.length, [p, q] = [mean(a), mean(b)], sum = (f) => a.reduce((x, _, i) => x + f(a[i] - p, b[i] - q), 0), wide = (l) => l.reduce((x, y) => Math.max(x, y), -Infinity) - l.reduce((x, y) => Math.min(x, y), Infinity);
  return { much: sum((x, y) => x * y) / (Math.sqrt(sum((x) => x * x) * sum((_, y) => y * y)) || 1), wide: [wide(a), wide(b)] };
}
/** What arms do in a clip: `moments`, for each of them how all joints are turned and where they are. */
function armsIn(it, moments, key, own, seam, say) {
  const { bones } = it, steps = moments.length - 1, whole = [];
  // a last moment that comes sooner than the others is no measure
  for (let k = 0; k < steps; k++) if (key(k + 1) - key(k) > 0.4 / RATE) whole.push(k);
  for (const [a, arm] of it.arms.entries()) {
    for (const [i, j] of arm.entries()) {
      const turns = moments.map((m) => m.turns[a][i]), turned = whole.map((k) => 2 * Math.acos(Math.min(1, Math.abs(turns[k].reduce((s, x, o) => s + x * turns[k + 1][o], 0)))) * DEG / ((key(k + 1) - key(k)) * RATE)), worst = flip(turned, seam);
      if (worst) say('flips', j, worst.much, LIMIT.flips, key(whole[worst.k]));
    }
    const [most, at] = moments.reduce(([x, i], m, k) => (m.wrung[a] > x ? [m.wrung[a], k] : [x, i]), [0, 0]);
    if (most > LIMIT.wrung) say('wrung', arm[2], most, LIMIT.wrung, key(at));
    // only who goes on two feet, and only an arm that holds nothing
    const side = it.restAt(arm[0])[0], foot = it.walkers.find((f) => it.restAt(f)[0] * side > 0);
    if (!(own?.speed > 0) || foot === undefined || own.held.some((h) => h.node === arm[2])) continue;
    const { much, wide } = alike(moments.map((m) => m.reach[a]), moments.map((m) => m.steps.get(foot)));
    if (much > LIMIT.together && Math.min(...wide) > LIMIT.swings * it.leg) say('together', arm[2], much, LIMIT.together, 0, foot);
  }
}

// --- one clip ---

function judged(it, clip, own) {
  const { bones, skin, rest, low, tall, holder, name } = it, { end } = clip, found = [], notes = [];
  const say = (kind, joint, amount, limit, at, other = -1) => found.push({ kind, joint: bones.names[joint], other: other < 0 ? null : bones.names[other], much: amount, at, over: amount / limit, size: own ? metres(amount) : `${Number((amount / tall * 100).toPrecision(2))} hundredths of its height` });
  const long = Math.min(end, MOST.seconds), steps = long > 0 ? Math.max(1, Math.ceil(long * RATE - 1e-3)) : 0, count = steps * 2 + 1, key = (k) => (k >= steps ? long : k / RATE), when = (i) => (i % 2 ? (key(i >> 1) + key((i >> 1) + 1)) / 2 : key(i >> 1));
  const work = count * (it.sheet.watched + bones.n * 40 + skin.slots * 10);
  if (work > it.time.left) return { found, notes: [`the clip ${name}: it would take too long, after all the others`] };
  it.time.left -= work;
  if (long < end) notes.push(`the clip ${name} after its first ${MOST.seconds} seconds`);
  // a hand that holds something goes with it, and not with the ground
  const grips = (own?.held ?? []).filter((h) => h.on !== undefined).slice(0, MOST.feet), grip = grips.map(() => new Float32Array(count * 3));
  const stay = own ? [...new Set(own.held.filter((h) => h.on === undefined).map((h) => h.node))] : it.feet, feet = stay.slice(0, MOST.feet), ground = it.ground, series = feet.map(() => new Float32Array(count * (SOLE + 1) * 3)), soles = feet.map((f) => it.sole(f));
  if (stay.length > feet.length || own?.held.length > MOST.held || own?.held.filter((h) => h.on !== undefined).length > grips.length) notes.push(`all that the clip ${name} holds: ${feet.length} joints and ${MOST.held} times are looked at`);
  const seam = isRound(own ?? { name }) && long === end && steps > 3, looked = [];
  if (seam) for (let v = 0, by = Math.max(1, Math.ceil(skin.corners / SEAMS)); v < skin.corners; v += by) looked.push(v);
  const armed = [], ways = new Float32Array(seam ? (steps + 1) * looked.length * 3 : 0);

  const n = bones.n, a = new Float64Array(n * 10), b = new Float64Array(n * 10), half = new Float64Array(n * 10), world = new Float64Array(n * 12), m = new Float64Array(skin.slots * 12), p = new Float32Array(it.sheet.watched * 3), one = new Float32Array(SOLE * 3);
  // the worst of each kind for every joint: how much, when, and which part of all the skin
  const worst = Object.fromEntries(['sinks', 'stretched', 'squeezed', 'folded'].map((k) => [k, { much: new Float64Array(n), at: new Float64Array(n), part: new Float64Array(n) }]));
  const { which, watched, corner, faces, lies, looks, area, joint, whole, held } = it.sheet, now = new Float64Array(3), faced = new Float64Array(3), sums = Object.fromEntries(['stretched', 'squeezed', 'folded'].map((k) => [k, { part: new Float64Array(n), sum: new Float64Array(n) }]));
  let torn = { part: 0, at: 0 };
  const deepest = it.stands ? ground - LIMIT.sinks * it.leg : -Infinity;
  /** The shortest that a line of length 1 on a triangle has become, and how often its own area it has. */
  const strain = (t) => {
    const o = t * 3;
    lying(p, faces[o] * 3, faces[o + 1] * 3, faces[o + 2] * 3, now, 0);
    const det = 4 * area[t] * area[t], grown = Math.max(0, now[0] * now[2] - now[1] * now[1]) / det, half = (lies[o + 2] * now[0] - 2 * lies[o + 1] * now[1] + lies[o] * now[2]) / det / 2, root = Math.sqrt(Math.max(0, half * half - grown));
    return [Math.sqrt(Math.max(0, half - root)), Math.sqrt(grown)];
  };
  const overturned = (t) => { const o = t * 3; normal(p, faces[o] * 3, faces[o + 1] * 3, faces[o + 2] * 3, faced, 0); return turnedOver(skin, m, corner(faces[o]), looks, o, faced); };
  // the lowest skin of the whole leg over each foot: whether it stands on its heel or its toes, it stands
  const legs = feet.map((f) => it.topOf(f)), legOfJoint = Int16Array.from({ length: n }, (_, j) => legs.findIndex((top) => it.under(j, top))), legAt = Int16Array.from({ length: watched }, (_, v) => legOfJoint[holder[corner(v)]]), lowest = legs.map(() => new Float32Array(count).fill(Infinity));
  const look = (local, i) => {
    stand(bones, local, world);
    palette(skin, world, m);
    for (const [f, j] of feet.entries()) {
      placed(skin, m, one, soles[f]);
      const to = i * (SOLE + 1) * 3;
      series[f].set(one.subarray(0, soles[f].length * 3), to);
      for (let k = 0; k < 3; k++) series[f][to + SOLE * 3 + k] = world[j * 12 + 3 + k * 4];
    }
    for (const [g, { node: hand, on }] of grips.entries()) {
      // where it is in the directions of what it holds
      const [h, o] = [hand * 12, on * 12], d = [3, 7, 11].map((k) => world[h + k] - world[o + k]);
      for (let k = 0; k < 3; k++) grip[g][i * 3 + k] = world[o + k] * d[0] + world[o + 4 + k] * d[1] + world[o + 8 + k] * d[2];
    }
    if (i % 2 === 0 && it.arms.length) {
      const ahead = (to, from) => world[to * 12 + 11] - world[from * 12 + 11];
      armed.push({ turns: it.arms.map((arm) => arm.map((j) => ownTurn(local, j))), wrung: it.armsAtRest.map((r) => wrungBy(r, bones, local)), reach: it.arms.map(([upper, , hand]) => ahead(hand, upper)), steps: new Map(it.walkers.map((f) => [f, ahead(f, it.topOf(f))])) });
    }
    if (seam && i % 2 === 0) placed(skin, m, ways.subarray(i / 2 * looked.length * 3, (i / 2 + 1) * looked.length * 3), looked);
    placed(skin, m, p, which);
    const sinks = worst.sinks;
    for (let v = 0; v < watched; v++) { const y = p[v * 3 + 1], leg = legAt[v]; if (!(Math.abs(y) < 1e9)) refuse('it brings its skin to a place that is no number'); if (leg >= 0 && y < lowest[leg][i]) lowest[leg][i] = y; if (y < deepest) { const j = holder[corner(v)]; if (ground - y > sinks.much[j]) { sinks.much[j] = ground - y; sinks.at[j] = when(i); } } }
    if (i % 2) return;      // skin tears where a joint is turned furthest, and that is at a key
    for (const x of Object.values(sums)) { x.part.fill(0); x.sum.fill(0); }
    let wild = 0;
    const add = (kind, j, part, x) => { sums[kind].part[j] += part; sums[kind].sum[j] += part * x; };
    for (let t = 0; t < area.length; t++) {
      if (!(area[t] > 0)) continue;
      const [short, grown] = strain(t);
      if (grown > LIMIT.torn.grown) wild += area[t];
      if (grown > LIMIT.stretched) add('stretched', joint[t], area[t] * (grown - 1), grown);
      if (short < LIMIT.squeezed) add('squeezed', joint[t], area[t], short);
      if (overturned(t)) add('folded', joint[t], area[t], 1);
    }
    if (wild / whole > torn.part) torn = { part: wild / whole, at: when(i) };
    for (const [kind, { part, sum }] of Object.entries(sums)) for (let j = 0; j < n; j++) {
      const share = part[j] / whole, w = worst[kind];
      if (share > w.part[j]) { w.part[j] = share; w.much[j] = sum[j] / part[j]; w.at[j] = when(i); }
    }
  };
  pose(bones, clip, 0, a);
  look(a, 0);
  for (let k = 0; k < steps; k++) {
    pose(bones, clip, key(k + 1), b);
    halfway(a, b, half);
    look(half, k * 2 + 1);
    look(b, k * 2 + 2);
    a.set(b);
  }

  // feet that stand
  for (const [g, { node: hand, on, from, to, slide }] of grips.entries()) {
    let first = -1, most = 0, at = 0;
    const within = (i, lap) => { const s = when(i) / end + lap; return s >= from - NEAR && s <= to + NEAR; };
    // halfway to a moment in which it holds nothing yet, or no more, it is not there either
    for (const lap of isRound(own) ? [0, 1] : [0]) for (let i = lap; i < count; i++) {
      if (!within(i, lap) || (i % 2 !== 0 && !(within(i - 1, lap) && within(i + 1, lap)))) continue;
      if (first < 0) first = i;
      // one that slides may be anywhere along what it holds: only between two moments it has to stay on the straight way from one to the other
      if (slide && i % 2 === 0) continue;
      const far = slide ? aside(grip[g], i) : Math.hypot(...[0, 1, 2].map((k) => grip[g][i * 3 + k] - grip[g][first * 3 + k]));
      if (far > most) [most, at] = [far, when(i)];
    }
    if (most > LIMIT.slips * tall) say('slips', hand, most, LIMIT.slips * tall, at, on);
  }
  if (own) for (const { node, from, to, on } of own.held.slice(0, MOST.held)) {
    if (on !== undefined) continue;
    const f = feet.indexOf(node);
    if (f < 0) continue;
    const spots = [], within = (i, lap) => { const s = when(i) / end + lap; return s >= from - NEAR && s <= to + NEAR; };
    // over the seam it goes on from the beginning. The last moment is the first one again, and halfway to a foot that is lifted already nothing stands
    for (const lap of own.speed > 0 || isRound(own) ? [0, 1] : [0]) for (let i = lap; i < count; i++) if (within(i, lap) && (i % 2 === 0 || (within(i - 1, lap) && within(i + 1, lap)))) spots.push([i, when(i) + lap * end]);
    slid(series[f], soles[f].length, spots, [0, own.speed], ground + 0.01 * it.legOf(node)).forEach(({ much: x, at }) => { if (x > LIMIT.slides * it.legOf(node)) say(it.down.has(node) ? 'slides' : 'slips', node, x, LIMIT.slides * it.legOf(node), at > end ? at - end : at); });
    let high = 0, at = 0;
    for (const [i, t] of spots) { const y = lowest[legs.indexOf(legs[f])][i]; if (y - ground > high && y < Infinity) { high = y - ground; at = t > end ? t - end : t; } }
    if (it.down.has(node) && high > LIMIT.hangs * it.legOf(node)) say('hangs', node, high, LIMIT.hangs * it.legOf(node), at);
  } else for (const [f, node] of feet.entries()) for (const { much: x, at } of seeming(series[f], soles[f].length, steps, key, tall)) if (x > LIMIT.seems * tall) say('seems', node, x, LIMIT.seems * tall, at);

  const isFoot = (j) => feet.some((f) => it.down.has(f) && (it.under(j, f) || bones.up[f] === j)), deep = LIMIT.sinks * it.leg;
  for (const [kind, use] of [['sole', isFoot], ['sinks', (j) => !isFoot(j)]]) { const j = worst.sinks.much.reduce((best, x, i, all) => (x > 0 && use(i) && (best < 0 || x > all[best]) ? i : best), -1); if (j >= 0) say(kind, j, worst.sinks.much[j], deep, worst.sinks.at[j]); }
  // a few torn triangles are nobody's trouble; a patch of them is seen
  /** Why the skin at a joint is so at that second: { other }, a joint from elsewhere that holds it as well, for two parts that touch when they are carved are one skin and go their
   *  own ways; or { coarse }, because most of it is triangles too long to bend. */
  const why = (kind, j, t) => {
    const by = new Map(), so = { stretched: (f) => strain(f)[1] > LIMIT.stretched, squeezed: (f) => strain(f)[0] < LIMIT.squeezed, folded: overturned }[kind];
    let all = 0, long = 0;
    pose(bones, clip, t, a); stand(bones, a, world); palette(skin, world, m); placed(skin, m, p, which);
    for (let f = 0; f < area.length; f++) if (joint[f] === j && area[f] > 0 && so(f)) {
      const o = f * 3;
      all += area[f];
      if (Math.max(lies[o], lies[o + 2], lies[o] + lies[o + 2] - 2 * lies[o + 1]) > (it.size * LIMIT.coarse) ** 2) long += area[f];
      for (let i = 0; i < 3; i++) for (let k = corner(faces[o + i]) * 4, end = k + 4; k < end; k++) { const q = skin.node[skin.slotOf[k]]; if (q !== j && skin.share[k] > 0) by.set(q, (by.get(q) ?? 0) + skin.share[k] * area[f]); }
    }
    // skin runs on from joint to joint, also from a leg to the belly: only one that is far away along the skeleton has no business there
    // (five steps up from each of the two are enough to know that, however long a chain is)
    const list = [...by].sort((x, y) => y[1] - x[1]), near = new Map();
    for (let u = j, n = 0; u >= 0 && n < FAR; u = bones.up[u], n++) near.set(u, n);
    const beside = (q) => { for (let u = q, n = 0; u >= 0 && n < FAR; u = bones.up[u], n++) if (near.has(u) && n + near.get(u) < FAR) return true; return false; };
    return { other: (list.find(([q, x]) => x > list[0][1] * 0.25 && !beside(q)) ?? [-1])[0], coarse: long > all / 2 };
  };
  for (const kind of ['stretched', 'squeezed', 'folded']) {
    // 1 where it begins to be seen
    const { part, much: x, at } = worst[kind], seen = (j) => Math.max(part[j] / LIMIT.patch[kind], part[j] > LIMIT.least ? part[j] * whole / (held.get(j) || Infinity) / LIMIT.most[kind] : 0);
    let j = 0;
    for (let i = 1; i < n; i++) if (seen(i) > seen(j)) j = i;
    if (!(seen(j) > 1)) continue;
    const { other, coarse } = why(kind, j, at[j]);
    say(kind === 'stretched' && other >= 0 ? 'grown' : coarse ? 'coarse' : kind, j, x[j], x[j] / seen(j), at[j], other);
  }
  if (armed.length > 1) armsIn(it, armed, key, own, seam, say);
  if (seam) round(it, looked, ways, steps, key, feet, own, say);
  return { found, notes, torn: torn.part > LIMIT.torn.part ? torn : null };
}

/** How far a sole that stands leaves its print: as far as a quarter of its skin goes at least, or its joint. `ground`: metres a second that the ground goes back, in x and z;
 *  `down`: the height up to which skin touches it. */
function slid(all, many, spots, [gx, gz], down) {
  const ways = [];
  for (let s = 0; s <= many; s++) {
    let print = null, most = 0, at = 0;
    for (const [i, t] of spots) {
      const k = (i * (SOLE + 1) + (s === many ? SOLE : s)) * 3;
      if (s < many && all[k + 1] > down) { print = null; continue; }
      print ??= [all[k], all[k + 2], t];
      const d = Math.hypot(all[k] + gx * (t - print[2]) - print[0], all[k + 2] + gz * (t - print[2]) - print[1]);
      if (d > most) { most = d; at = t; }
    }
    ways.push({ much: most, at });
  }
  const joint = ways.pop(), skin = ways.sort((x, y) => y.much - x.much)[many >> 2];
  return [skin && skin.much > joint.much ? skin : joint];
}
/** The same where nobody says when a foot stands: it does while it is as low as it gets for a tenth of a second, and the ground goes as fast as it mostly does then. */
function seeming(all, many, steps, key, tall) {
  if (!many || steps < 6) return [];
  const y = (i, s) => all[(i * 2 * (SOLE + 1) + s) * 3 + 1], lows = Array.from({ length: steps + 1 }, (_, i) => { let m = Infinity; for (let s = 0; s < many; s++) m = Math.min(m, y(i, s)); return m; }), low = lows.reduce((a, b) => Math.min(a, b)), down = low + tall * 0.01, runs = [], ways = [];
  for (let i = 0, from = -1; i <= steps + 1; i++) if (i <= steps && lows[i] <= down) { if (from < 0) from = i; } else { if (from >= 0 && i - from > 3) runs.push([from, i - 1]); from = -1; }
  for (const [from, to] of runs) for (let i = from; i < to; i++) {
    let s = 0;
    for (let k = 1; k < many; k++) if (Math.max(y(i, k), y(i + 1, k)) < Math.max(y(i, s), y(i + 1, s))) s = k;
    const p = (i * 2 * (SOLE + 1) + s) * 3, q = p + 2 * (SOLE + 1) * 3, dt = key(i + 1) - key(i);
    ways.push([(all[q] - all[p]) / dt, (all[q + 2] - all[p + 2]) / dt]);
  }
  if (!ways.length) return [];
  const mid = [0, 1].map((k) => ways.map((w) => w[k]).sort((a, b) => a - b)[ways.length >> 1]);
  return runs.flatMap(([from, to]) => slid(all, many, Array.from({ length: to - from + 1 }, (_, i) => [(from + i) * 2, key(from + i)]), [-mid[0], -mid[1]], down)).sort((a, b) => b.much - a.much).slice(0, 1);
}
/** Whether a round goes on at its beginning where it ended, and as fast. */
function round(it, looked, ways, steps, key, feet, own, say) {
  const many = looked.length, at = (k, v, x) => ways[(k * many + v) * 3 + x], isLeg = looked.map((v) => feet.some((f) => it.under(it.holder[v], it.topOf(f))));
  // a file from elsewhere may walk away from where it began: that is no jump
  const off = [0, 0, 0];
  if (!own) for (const x of [0, 2]) { for (let v = 0; v < many; v++) off[x] += at(steps, v, x) - at(0, v, x); off[x] /= many; }
  let [far, who] = [0, 0];
  for (let v = 0; v < many; v++) { const d = Math.hypot(...[0, 1, 2].map((x) => at(steps, v, x) - at(0, v, x) - off[x])); if (d > far) [far, who] = [d, v]; }
  if (far > LIMIT.jumps * it.tall) { say('jumps', it.holder[looked[who]], far, LIMIT.jumps * it.tall, 0); return; }
  // a foot stops short whenever it comes down, also just there; nothing else may turn harder at the seam than anywhere else in the round
  for (const legs of [true, false]) {
    let inside = 0, most = 0, which = 0;
    const speed = (k, v, x) => (at(k + 1, v, x) - at(k, v, x)) / (key(k + 1) - key(k));
    for (let v = 0; v < many; v++) if (isLeg[v] === legs) {
      for (let k = 1; k < steps; k++) if (key(k + 1) - key(k) > 0.4 / RATE) inside = Math.max(inside, Math.hypot(...[0, 1, 2].map((x) => speed(k, v, x) - speed(k - 1, v, x))));
      const last = key(steps) - key(steps - 1) > 0.4 / RATE ? steps - 1 : steps - 2, d = Math.hypot(...[0, 1, 2].map((x) => speed(0, v, x) - speed(last, v, x)));
      if (d > most) [most, which] = [d, v];
    }
    if (most > inside * 1.8 && most / RATE > LIMIT.jolts * it.tall) { say('jolts', it.holder[looked[which]], most / RATE, LIMIT.jolts * it.tall, 0); return; }
  }
}

/** Looks at every clip of a figure. `clips`: what orc make knows of its own ones, [{ name, speed, held: [{ node, from, to, on? }], round? }]; without them it goes by the file
 *  alone. Gives { hints, problems, unchecked }: a hint for each thing that is seen, three for a clip at most, the worst first. */
export function movesCheck(bytes, { clips = null } = {}) {
  const hints = [], problems = [], unchecked = [], not = (what) => unchecked.push(`how it moves: ${what}`);
  try {
    const glb = readGlb(bytes), { json } = glb, all = json.animations ?? [];
    if (!all.length) return { hints, problems, unchecked };
    let room = MOST.numbers;
    // many may point at the same numbers: each is read once, and all together have an end
    const had = new Map(), read = (i, wide, what) => {
      if (had.has(i)) { const v = had.get(i); if (v.wide !== wide) refuse(`${what} can't be read`); return v.out; }
      const count = nth(json.accessors, i)?.count;
      if (!Number.isInteger(count) || count < 0 || json.accessors[i].sparse) refuse(`${what} can't be read`);
      room -= count * wide;
      if (room < 0) refuse(`it has more than ${MOST.numbers / 1e6} million numbers`);
      const v = numbers(glb, i, what);
      if (v.wide !== wide) refuse(`${what} can't be read`);
      had.set(i, v);
      return v.out;
    };
    const bones = skeleton(json), skin = skinned(glb, bones, read), it = atRest(bones, skin, clips, all.some((a) => !clips?.some((c) => c.name === a.name)), feetSaid(json)?.map((i) => json.skins[0].joints[i]).filter((j) => index(j, bones.n)).slice(0, MOST.feet), armsSaid(json).filter((arm) => arm.every((j) => index(j, bones.n))));
    const known = new Map((clips ?? []).map((c) => [c.name, c]));
    for (const [i, a] of all.slice(0, MOST.clips).entries()) {
      const name = named(a.name) || `clip ${i}`, own = known.get(a.name) ?? null;
      try {
        const clip = clipOf(json, a, bones, read), { found, notes, torn } = judged({ ...it, name }, clip, own && { ...own, held: own.held.filter((h) => index(h.node, bones.n) && (h.on === undefined || index(h.on, bones.n))), speed: own.speed ?? 0 });
        // a figure that orc made and that is torn like this is none: a remark beside a PASS would hide it
        if (torn && own) problems.push({ where: `the clip ${name}`, what: `it is torn: ${Math.round(torn.part * 100)} hundredths of its skin are stretched to more than ${LIMIT.torn.grown} times their size at ${second(torn.at)}`, fix: 'Look at the sheet. A line may run through the wrong limb, a point may lie far off, or something turns or goes much too far.' });
        for (const f of found.sort((x, y) => y.over - x.over).filter((x, k, list) => list.findIndex((y) => y.kind === x.kind) === k).slice(0, 3)) { const [what, fix] = WORDS[f.kind](f, json.asset?.generator === MOVE_GENERATOR); hints.push({ where: `the clip ${name}`, what, fix: own ? fix : 'Look at the clip, and mend it in the program that made it.' }); }
        notes.forEach(not);
      } catch (e) {
        if (!(e instanceof Refused) && e.name !== 'Stopped') throw e;
        // what orc made itself has to be whole; what is wrong with a file from elsewhere the engine says
        if (clips) problems.push({ where: `the clip ${name}`, what: e.message, fix: 'Look at what pose and figure give for it.' }); else not(`the clip ${name}, for ${e.message}`);
      }
    }
    if (it.sheet.thinned > 1) not(`only every ${Math.ceil(it.sheet.thinned)}th place of its skin is looked at, for it is very fine`);
    // a snake on the ground and a fish in the water look alike from here: without feet nothing tells where the ground is
    const goes = it.feet.length ? [] : (clips ?? []).filter((c) => c.speed > 0 && all.some((a) => a.name === c.name)).map((c) => named(c.name));
    if (goes.length) not(`whether ${goes.slice(0, 4).join(', ')}${goes.length > 4 ? ` and ${goes.length - 4} more` : ''} ${goes.length > 1 ? 'slip or sink' : 'slips or sinks'} into the ground: it has no feet`);
    if (all.length > MOST.clips) not(`${all.length - MOST.clips} of its ${all.length} clips`);
  } catch (e) {
    if (!(e instanceof Refused) && e.name !== 'Stopped') throw e;
    not(e.message);
  }
  return { hints, problems, unchecked };
}

/** The feet that the file itself names, as orc make writes them: numbers of the joints of its first skin, none for a snake or a door. Null when it says nothing that can be
 *  used, for in a file from elsewhere anything may stand there. */
export function feetSaid(json) {
  const said = json.skins?.[0]?.extras?.feet, joints = json.skins?.[0]?.joints ?? [];
  return Array.isArray(said) && said.length <= 256 && said.every((i) => index(i, joints.length)) ? [...new Set(said)] : null;
}
/** The arms that the file itself names, as orc make and orc move write them: of each the joints of its upper arm, its forearm and its hand. None when it says nothing that can be used. */
export function armsSaid(json) {
  const said = json.skins?.[0]?.extras?.arms, joints = json.skins?.[0]?.joints ?? [];
  return Array.isArray(said) && said.length <= 16 && said.every((arm) => Array.isArray(arm) && arm.length === 3 && arm.every((i) => index(i, joints.length)) && new Set(arm).size === 3) ? said.map((arm) => arm.map((i) => joints[i])) : [];
}
/** All that stays the same from clip to clip. `others`: whether there are clips that nothing is known of, as orc move keeps them. */
function atRest(bones, skin, clips, others, said, named) {
  const world = new Float64Array(bones.n * 12), m = new Float64Array(skin.slots * 12), rest = new Float32Array(skin.corners * 3), holder = new Uint16Array(skin.corners);
  stand(bones, bones.rest, world);
  palette(skin, world, m);
  placed(skin, m, rest);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const v of skin.order) for (let k = 0; k < 3; k++) { const x = rest[v * 3 + k]; lo[k] = Math.min(lo[k], x); hi[k] = Math.max(hi[k], x); }
  const low = lo[1], tall = hi[1] - low, size = Math.max(...hi.map((x, k) => x - lo[k]));
  if (!(tall > 0 && tall < 1e9)) refuse('at rest nothing of it has any size');
  for (let v = 0; v < skin.corners; v++) { let k = 0; for (let i = 1; i < 4; i++) if (skin.share[v * 4 + i] > skin.share[v * 4 + k]) k = i; holder[v] = skin.node[skin.slotOf[v * 4 + k]]; }
  // worked out once for each joint that is asked for: a skeleton may be a chain of thousands, and the skin has hundreds of thousands of corners
  const below = new Map(), under = (j, of) => {
    let all = below.get(of);
    if (!all) { all = new Uint8Array(bones.n); all[of] = 1; for (const i of bones.order) if (bones.up[i] >= 0 && all[bones.up[i]]) all[i] = 1; below.set(of, all); }
    return all[j] === 1;
  };
  const held = (clips ?? []).flatMap((c) => c.held.filter((h) => h.on === undefined).map((h) => h.node)).filter((j) => index(j, bones.n));
  const feet = [...new Set([...held, ...(others ? said ?? feetOf(bones, world, holder, rest, skin.corners, low, tall) : [])])], isFoot = new Set(feet);
  // the top of its leg: as far up as no other foot hangs on it (its own heel may be held as well), and no shoulder blade
  const tops = new Map(feet.map((f) => {
    let top = f;
    for (let u = bones.up[f]; u >= 0 && !feet.some((o) => !under(o, top) && under(o, u) && !under(f, o)) && bones.up[u] >= 0; u = bones.up[u]) if (!/\.blade$/.test(bones.names[u])) top = u;
    return [f, top];
  }));
  const y = (j) => world[j * 12 + 7], legOf = (f) => Math.max(y(tops.get(f)) - low, tall * 0.1);
  /** Skin that stands on the ground: the lowest of what hangs on that foot, and not on another one further down. */
  const nearest = new Int32Array(bones.n);
  for (const i of bones.order) nearest[i] = isFoot.has(i) ? i : bones.up[i] < 0 ? -1 : nearest[bones.up[i]];
  const kept = new Map(), sole = (f) => {
    if (kept.has(f)) return kept.get(f);
    const mine = [];
    let least = Infinity;
    for (let v = 0; v < skin.corners; v++) {
      let sum = 0;
      for (let k = v * 4; k < v * 4 + 4; k++) if (skin.share[k] > 0 && nearest[skin.node[skin.slotOf[k]]] === f) sum += skin.share[k];
      if (sum > 0.8) { mine.push(v); least = Math.min(least, rest[v * 3 + 1]); }
    }
    const lowest = mine.filter((v) => rest[v * 3 + 1] <= least + 0.02 * legOf(f)), by = Math.max(1, lowest.length / SOLE), out = Uint32Array.from({ length: Math.min(SOLE, lowest.length) }, (_, i) => lowest[Math.floor(i * by)]);
    kept.set(f, out);
    return out;
  };
  // a hand may be held as well, on a grip or a ladder: what isn't down there at rest is no foot, and has nothing to do with the ground
  const down = feet.filter((f) => { const y = sole(f).reduce((m, v) => Math.min(m, rest[v * 3 + 1]), Infinity); return (y < Infinity ? y : world[f * 12 + 7]) - low < tall * 0.12; });
  const ground = down.reduce((m, f) => sole(f).reduce((k, v) => Math.min(k, rest[v * 3 + 1]), m), Infinity);
  // an arm whose forearm has no length can't be told how it is turned
  const restAt = (j) => [3, 7, 11].map((k) => world[j * 12 + k]), arms = named.filter(([, lower, hand]) => Math.hypot(...restAt(hand).map((x, k) => x - restAt(lower)[k])) > 1e-3 * tall);
  const armsAtRest = arms.map(([upper, lower, hand]) => {
    const way = restAt(hand).map((x, k) => x - restAt(lower)[k]), long = Math.hypot(...way);
    return { upper: Object.assign(worldTurn(bones, bones.rest, upper), { j: upper }), hand: Object.assign(worldTurn(bones, bones.rest, hand), { j: hand }), along: way.map((x) => x / long) };
  });
  const walkers = down.length === 2 && restAt(down[0])[0] * restAt(down[1])[0] < 0 ? down : [];
  return { arms, armsAtRest, walkers, restAt, bones, skin, rest, low, tall, size, holder, under, feet, topOf: (f) => tops.get(f), legOf, leg: down.length ? Math.max(...down.map(legOf)) : tall, sole, ground: ground < Infinity ? ground : low, down: new Set(down), stands: down.length > 1, time: { left: MOST.work }, sheet: sheet(skin, rest, holder) };
}

/** Whether a clip is made for the speed that orc model reads from its feet, for an actor's pace. `card`: what the engine says of the file (figure/card.blood). */
export function paces(clips, card) {
  const said = new Map((card?.clips ?? []).map((c) => [c.name, Number(c.goes)]));
  return (clips ?? []).filter((c) => c.speed > 0 && said.get(c.name) > 0).flatMap((c) => {
    const seen = said.get(c.name) * Number(card.tall), off = seen / c.speed;
    return off > 0.9 && off < 1.1 ? [] : [{ where: `the clip ${plainly(c.name, 64)}`, what: `it is made for ${Number(c.speed.toPrecision(3))} metres a second, and its feet go ${Number(seen.toPrecision(3))}: with the pace that stands above they slide`, fix: 'Something moves the feet that stand: look at what pose adds. Or give the actor the line that orc make prints for it.' }];
  });
}
