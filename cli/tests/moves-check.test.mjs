// What orc says of how a figure moves: one that goes as it should is silent, and the same one broken in one place is told in words. Needs no tools.
import assert from 'node:assert/strict';
import { MOVE_GENERATOR } from '../lib/skeleton.mjs';
import { test } from 'node:test';
import { isRound, movesCheck, paces } from '../lib/moves-check.mjs';

/** A figure as a .glb. `joints`: [{ name, up, at }]; `skin`: [{ at, on: [[joint, share]..] }]; `clips`: [{ name, seconds, by: { joint: (part) => [x, y, z] }, turn: { joint: (part) => [x, y, z, w] } }]. */
function figure({ joints, skin, triangles, clips }, change = () => {}) {
  const json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0, joints.length] }], nodes: [], meshes: [], skins: [], animations: [], accessors: [], bufferViews: [], buffers: [] }, bins = [];
  let long = 0;
  const put = (array, type, componentType, count) => { const b = Buffer.from(array.buffer, array.byteOffset, array.byteLength); json.bufferViews.push({ buffer: 0, byteOffset: long, byteLength: b.length }); const pad = Buffer.alloc(-b.length & 3); bins.push(b, pad); long += b.length + pad.length; return json.accessors.push({ bufferView: json.bufferViews.length - 1, componentType, count, type }) - 1; };
  const floats = (list, type, wide) => put(Float32Array.from(list.flat()), type, 5126, list.flat().length / wide);
  joints.forEach((j, i) => { const from = j.up < 0 ? [0, 0, 0] : joints[j.up].at, children = joints.flatMap((c, k) => (c.up === i ? [k] : [])); json.nodes.push({ name: j.name, translation: j.at.map((x, a) => x - from[a]), ...(children.length && { children }) }); });
  json.nodes.push({ name: 'body', mesh: 0, skin: 0 });
  json.skins.push({ joints: joints.map((_, i) => i), inverseBindMatrices: floats(joints.map(({ at: [x, y, z] }) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -x, -y, -z, 1]), 'MAT4', 16) });
  const four = (on, k) => [0, 1, 2, 3].map((i) => on[i]?.[k] ?? 0);
  json.meshes.push({ primitives: [{ attributes: { POSITION: floats(skin.map((v) => v.at), 'VEC3', 3), JOINTS_0: put(Uint16Array.from(skin.flatMap((v) => four(v.on, 0))), 'VEC4', 5123, skin.length), WEIGHTS_0: floats(skin.map((v) => four(v.on, 1)), 'VEC4', 4) }, indices: put(Uint32Array.from(triangles.flat()), 'SCALAR', 5125, triangles.length * 3) }] });
  for (const { name, seconds, by = {}, turn = {} } of clips) {
    const many = Math.round(seconds * 30), parts = Array.from({ length: many + 1 }, (_, k) => k / many), input = floats(parts.map((t) => t * seconds), 'SCALAR', 1), samplers = [], channels = [];
    for (const [path, all, wide] of [['translation', by, 3], ['rotation', turn, 4]]) for (const [who, way] of Object.entries(all)) {
      const node = joints.findIndex((j) => j.name === who), rest = path === 'translation' ? json.nodes[node].translation : [0, 0, 0, 0];
      channels.push({ sampler: samplers.push({ input, output: floats(parts.map((t) => way(t).map((x, a) => x + rest[a])), wide === 3 ? 'VEC3' : 'VEC4', wide) }) - 1, target: { node, path } });
    }
    json.animations.push({ name, samplers, channels });
  }
  json.buffers.push({ byteLength: long });
  change(json);
  const words = Buffer.from(JSON.stringify(json)), text = Buffer.concat([words, Buffer.alloc(-words.length & 3, 32)]), bin = Buffer.concat(bins), u32 = (...n) => Buffer.from(Uint32Array.from(n).buffer);
  return Buffer.concat([u32(0x46546c67, 2, 28 + text.length + bin.length, text.length, 0x4e4f534a), text, u32(bin.length, 0x004e4942), bin]);
}

// Two legs of a metre under a trunk, and a tail behind it. It looks to +z.
const JOINTS = [['hips', -1, [0, 1, 0]], ['leg.L.upper', 0, [0.2, 0.95, 0]], ['leg.L.foot', 1, [0.2, 0.05, 0]], ['leg.R.upper', 0, [-0.2, 0.95, 0]], ['leg.R.foot', 3, [-0.2, 0.05, 0]], ['tail', 0, [0, 1.2, -0.3]]].map(([name, up, at]) => ({ name, up, at })), [LEFT, RIGHT, TAIL] = [2, 4, 5];
const SKIN = [], TRIANGLES = [];
/** A square pipe from `a` to `b`, closed at both ends; `on`: what holds it at 0 to 1 of its way; `side`: triangles beside each other on each side. */
function pipe(a, b, r, rings, on, skin = SKIN, triangles = TRIANGLES, side = 1) {
  const first = skin.length, along = [0, 1, 2].map((k) => b[k] - a[k]), flat = Math.abs(along[1]) > Math.abs(along[2]), n = side * 4;
  const ring = Array.from({ length: n }, (_, i) => { const u = (i % side) / side * 2 - 1; return [[u, -1], [1, u], [-u, 1], [-1, -u]][Math.floor(i / side)].map((x) => x * r); });
  for (let i = 0; i <= rings; i++) for (const [u, v] of ring) skin.push({ at: [0, 1, 2].map((k) => a[k] + along[k] * i / rings + (k === 0 ? u : k === (flat ? 2 : 1) ? v : 0)), on: on(i / rings) });
  for (let i = 0; i < rings; i++) for (let k = 0; k < n; k++) { const [p, q] = [first + i * n + k, first + i * n + (k + 1) % n]; triangles.push([p, q, q + n], [p, q + n, p + n]); }
  for (const e of [first, first + rings * n]) for (let k = 1; k + 1 < n; k++) triangles.push([e, e + k, e + k + 1]);
}
pipe([0, 0.95, 0], [0, 1.9, 0], 0.25, 8, () => [[0, 1]]);
for (const [foot, x] of [[LEFT, 0.2], [RIGHT, -0.2]]) pipe([x, 0, 0], [x, 1, 0], 0.06, 12, (u) => { const s = Math.max(0, Math.min(1, (u - 0.1) / 0.8)); return s === 0 ? [[foot, 1]] : s === 1 ? [[0, 1]] : [[foot, 1 - s], [0, s]]; });
pipe([0, 1.2, -0.2], [0, 1.2, -0.9], 0.05, 10, (u) => { const s = Math.min(1, u * 4); return s === 0 ? [[0, 1]] : s === 1 ? [[TAIL, 1]] : [[TAIL, s], [0, 1 - s]]; });

