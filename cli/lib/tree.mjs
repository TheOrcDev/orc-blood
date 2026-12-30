// The numbers that carve (carve/tree.blood) wrote for a tree, as one .glb: near, middle and far form as three nodes, form_0, form_30 and form_75, that share
// their pictures. The kit shows the one for the distance (kit/plain/season.blood).
import fs from 'node:fs';
import path from 'node:path';
import { GENERATOR } from './pack.mjs';

const FLOAT = 5126, BYTE = 5121, ACROSS = 34962, ORDER = 34963;
/** What a look has to have, and what each picture is. */
const PICTURES = { twig: 'twig.png', turn: 'twig_turn.png', bark: 'bark.jpg', relief: 'bark_relief.jpg', surface: 'bark_surface.jpg', leaf: 'leaf.png', leafturn: 'leaf_turn.png' };

/** What is in the bytes of a part: { autumn: 0xRRGGBB, flat, forms: [{ from, wood, leaves }], loose }, each skin { corners, floats, order }, 14 floats a corner. */
export function formsIn(b) {
  let at = 0;
  const left = (n) => { if (at + n > b.length) throw Error('its numbers are not whole'); }, n = () => { left(4); at += 4; return b.readUInt32LE(at - 4); };
  const skin = () => {
    const corners = n(), many = n(); left(corners * 56 + many * 4);
    const floats = new Float32Array(corners * 14), order = new Uint32Array(many);
    for (let i = 0; i < floats.length; i++) { floats[i] = b.readFloatLE(at); at += 4; }
    for (let i = 0; i < many; i++) { order[i] = b.readUInt32LE(at); at += 4; }
    if (!floats.every(Number.isFinite) || order.some((k) => k >= corners)) throw Error('one of its numbers can\'t be');
    return { corners, floats, order };
  };
  const autumn = n(), flat = n() === 1, out = []; for (let k = n(); k > 0; k--) { left(4); at += 4; const from = b.readFloatLE(at - 4); out.push({ from, wood: skin(), leaves: skin() }); }
  // what falls off: one leaf, a patch of them, and the patch for far away
  const loose = []; for (let k = n(); k > 0; k--) loose.push(skin());
  return { autumn, flat, forms: out, loose };
}