const SPEED = 1, LONG = 0.8, DUTY = 0.6, part = (t) => t - Math.floor(t), smooth = (u) => u * u * (3 - 2 * u);
/** What nobody may do to a foot that stands. */
const eased = (_, s, half) => half - 2 * half * smooth(s);
/** Still at first, and then all at once. */
const late = (_, s, half) => half - 2 * half * s ** 4;
/** A foot that comes down at `down`: while it stands it goes back as fast as the ground, then it is lifted and brought forward. */
const step = (down, stood = (z) => z, lift = () => 0) => (t) => {
  const a = part(t - down + 1e-9), half = SPEED * LONG * DUTY / 2;
  if (a <= DUTY) return [0, lift(a / DUTY), stood(half - SPEED * LONG * a, a / DUTY, half)];
  const u = (a - DUTY) / (1 - DUTY);
  return [0, 0.12 * Math.sin(Math.PI * u), -half + 2 * half * smooth(u)];
};
const HELD = [{ node: LEFT, from: 0, to: DUTY }, { node: RIGHT, from: 0.5, to: 0.5 + DUTY }], WALK = { name: 'Walk', speed: SPEED, held: HELD };
/** The walk, with something in it changed. The hips go up and down, and the feet that hang on them make up for it. */
const walk = ({ left = step(0), right = step(0.5), hips = (t) => [0, 0.01 * Math.sin(4 * Math.PI * t), 0], by = {}, turn = {} } = {}, change) => {
  const foot = (way) => (t) => way(t).map((x, k) => x - hips(t)[k]);
  return figure({ joints: JOINTS, skin: SKIN, triangles: TRIANGLES, clips: [{ name: 'Walk', seconds: LONG, by: { 'leg.L.foot': foot(left), 'leg.R.foot': foot(right), hips, ...by }, turn }] }, change);
};
const told = (bytes, clips = [WALK]) => movesCheck(bytes, { clips }).hints.map((h) => `${h.where}: ${h.what}`);
/** One clip that no foot is held in. */
const one = (name, more) => figure({ joints: JOINTS, skin: SKIN, triangles: TRIANGLES, clips: [{ name, seconds: 1, ...more }] }), free = (name, more = {}) => [{ name, speed: 0, held: [], ...more }];
/** An arm of a metre that lies along z, with one joint in its middle; `soft`: over which part of it the skin goes from the one joint to the other. */
const arm = (soft, turn, thick = 0.08, side = 1, rings = 60, change) => {
  const skin = [], triangles = [];
  pipe([0, 1, -0.5], [0, 1, 0.5], thick, rings, (u) => { const s = Math.max(0, Math.min(1, (u - 0.5) / soft + 0.5)); return s === 0 ? [[0, 1]] : s === 1 ? [[1, 1]] : [[1, s], [0, 1 - s]]; }, skin, triangles, side);
  return figure({ joints: [{ name: 'upper', up: -1, at: [0, 1, -0.5] }, { name: 'lower', up: 0, at: [0, 1, 0] }], skin, triangles, clips: [{ name: 'Bend', seconds: 1, turn: { lower: turn } }] }, change);
};
const about = (x, y, z, degrees) => { const a = degrees * Math.PI / 360; return [x * Math.sin(a), y * Math.sin(a), z * Math.sin(a), Math.cos(a)]; };

test('a figure that walks as it should is silent, with what orc make knows of it and without', () => {
  assert.deepEqual(movesCheck(walk(), { clips: [WALK] }), { hints: [], problems: [], unchecked: [] });
  assert.deepEqual(movesCheck(walk()), { hints: [], problems: [], unchecked: [] });
});

test('a walk that nothing is known of is looked at, too, beside a clip that no foot is held in', () => {
  const both = (left) => walk({ left }, (j) => { j.animations.push({ ...j.animations[0], name: 'Wave' }); }), clips = free('Wave');
  assert.match(told(both(step(0, late)), clips).join('\n'), /^the clip Walk: leg\.L\.foot seems to slide/m);
  assert.deepEqual(told(both(step(0)), clips), []);
});

test('a foot that is eased while it stands slides', () => {
  const slow = walk({ left: step(0, eased) }), [only, ...more] = told(slow);
  assert.match(only, /^the clip Walk: leg\.L\.foot slides 4\d mm at 0\.\d+ s while it stands$/);
  assert.deepEqual(more, []);
  assert.match(movesCheck(slow, { clips: [WALK] }).hints[0].fix, /slower, or longer legs/);
  // the right one stands over the seam: there it has to be found, too
  assert.match(told(walk({ right: step(0.5, eased) }))[0], /leg\.R\.foot slides/);
  // the skin may slide where its joint does not
  assert.match(told(walk({ turn: { 'leg.L.foot': (t) => about(0, 1, 0, part(t) < DUTY ? 60 * smooth(t / DUTY) : 60 * (1 - smooth((t - DUTY) / (1 - DUTY)))) } }))[0], /leg\.L\.foot slides/);
  // nobody says of a strange file when a foot stands, nor how long its metre is
  assert.match(told(walk({ left: step(0, late) }), null).join(), /leg\.L\.foot seems to slide \d+ hundredths of its height at 0\.\d+ s while it is down/);
});

test('a paw in the ground, one that hangs over it, and a tail that drags', () => {
  assert.match(told(walk({ left: step(0, undefined, (s) => -0.05 * Math.sin(Math.PI * s)) })).join('\n'), /^the clip Walk: leg\.L\.foot goes 50 mm into the ground at 0\.2\d* s$/);
  assert.match(told(walk({ left: step(0, undefined, (s) => 0.05 * Math.sin(Math.PI * s)) })).join('\n'), /^the clip Walk: leg\.L\.foot hangs 50 mm above the ground at 0\.2\d* s, and it should stand there$/);
  assert.match(told(walk({ turn: { tail: () => about(1, 0, 0, -70) } })).join('\n'), /^$/, 'a tail that hangs is no fault');
  assert.match(told(one('Bow', { by: { hips: (t) => [0, -0.98 * Math.sin(Math.PI * t), 0], 'leg.L.foot': (t) => [0, 0.98 * Math.sin(Math.PI * t), 0], 'leg.R.foot': (t) => [0, 0.98 * Math.sin(Math.PI * t), 0] } }), [WALK, ...free('Bow')]).join('\n'), /the skin at hips goes 6\d mm into the ground at 0\.5 s/);
});

test('a hand that holds on to something is no foot, and a file may say what its feet are', () => {
  const hold = (way) => figure({ joints: JOINTS, skin: SKIN, triangles: TRIANGLES, clips: [{ name: 'Climb', seconds: 1, by: { tail: way } }] }), clips = [WALK, { name: 'Climb', speed: 0, round: false, held: [{ node: TAIL, from: 0, to: 1 }] }];
  assert.deepEqual(told(hold(() => [0, 0, 0]), clips), [], 'it doesn\'t hang over the ground');
  assert.match(told(hold((t) => [0.1 * t, 0, 0]), clips).join(), /^the clip Climb: tail slips 10 cm at 1 s from where it holds on$/);
  // a snake says that it has no feet: then nothing seems to slide, and what can't be used is passed over
  const says = (feet) => movesCheck(walk({ left: step(0, late) }, (j) => { j.skins[0].extras = { feet }; })).hints.map((h) => h.what).join();
  assert.equal(says([]), '');
  assert.match(says([LEFT, RIGHT]), /leg\.L\.foot seems to slide/);
  for (const odd of [[99], [-1], ['0'], 'feet', { length: 3 }, [LEFT, null], Array(1e5).fill(0)]) assert.match(says(odd), /leg\.L\.foot seems to slide/, String(odd).slice(0, 20));
});

test('a hand that holds something goes with it, and is told of when it slips', () => {
  const joints = [['hips', -1, [0, 1, 0]], ['arm', 0, [0.3, 1.4, 0]], ['hand', 1, [0.3, 1, 0.3]], ['sword', 0, [0, 1.2, 0.4]]].map(([name, up, at]) => ({ name, up, at })), skin = [], triangles = [];
  pipe([0, 0, 0], [0, 1.8, 0], 0.2, 8, () => [[0, 1]], skin, triangles);
  pipe([0.3, 1.4, 0], [0.3, 1, 0], 0.05, 4, () => [[2, 1]], skin, triangles);
  // the sword turns about its own place, and the hand goes round with it: beside it stands still, in the world it doesn't
  const from = [0.3, -0.2, -0.1], with_ = (slip) => (t) => { const a = Math.PI / 2 * t, [x, y, z] = [from[0] + slip * t, from[1], from[2]]; return [0 + x * Math.cos(a) - y * Math.sin(a) - 0.3, 1.2 + x * Math.sin(a) + y * Math.cos(a) - 1, 0.4 + z - 0.3]; };
  const swing = (slip) => figure({ joints, skin, triangles, clips: [{ name: 'Swing', seconds: 1, by: { hand: with_(slip) }, turn: { sword: (t) => about(0, 0, 1, 90 * t) } }] }), clips = [{ name: 'Swing', speed: 0, round: false, held: [{ node: 2, from: 0, to: 1, on: 3 }] }];
  assert.deepEqual(told(swing(0), clips), []);
  assert.deepEqual(told(swing(0.05), clips), ['the clip Swing: hand slips 50 mm at 1 s on sword, which it holds']);
  assert.match(told(swing(0), [{ ...clips[0], held: [{ node: 2, from: 0, to: 1 }] }]).join(), /hand slips .* from where it holds on/, 'and without `on` it has to stand in the world');
  // it takes hold and lets go between two moments: halfway to a hand that is still elsewhere nothing is held
  const held = with_(0), grabs = (t) => held(t).map((x, i) => x + (i === 0 && (t < 0.35 || t > 0.65) ? 0.3 : 0));
  const late = figure({ joints, skin, triangles, clips: [{ name: 'Swing', seconds: 1, by: { hand: grabs }, turn: { sword: (t) => about(0, 0, 1, 90 * t) } }] });
  assert.deepEqual(told(late, [{ ...clips[0], held: [{ node: 2, from: 0.35, to: 0.65, on: 3 }] }]).filter((x) => x.includes('slips')), []);
});