/** `looks`: folders with the pictures, the first that has one gives it. Gives [{ name, bytes, told }]: the tree, one leaf that falls (NAME_leaf) and a patch of them on the ground (NAME_litter). */
export function planted(name, part, looks) {
  const { autumn, flat, forms, loose } = formsIn(part), hex = autumn.toString(16).padStart(6, '0'), season = { name: `season_leaves_${hex}`, colour: 'twig', surface: 'turn', holes: true }, fallen = { ...season, colour: 'leaf', surface: 'leafturn' };
  // without pictures its colours stand in its corners, and the wind where a place in a picture would (kit/README.md, "Wind")
  // no light comes through what lies on the ground
  const lying = { ...fallen, name: `${name} fallen` };
  const bark = flat ? { name: 'solid', bare: true } : { name: `${name} trunk`, colour: 'bark', surface: 'surface', relief: 'relief' };
  return [
    file(name, looks, forms.map(({ from, wood, leaves }) => ({ from, parts: [[wood, bark], [leaves, season]] }))),
    file(`${name}_leaf`, looks, [{ from: 0, parts: [[loose[0], fallen]] }]),
    file(`${name}_litter`, looks, [{ from: 0, parts: [[loose[1], lying]] }, { from: 14, parts: [[loose[2], lying]] }]),
  ];
}
function file(name, looks, forms) {
  const told = [], data = [], materials = new Map(); let at = 0;
  const doc = { asset: { version: '2.0', generator: GENERATOR }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [], images: [], textures: [], samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }] };
  const view = (b, more = {}) => { const pad = Buffer.alloc(-b.length & 3), i = doc.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: b.length, ...more }) - 1; data.push(b, pad); at += b.length + pad.length; return i; };
  const picture = (which) => { const f = looks.map((l) => path.join(l, PICTURES[which])).find((l) => fs.existsSync(l)); if (!f) throw Error(`there is no ${PICTURES[which]} for it`); return { index: doc.textures.push({ sampler: 0, source: doc.images.push({ name: which, mimeType: /png$/.test(f) ? 'image/png' : 'image/jpeg', bufferView: view(fs.readFileSync(f)) }) - 1 }) - 1 }; };
  const material = (m) => {
    if (materials.has(m)) return materials.get(m);
    // COLOR_0's fourth is never below 0.6: whoever knows nothing of the season still shows every leaf
    if (m.bare) { materials.set(m, doc.materials.push({ name: m.name, pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.9 } }) - 1); return materials.get(m); }
    const surface = picture(m.surface), i = doc.materials.push({ name: m.name, pbrMetallicRoughness: { baseColorTexture: picture(m.colour), metallicRoughnessTexture: surface, metallicFactor: 0, roughnessFactor: 1 }, ...(m.relief && { normalTexture: picture(m.relief), occlusionTexture: surface }), ...(m.holes && { alphaMode: 'MASK', alphaCutoff: 0.3, doubleSided: true }) }) - 1;
    materials.set(m, i); return i;
  };
  const put = (s, material, bare) => {
    // place, normal, place in the picture and wind as they are; the colour in four bytes
    const step = 44, b = Buffer.alloc(s.corners * step), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < s.corners; i++) {
      const c = s.floats.subarray(i * 14, i * 14 + 14);
      for (let k = 0; k < 10; k++) { const fine = k < 3 ? 4096 : k < 6 ? 512 : 0; b.writeFloatLE(fine ? Math.round(c[k] * fine) / fine : c[k], i * step + k * 4); }
      for (let k = 0; k < 3; k++) { const x = b.readFloatLE(i * step + k * 4); lo[k] = Math.min(lo[k], x); hi[k] = Math.max(hi[k], x); }
      for (let k = 0; k < 4; k++) b[i * step + 40 + k] = Math.round(Math.max(0, Math.min(1, c[10 + k])) * 255);
    }
    const v = view(b, { target: ACROSS, byteStride: step }), acc = (byteOffset, componentType, type, more = {}) => doc.accessors.push({ bufferView: v, byteOffset, componentType, count: s.corners, type, ...more }) - 1;
    const attributes = { POSITION: acc(0, FLOAT, 'VEC3', { min: lo, max: hi }), NORMAL: acc(12, FLOAT, 'VEC3'), TEXCOORD_0: acc(bare ? 32 : 24, FLOAT, 'VEC2'), ...(!bare && { TEXCOORD_1: acc(32, FLOAT, 'VEC2') }), COLOR_0: acc(40, BYTE, 'VEC4', { normalized: true }) };
    const few = s.corners < 65536, order = few ? Uint16Array.from(s.order) : s.order;
    return { attributes, material, indices: doc.accessors.push({ bufferView: view(Buffer.from(order.buffer, order.byteOffset, order.byteLength), { target: ORDER }), componentType: few ? 5123 : 5125, count: s.order.length, type: 'SCALAR' }) - 1 };
  };
  for (const { from, parts } of forms) {
    const called = `form_${Math.round(from)}`, some = parts.filter(([s]) => s.order.length);
    doc.scenes[0].nodes.push(doc.nodes.push({ name: called, mesh: doc.meshes.push({ name: called, primitives: some.map(([s, m]) => put(s, material(m), m.bare)) }) - 1 }) - 1);
    told.push(`${name}, from ${Math.round(from)} m on: ${some.map(([s, m]) => `${s.order.length / 3} triangles of ${m.name}`).join(', ')}`);
  }
  doc.buffers.push({ byteLength: at });
  const j = Buffer.from(JSON.stringify(doc)), json = Buffer.concat([j, Buffer.alloc(-j.length & 3, 32)]), bin = Buffer.concat(data), head = Buffer.alloc(20), mid = Buffer.alloc(8);
  head.write('glTF'); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + json.length + bin.length, 8); head.writeUInt32LE(json.length, 12); head.write('JSON', 16);
  mid.writeUInt32LE(bin.length, 0); mid.write('BIN\0', 4);
  return { name, bytes: Buffer.concat([head, json, mid, bin]), told };
}