test('a hand that slides along what it holds is told of only when it leaves it between two moments', () => {
  const joints = [['hips', -1, [0, 1, 0]], ['arm', 0, [0.3, 1.4, 0]], ['hand', 1, [0.3, 1, 0.3]], ['shaft', 0, [0, 1.2, 0.4]]].map(([name, up, at]) => ({ name, up, at })), skin = [], triangles = [];
  pipe([0, 0, 0], [0, 1.8, 0], 0.2, 8, () => [[0, 1]], skin, triangles);
  pipe([0.3, 1.4, 0], [0.3, 1, 0], 0.05, 4, () => [[2, 1]], skin, triangles);
  const held = (more) => [{ name: 'Swing', speed: 0, round: false, held: [{ node: 2, from: 0, to: 1, on: 3, ...more }] }];
  // the shaft lies along x and turns about its own place; the hand is so far along it, faster and slower
  const along = (t) => 0.3 + 0.1 * (1 - Math.cos(Math.PI * t)), beside = (t, turn, off = 0) => { const [x, y] = [along(t), off], [c, s] = [Math.cos(turn), Math.sin(turn)]; return [x * c - y * s - 0.3, 1.2 + x * s + y * c - 1, 0.1]; };
  const swing = (by, turn = () => 0) => figure({ joints, skin, triangles, clips: [{ name: 'Swing', seconds: 1, by: { hand: by }, turn: { shaft: (t) => about(0, 0, 1, turn(t)) } }] });
  const slow = (t) => 40 * t, clean = swing((t) => beside(t, slow(t) * Math.PI / 180), slow);
  assert.deepEqual(told(clean, held({ slide: true })), [], 'along the shaft it may go');
  assert.match(told(clean, held({})).join(), /hand slips \d+ cm at 1 s on shaft/, 'one that holds on at one place may not');
  // within one moment the shaft turns by 60 degrees, and the hand is blended straight: it cuts across, and only halfway it is off the shaft
  const jump = (t) => (t > 0.51 ? 60 : 0), cut = told(swing((t) => beside(t, jump(t) * Math.PI / 180), jump), held({ slide: true })).filter((x) => x.includes('slips'));
  assert.equal(cut.length, 1);
  assert.match(cut[0], /^the clip Swing: hand slips \d+ mm at 0\.52 s on shaft, which it holds$/);
});

test('of what goes over the ground without feet it says that it can\'t see whether that slips or sinks', () => {
  const wave = { by: { tail: (t) => [0.05 * Math.sin(2 * Math.PI * t), 0, 0] } }, snake = (...names) => figure({ joints: JOINTS, skin: SKIN, triangles: TRIANGLES, clips: names.map((name) => ({ name, seconds: 1, ...wave })) }), clip = (name, speed) => ({ name, speed, round: true, held: [] });
  assert.deepEqual(movesCheck(snake('Creep', 'Rest'), { clips: [clip('Creep', 0.9), clip('Rest', 0)] }), { hints: [], problems: [], unchecked: ['how it moves: whether Creep slips or sinks into the ground: it has no feet'] });
  assert.deepEqual(movesCheck(snake('A', 'B', 'C', 'D', 'E', 'F'), { clips: ['A', 'B', 'C', 'D', 'E', 'F'].map((n) => clip(n, 1)) }).unchecked, ['how it moves: whether A, B, C, D and 2 more slip or sink into the ground: it has no feet']);
  // what stays where it is, and what has feet, gives no such word
  assert.deepEqual(movesCheck(snake('Rest'), { clips: [clip('Rest', 0)] }).unchecked, []);
  assert.deepEqual(movesCheck(walk(), { clips: [WALK] }).unchecked, []);
});

test('a round that jumps at its seam, in place or in speed; what plays once may end where it likes', () => {
  assert.match(told(walk({ hips: (t) => [0, 0, 0.1 * t] })).join('\n'), /the clip Walk: it jumps 10 cm at \S+ where it begins anew/);
  const bob = { by: { tail: (t) => [0, 0.12 * Math.sin(Math.PI * t), 0] } };
  assert.match(told(one('Idle', bob), free('Idle')).join('\n'), /^the clip Idle: tail jolts where it begins anew: from one moment to the next it goes \d+ mm another way$/);
  assert.deepEqual(told(one('Idle', { by: { tail: (t) => [0, 0.06 * Math.sin(2 * Math.PI * t), 0] } }), free('Idle')), [], 'a whole wave goes on');
  const away = { by: { tail: (t) => [0, 0.1 * t, 0] } };
  assert.deepEqual(told(one('Strike', away), free('Strike')), []);
  assert.match(told(one('Strike', away), free('Strike', { round: true })).join(), /it jumps/);
  assert.deepEqual(told(one('Idle', away), free('Idle', { round: false })), []);
  assert.deepEqual(['Idle', 'walkCycle', 'Run_2', 'tail loop', 'StandUp', 'Jump', 'WalkStart', 'Runaway', 'Wave', ''].map((name) => isRound({ name })), [true, true, true, true, false, false, false, false, false, false]);
});

test('orc move suggests adjusting the imported skin when a joint squeezes it', () => {
  const turn = (t) => about(0, 0, 1, 179 * Math.sin(Math.PI * t));
  const advice = (change) => movesCheck(arm(0.9, turn, 0.08, 4, 60, change), { clips: free('Bend') })
    .hints.find((h) => h.what.includes('squeezed')).fix;
  const moved = advice((doc) => { doc.asset.generator = MOVE_GENERATOR; });
  assert.match(moved, /Turn that joint less.*skin weights.*source/);
  assert.doesNotMatch(moved, /thick/);
  assert.match(advice(), /thick/);
  // A line with a name of its own may be a weapon, and for that a zone is the cure. A limb never is one.
  const called = (name) => advice((doc) => { for (const n of doc.nodes) if (n.name === 'upper' || n.name === 'lower') n.name = name(n.name); });
  assert.match(called((n) => (n === 'upper' ? 'hammer' : 'axe')), /^If it is stiff, .* give it a zone of its own/);
  assert.doesNotMatch(called((n) => `arm.L.${n}`), /zone/);
  assert.doesNotMatch(moved, /zone/);
});

test('a joint that is torn off, and one that is turned over', () => {
  assert.match(told(one('Lash', { by: { tail: (t) => [0, 0, -0.9 * Math.sin(Math.PI * t)] } }), free('Lash')).join('\n'), /^the clip Lash: the skin at (tail|hips) is stretched to \d+\.\d times its area at 0\.\d+ s$/);
  const bend = (way, most) => (t) => about(...way, most * Math.sin(Math.PI * t));
  assert.match(told(arm(0.24, bend([1, 0, 0], 130), 0.2, 4), free('Bend')).join('\n'), /^the clip Bend: the skin at (upper|lower) folds over at 0\.\d+ s$/m);
  assert.match(told(arm(0.9, bend([0, 0, 1], 179), 0.08, 4), free('Bend')).join('\n'), /^the clip Bend: the skin at (upper|lower) is squeezed to \d+ hundredths of its length at 0\.\d+ s$/m);
  // orc make leaves few triangles on a limb that is quite straight
  assert.match(told(arm(0.1, bend([1, 0, 0], 130), 0.08, 1, 3), free('Bend')).join('\n'), /^the clip Bend: the skin at (upper|lower) crumples at 0\.\d+ s: its triangles are too long to bend there$/m);
  assert.deepEqual(told(arm(0.4, bend([1, 0, 0], 80)), free('Bend')), [], 'an elbow may bend');
  assert.deepEqual(told(arm(0.4, bend([0, 0, 1], 60)), free('Bend')), [], 'and a wrist may turn');
});

/** The same figure, but its skin lies in the file a quarter turned and in centimetres, and the matrices of its joints bring it back, as files from elsewhere often have it. */
function laidOtherwise(bytes) {
  const b = Buffer.from(bytes), json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()), bin = 28 + b.readUInt32LE(12), from = (k) => bin + json.bufferViews[json.accessors[k].bufferView].byteOffset;
  const places = json.meshes[0].primitives[0].attributes.POSITION, binds = json.skins[0].inverseBindMatrices;
  for (let i = 0, o = from(places); i < json.accessors[places].count; i++, o += 12) { const [x, y, z] = [0, 4, 8].map((k) => b.readFloatLE(o + k)); [z * 100, y * 100, -x * 100].forEach((v, k) => b.writeFloatLE(v, o + k * 4)); }
  for (let i = 0, o = from(binds); i < json.accessors[binds].count; i++, o += 64) [0, 0, 0.01, 0, 0, 0.01, 0, 0, -0.01, 0, 0, 0].forEach((v, k) => b.writeFloatLE(v, o + k * 4));
  return b;
}
test('how the skin lies in the file makes no difference: neither to what is well nor to what folds', () => {
  const bend = (most) => (t) => about(1, 0, 0, most * Math.sin(Math.PI * t));
  for (const [bytes, clips] of [[walk(), [WALK]], [arm(0.4, bend(80)), free('Bend')], [arm(0.24, bend(130), 0.2, 4), free('Bend')]]) assert.deepEqual(told(laidOtherwise(bytes), clips), told(bytes, clips));
});

test('a figure that orc made and that is torn to pieces is no figure: a problem, not a remark', () => {
  // both feet fly off by metres, as when a movement lands on the wrong joint: the skin of the legs, a metre long, goes with them
  const off = (way) => (t) => [way * 5 * Math.sin(Math.PI * t), 0, 5 * Math.sin(Math.PI * t)], torn = one('Scatter', { by: { 'leg.L.foot': off(1), 'leg.R.foot': off(-1) } });
  const { problems } = movesCheck(torn, { clips: free('Scatter') });
  assert.equal(problems.length, 1);
  assert.match(problems[0].what, /^it is torn: \d+ hundredths of its skin are stretched to more than 4 times their size at 0\.\d+ s$/);
  // of a file from elsewhere nobody knows what it is meant to be: there it stays a remark
  assert.deepEqual(movesCheck(torn).problems, []);
  assert.deepEqual(movesCheck(walk(), { clips: [WALK] }).problems, []);
  // legs drawn out to twice their length are bad, and still a figure: that is a remark
  const long = (t) => [0, -Math.sin(Math.PI * t), 0];
  assert.deepEqual(movesCheck(one('Long', { by: { 'leg.L.foot': long, 'leg.R.foot': long } }), { clips: free('Long') }).problems, []);
});

test('two parts that have grown together are both named, and not only the joint they hang on', () => {
  const skin = [], triangles = [];
  // a hand that touches a thigh; the hips have a larger share in the skin there than the hand
  pipe([0, 1, -0.5], [0, 1, 0.5], 0.08, 20, (u) => (u < 0.5 ? [[1, 0.6], [0, 0.4]] : [[5, 0.6], [0, 0.4]]), skin, triangles);
  const grown = figure({ joints: [['hips', -1], ['thigh', 0], ['chest', 0], ['arm', 2], ['elbow', 3], ['hand', 4]].map(([name, up]) => ({ name, up, at: [0, 1, 0] })), skin, triangles, clips: [{ name: 'Swing', seconds: 1, by: { hand: (t) => [0, 0, 0.8 * Math.sin(Math.PI * t)] } }] });
  const { hints: [{ what, fix }] } = movesCheck(grown, { clips: free('Swing') });
  assert.match(what, /^(hand and thigh|thigh and hand) pull at one skin, \d+\.\d times as large as at rest at 0\.\d+ s: they have grown together$/);
  assert.match(fix, /Carve them apart/);
});

test('three things for a clip at most, the worst first', () => {
  const all = told(walk({ left: step(0, eased, (s) => -0.3 * Math.sin(Math.PI * s)), hips: (t) => [0, 0, 0.1 * t], by: { tail: (t) => [0, 0, -2 * Math.sin(Math.PI * t)] } }));
  assert.equal(all.length, 3, all.join('\n'));
  assert.match(all[0], /into the ground/);
});

test('the speed of a clip against what orc model reads from its feet', () => {
  const card = (goes) => ({ tall: '2', clips: [{ name: 'Walk', goes }, { name: 'Idle', goes: '' }] });
  assert.deepEqual(paces([WALK, ...free('Idle')], card('0.5')), []);
  assert.match(paces([WALK], card('0.35'))[0].what, /made for 1 metres a second, and its feet go 0\.7/);
  assert.deepEqual([paces(null, card('0.5')), paces([WALK], undefined)], [[], []]);
});

/** `work` may take so many ms of computing time, on a computer that does the piece of work in here in 100 ms or less. A slower one, or one that is hot, gets as much more
 *  as it takes longer for that piece just before and after, ten times at the most. Waiting for others doesn't count. Gives what `work` gives. */
function within(most, work) {
  const computing = (f) => { const from = process.cpuUsage(), out = f(), { user, system } = process.cpuUsage(from); return [(user + system) / 1000, out]; };
  const piece = () => {
    const at = new Float64Array(3e5), by = new Map();
    let sum = 0;
    for (let round = 0; round < 12; round++) for (let i = 0; i < at.length; i++) { at[i] = Math.hypot(i % 7, round, at[(i * 31) % at.length]) % 9; sum += at[i]; }
    for (let i = 0; i < 2e5; i++) by.set(i % 5e4, [i, sum]);
    return JSON.stringify([...by]).length;
  };
  const quickest = () => Math.min(...[1, 2, 3].map(() => computing(piece)[0]));
  const before = quickest(), [took, out] = computing(work), slower = Math.min(10, Math.max(1, (before + quickest()) / 2 / 100));
  assert.ok(took < most * slower, `${Math.round(took)} ms of computing, and ${Math.round(most * slower)} are allowed here`);
  return out;
}

test('a broken or a wicked file is not looked at, says so, and takes no time', () => {
  const none = (change, what, clips = null) => { const from = performance.now(), { hints, problems, unchecked } = movesCheck(walk({}, change), { clips }); assert.deepEqual([hints, problems], [[], []], String(what)); assert.match(unchecked.join('\n'), what); assert.ok(performance.now() - from < 2000, String(what)); };
  none((j) => { j.nodes[5].children = [0]; }, /in a ring/);
  none((j) => { j.nodes[1].children = [2, 4]; }, /a joint hangs on two others/);
  none((j) => { j.nodes[2].children = [99]; }, /isn't there/);
  none((j) => { j.skins[0].joints[2] = 77; }, /its skin names a joint that isn't there/);
  none((j) => { j.skins[0].joints.length = 2; }, /a corner hangs on a joint that isn't there/);
  none((j) => { j.meshes[0].primitives[0].attributes.WEIGHTS_0 = j.meshes[0].primitives[0].attributes.JOINTS_0; j.accessors[j.meshes[0].primitives[0].attributes.JOINTS_0].bufferView = undefined; }, /hangs on no joint/);
  none((j) => { j.accessors[j.meshes[0].primitives[0].indices].count = 4e9; }, /at most/);
  none((j) => { j.accessors[j.meshes[0].primitives[0].attributes.POSITION].count = 1e9; }, /at most/);
  none((j) => { j.nodes[1].translation = [0, null, 0]; }, /./);
  none((j) => { j.nodes[1].matrix = Array(16).fill(0); delete j.nodes[1].translation; }, /matrices/);
  assert.deepEqual(movesCheck(walk({}, (j) => { j.nodes.at(-1).matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 9, 9, 9, 1]; })).unchecked, [], 'where the skin lies says nothing');
  none((j) => { j.nodes = Array.from({ length: 1e5 }, () => ({})); }, /at most 4096/);
  none((j) => { for (const s of j.animations[0].samplers) s.output = 1e9; }, /the clip Walk, for/);
  none((j) => { j.animations[0].channels.push(j.animations[0].channels[0]); }, /one twice/);
  none((j) => { j.animations[0].channels[0].target.node = -1; }, /the clip Walk, for/);
  // what orc has made itself and can't be read is a fault, and not only unseen
  assert.match(movesCheck(walk({}, (j) => { j.animations[0].channels[0].target.node = 88; }), { clips: [WALK] }).problems[0].what, /isn't there/);
  // and whatever stands in whichever place of its description, the check comes to an end with an answer
  const places = [], look = (x, way) => { if (x && typeof x === 'object') for (const k of Object.keys(x)) { places.push([...way, k]); look(x[k], [...way, k]); } };
  walk({}, (j) => { delete j.asset; j.skins[0].extras = { feet: [LEFT] }; look(j, []); });
  assert.ok(places.length > 150);
  for (const [i, way] of places.entries()) for (const odd of ['toString', { toString: 1 }, -1, null].filter((_, k) => k === i % 4 || k === (i + 1) % 4)) {
    const bytes = walk({}, (j) => { j.skins[0].extras = { feet: [LEFT] }; let at = j; for (const k of way.slice(0, -1)) at = at[k]; at[way.at(-1)] = odd; });
    assert.doesNotThrow(() => movesCheck(bytes, { clips: i % 3 ? null : [WALK] }), `${way.join('.')} = ${JSON.stringify(odd)}`);
  }
  // a skin that nobody wears names a joint far away for a foot
  const { problems, hints } = movesCheck(walk({}, (j) => { j.skins.unshift({ joints: [999999], extras: { feet: [0] } }); for (const n of j.nodes) if (n.skin !== undefined) n.skin = 1; }));
  assert.deepEqual([problems, hints], [[], []]);
  // many that point at the same large numbers are read once, and a chain may be long
  none((j) => { j.accessors.push({ componentType: 5126, count: 4.9e6, type: 'VEC4' }, { componentType: 5126, count: 4.9e6, type: 'VEC4', byteOffset: 0 }); j.animations[0].samplers[0].output = j.accessors.length - 1; j.animations[0].samplers[1].output = j.accessors.length - 2; }, /the clip Walk, for/);
  const chain = walk({}, (j) => { const n = j.nodes.length; for (let i = 0; i < 4000; i++) j.nodes.push(i < 3999 ? { children: [n + i + 1] } : {}); j.scenes[0].nodes.push(n); });
  assert.deepEqual(movesCheck(chain).unchecked, []);
  for (const name of ['__proto__', 'constructor', '\u001b[2J\u0007red']) {
    const { hints } = movesCheck(walk({ left: step(0, late) }, (j) => { j.animations[0].name = name; j.nodes[2].name = name; }));
    assert.equal(hints.length, 1, name);
    assert.doesNotMatch(JSON.stringify(hints), /\\u00(1b|07)/);
  }
  // skin with very many corners at the end of a chain of thousands of joints, all of them low enough for feet
  const deep = Array.from({ length: 4000 }, (_, i) => ({ name: `j${i}`, up: i - 1, at: [i % 2 ? 0.2 : -0.2, 0.01, 0] })), wide = { skin: [], triangles: [] };
  for (let i = 0; i < 390000; i++) wide.skin.push({ at: [i % 2 ? 0.2 : -0.2, i % 3 ? 0 : 1, i / 390000], on: [3999, 3998, 3997, 3996].map((j) => [j, 0.25]) });
  for (let i = 0; i + 2 < 390000; i += 3) wide.triangles.push([i, i + 1, i + 2]);
  const long = figure({ joints: deep, ...wide, clips: [{ name: 'Walk', seconds: 0.5, by: { j1: (t) => [0, 0, t] } }] });
  within(3e3, () => movesCheck(long));
  // skin that hangs mostly on the next joint, and a little on each of thousands in another chain: none of them is worth a walk along both
  const pull = { joints: [{ name: 'root', up: -1, at: [0, 1, 0] }, ...Array.from({ length: 4000 }, (_, i) => ({ name: `c${i}`, up: i % 2000 ? i : 0, at: [0, 1, 0] }))], skin: [], triangles: [] };
  for (let i = 0; i < 4000; i++) for (let k = 0; k < 3; k++) pull.skin.push({ at: [k === 1 ? 0.1 : 0, 1 + (k === 2 ? 0.1 : 0), i / 4000], on: k ? [[1999, 0.7], ...[0, 1, 2].map((q) => [2001 + (i * 6 + k * 3 + q) % 2000, 0.1])] : [[2000, 1]] });
  for (let i = 0; i < 4000; i++) pull.triangles.push([i * 3, i * 3 + 1, i * 3 + 2]);
  const pulled = figure({ ...pull, clips: ['A', 'B', 'C'].map((name) => ({ name, seconds: 0.2, by: { c1999: (t) => [5 * t, 0, 0] } })) }), { hints: [torn] } = within(2e3, () => movesCheck(pulled));
  assert.match(torn.what, /the skin at c1999 crumples/);
  // a hundred clips of twenty seconds have an end, too
  const from = performance.now(), many = figure({ joints: Array.from({ length: 1000 }, (_, i) => ({ name: `j${i}`, up: i - 1, at: [0, 1 + i / 1000, 0] })), skin: SKIN.map(({ at }) => ({ at, on: [[0, 1]] })), triangles: TRIANGLES, clips: Array.from({ length: 100 }, (_, i) => ({ name: `Nod ${i}`, seconds: 20, by: { j1: (t) => [0, 0, 0.01 * Math.sin(6.28 * t)] } })) });
  assert.match(movesCheck(many).unchecked.join('\n'), /the clip Nod \d+: it would take too long, after all the others/);
  assert.ok(performance.now() - from < 60e3);
  assert.match(movesCheck(Buffer.from('nothing')).unchecked.join(), /no \.glb/);
  assert.deepEqual(movesCheck(figure({ joints: JOINTS, skin: SKIN, triangles: TRIANGLES, clips: [] })), { hints: [], problems: [], unchecked: [] });
});

// The two legs with two arms that hang down: upper arm, forearm, hand.
const ARMED = [...JOINTS, ...[['L', 0.3], ['R', -0.3]].flatMap(([side, x], i) => [['upper', 0, 1.7], ['lower', 6 + i * 3, 1.4], ['hand', 7 + i * 3, 1.1]].map(([part, up, y]) => ({ name: `arm.${side}.${part}`, up, at: [x, y, 0] })))];
const armed = (clip, arms = [[6, 7, 8], [9, 10, 11]]) => figure({ joints: ARMED, skin: SKIN, triangles: TRIANGLES, clips: [{ seconds: 1, ...clip }] }, (j) => { j.skins[0].extras = { arms }; });
/** A joint that turns by so many degrees from each moment to the next, from the tenth on. */
const by = (...steps) => (t) => about(1, 0, 0, steps.slice(0, Math.max(0, Math.round(t * 30) - 10)).reduce((x, y) => x + y, 0));
const wave = (turn, arms) => told(armed({ name: 'Wave', turn }, arms), free('Wave'));

test('an arm that turns over at once is told of, also when it takes two moments, and a fast blow is not', () => {
  assert.deepEqual(wave({ 'arm.L.upper': by(60) }), ['the clip Wave: arm.L.upper turns 60 degrees from one moment to the next at 0.33 s']);
  assert.deepEqual(wave({ 'arm.R.lower': by(8, 75, 65, 7) }), ['the clip Wave: arm.R.lower turns 140 degrees from one moment to the next at 0.37 s']);
  assert.match(wave({ 'arm.L.hand': by(60, 110, 60) }).join(), /^the clip Wave: arm\.L\.hand turns 110 degrees/);
  for (const steps of [[40], [10, 25, 38, 38, 20], [30, 50, 50, 40, 20], [20, 38, 46], [44, 44]]) assert.deepEqual(wave({ 'arm.L.upper': by(...steps) }), [], steps.join());
  assert.deepEqual(wave({ tail: by(60) }).filter((x) => /degrees/.test(x)), [], 'only arms');
});

test('a hand that is turned further than people can is told of, however much of it the forearm takes and the elbow bends', () => {
  const twist = (most) => (t) => about(0, 1, 0, most * t), says = ['the clip Wave: arm.L.hand is turned 120 degrees against its upper arm at 1 s, further than people can'];
  assert.deepEqual(wave({ 'arm.L.hand': twist(120) }), says);
  assert.deepEqual(wave({ 'arm.L.hand': twist(-60), 'arm.L.lower': twist(-60) }), says);
  assert.deepEqual(wave({ 'arm.L.hand': twist(120), 'arm.L.lower': (t) => about(1, 0, 0, -90 * t), 'arm.L.upper': (t) => about(0, 0, 1, 70 * t), hips: (t) => about(0, 1, 0, 80 * t) }), says);
  assert.deepEqual(wave({ 'arm.L.hand': twist(90) }), []);
  assert.deepEqual(wave({ 'arm.L.lower': (t) => about(1, 0, 0, -140 * t), 'arm.L.upper': (t) => about(0, 1, 0, 120 * t) }), []);
});

test('an arm that swings with the leg of its side is told of, and none that holds something or hardly moves', () => {
  const foot = { 'leg.L.foot': step(0), 'leg.R.foot': step(0.5) }, swing = (much) => (t) => about(1, 0, 0, much * Math.cos(2 * Math.PI * t));
  const walks = (left, right, own = WALK) => told(armed({ name: 'Walk', seconds: LONG, by: foot, turn: { 'arm.L.upper': swing(left), 'arm.R.upper': swing(right) } }), [own]);
  assert.deepEqual(walks(25, -25), [], 'as people walk');
  assert.deepEqual(walks(-25, -25), ['the clip Walk: arm.L.hand goes ahead together with leg.L.foot, on the same side']);
  assert.deepEqual(walks(-3, -3), []);
  assert.deepEqual(walks(-25, -25, { ...WALK, held: [...HELD, { node: 8, on: 0, from: 0, to: 0.01 }] }).filter((x) => /together/.test(x)), []);
});

test('what stands for arms in a file from elsewhere may be anything, and then nothing is said of them', () => {
  const turn = { 'arm.L.upper': by(60) };
  for (const arms of [null, 'arms', 7, { length: 1 }, [null], ['constructor'], [[6, 7]], [[6, 7, 99]], [[6, 6, 8]], [[6.5, 7, 8]], [[6, 7, -1]], [[6, 7, 8], 'x'], Array(17).fill([6, 7, 8])]) assert.deepEqual(wave(turn, arms), [], JSON.stringify(arms));
  assert.equal(wave(turn, [[6, 7, 8]]).length, 1);
});
