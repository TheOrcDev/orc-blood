// Adversarial and round-trip tests for cli/lib/skeleton.mjs: broken .glb files, non-plain rests/scales, copyright, alignment.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readGlb } from '../lib/glb.mjs';
import { MAX_CREDITS, MOVE_GENERATOR, applyMoves, decodeMoves, encodeRest, readSkeleton } from '../lib/skeleton.mjs';

/** Packs a JSON object and optional BIN buffer into a valid 4-byte-aligned .glb. */
export function makeGlb(json, bin = Buffer.alloc(0)) {
  const jRaw = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonChunk = Buffer.concat([jRaw, Buffer.alloc(-jRaw.length & 3, 0x20)]);
  const binChunk = Buffer.concat([bin, Buffer.alloc(-bin.length & 3)]);
  const hasBin = bin.length > 0 || (json.buffers?.length ?? 0) > 0;
  const total = 12 + 8 + jsonChunk.length + (hasBin ? 8 + binChunk.length : 0);
  const head = Buffer.alloc(20);
  head.write('glTF', 0, 'latin1');
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(total, 8);
  head.writeUInt32LE(jsonChunk.length, 12);
  head.write('JSON', 16, 'latin1');
  if (!hasBin) return Buffer.concat([head, jsonChunk]);
  const binHead = Buffer.alloc(8);
  binHead.writeUInt32LE(binChunk.length, 0);
  binHead.write('BIN\0', 4, 'latin1');
  return Buffer.concat([head, jsonChunk, binHead, binChunk]);
}

/** Minimal valid skinned .glb with configurable nodes, skin, copyright, animations, and raw bin length. */
function minimalSkinned({ nodes, joints, copyright, asset, animations, extraBin = 0, ibms } = {}) {
  // 3 vertices: positions (36 B) + normals (36 B) + joints u8x4 (12 B) + weights f32x4 (48 B) + indices u16x3 (6 B) + pad
  const pos = Buffer.from(new Float32Array([0, 0, 0, 0.2, 0, 0, 0, 1, 0]).buffer);
  const nrm = Buffer.from(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]).buffer);
  const j0 = Buffer.from(new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0]).buffer);
  const w0 = Buffer.from(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]).buffer);
  const idx = Buffer.from(new Uint16Array([0, 1, 2]).buffer); // 6 bytes
  const pad2 = Buffer.alloc(2);
  const jointList = joints ?? [0, 1];
  const ibmBuf = ibms ?? Buffer.from(new Float32Array(jointList.flatMap(() => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])).buffer);
  const tail = Buffer.alloc(extraBin);
  const bin = Buffer.concat([pos, nrm, j0, w0, idx, pad2, ibmBuf, tail]);
  const ibmOff = pos.length + nrm.length + j0.length + w0.length + idx.length + pad2.length;
  const doc = {
    asset: { version: '2.0', generator: 'Other Tool', ...(copyright !== undefined ? { copyright } : {}), ...asset },
    scene: 0,
    scenes: [{ nodes: [0, (nodes?.length ?? 2)] }],
    nodes: [
      ...(nodes ?? [{ name: 'hips', translation: [0, 1, 0], children: [1] }, { name: 'chest', translation: [0, 0.4, 0] }]),
      { name: 'body', mesh: 0, skin: 0 },
    ],
    skins: [{ joints: jointList, inverseBindMatrices: 5 }],
    meshes: [{
      name: 'body',
      primitives: [{ attributes: { POSITION: 0, NORMAL: 1, JOINTS_0: 2, WEIGHTS_0: 3 }, indices: 4 }],
    }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [0.2, 1, 0] },
      { bufferView: 1, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 2, componentType: 5121, count: 3, type: 'VEC4' },
      { bufferView: 3, componentType: 5126, count: 3, type: 'VEC4' },
      { bufferView: 4, componentType: 5123, count: 3, type: 'SCALAR' },
      { bufferView: 5, componentType: 5126, count: jointList.length, type: 'MAT4' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 36 },
      { buffer: 0, byteOffset: 72, byteLength: 12 },
      { buffer: 0, byteOffset: 84, byteLength: 48 },
      { buffer: 0, byteOffset: 132, byteLength: 6 },
      { buffer: 0, byteOffset: ibmOff, byteLength: ibmBuf.length },
    ],
    buffers: [{ byteLength: bin.length }],
    ...(animations ? { animations } : {}),
  };
  return { doc, bin, bytes: makeGlb(doc, bin) };
}

/** Encodes a binary moves.bin payload for applyMoves tests. */
function makeMovesBin(clips, arms = []) {
  const parts = [];
  const u32 = (...xs) => { const b = Buffer.alloc(xs.length * 4); xs.forEach((x, i) => b.writeUInt32LE(x >>> 0, i * 4)); return b; };
  const f32 = (...xs) => { const b = Buffer.alloc(xs.length * 4); xs.forEach((x, i) => b.writeFloatLE(x, i * 4)); return b; };
  const text = (s) => { const b = Buffer.from(s, 'utf8'); return [u32(b.length), b]; };
  parts.push(u32(clips.length));
  for (const c of clips) {
    parts.push(...text(c.name), f32(c.seconds, c.speed ?? 0, c.lands ?? 0), u32(c.round ?? 1, c.moments, (c.held ?? []).length));
    for (const [j, from, to, on = -1, slide = false] of c.held ?? []) parts.push(u32(j), f32(from, to), u32((on >= 0 ? on + 1 : 0) + (slide ? 0x80000000 : 0)));
    parts.push(u32(c.tracks.length));
    for (const tr of c.tracks) {
      const flags = (tr.pos ? 1 : 0) | (tr.quat ? 2 : 0);
      parts.push(u32(tr.joint, flags));
      if (tr.pos) parts.push(f32(...tr.pos.flat()));
      if (tr.quat) parts.push(f32(...tr.quat.flat()));
    }
  }
  parts.push(u32(arms.length, ...arms.flat()));
  return Buffer.concat(parts);
}

/** Evaluates glTF node world transforms at keyframe k directly from an output .glb (independent forward-kinematics check). */
function evalGlbAt(glbBytes, clipIdx, keyIdx) {
  const { json, bin } = readGlb(glbBytes);
  const dv = new DataView(bin.buffer, bin.byteOffset, bin.length);
  const readAcc = (idx) => {
    const a = json.accessors[idx], v = json.bufferViews[a.bufferView];
    const w = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type], base = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), stride = v.byteStride ?? w * 4;
    return Array.from({ length: a.count }, (_, i) => Array.from({ length: w }, (__, k) => dv.getFloat32(base + i * stride + k * 4, true)));
  };
  const anim = json.animations[clipIdx];
  const trs = json.nodes.map((n) => ({
    t: n.translation ? [...n.translation] : [0, 0, 0],
    r: n.rotation ? [...n.rotation] : [0, 0, 0, 1],
    s: n.scale ? [...n.scale] : [1, 1, 1],
  }));
  for (const ch of anim.channels) {
    const vals = readAcc(anim.samplers[ch.sampler].output);
    if (ch.target.path === 'translation') trs[ch.target.node].t = vals[keyIdx];
    if (ch.target.path === 'rotation') trs[ch.target.node].r = vals[keyIdx];
  }
  const parent = new Int32Array(json.nodes.length).fill(-1);
  json.nodes.forEach((n, i) => (n.children ?? []).forEach((c) => { parent[c] = i; }));
  const order = [];
  json.nodes.forEach((_, i) => { if (parent[i] === -1) order.push(i); });
  for (let h = 0; h < order.length; h++) for (const c of json.nodes[order[h]].children ?? []) order.push(c);
  const mul4 = (a, b) => {
    const o = new Array(16).fill(0);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
    return o;
  };
  const toM = ({ t, r: [x, y, z, w], s }) => [
    (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
    2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
    2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
  const world = new Array(json.nodes.length);
  for (const u of order) world[u] = parent[u] >= 0 ? mul4(world[parent[u]], toM(trs[u])) : toM(trs[u]);
  return world;
}

test('broken .glb framing, chunk lengths, external URIs, strides and alignment are refused', () => {
  const { doc, bin, bytes } = minimalSkinned();
  assert.doesNotThrow(() => readSkeleton(bytes));

  // Bad magic, bad version, truncated, trailing garbage, unaligned chunk length, unknown chunk
  assert.throws(() => readSkeleton(Buffer.from('not a glb at all here')), /no \.glb/);
  const badVer = Buffer.from(bytes); badVer.writeUInt32LE(1, 4);
  assert.throws(() => readSkeleton(badVer), /glTF 1/);
  assert.throws(() => readSkeleton(bytes.subarray(0, bytes.length - 4)), /header length/);
  assert.throws(() => readSkeleton(Buffer.concat([bytes, Buffer.alloc(4)])), /extra bytes/);
  const badChunkAlign = Buffer.from(bytes); badChunkAlign.writeUInt32LE(badChunkAlign.readUInt32LE(12) - 1, 12);
  assert.throws(() => readSkeleton(badChunkAlign), /multiple of 4/);
  const badChunkType = Buffer.from(bytes); badChunkType.writeUInt32LE(0x12345678, 16);
  assert.throws(() => readSkeleton(badChunkType), /first chunk is not JSON/);

  // Deep JSON nesting DoS
  const deep = Buffer.from('['.repeat(100) + ']'.repeat(100));
  const deepPad = Buffer.concat([deep, Buffer.alloc(-deep.length & 3, 0x20)]);
  const deepHead = Buffer.alloc(20);
  deepHead.write('glTF'); deepHead.writeUInt32LE(2, 4); deepHead.writeUInt32LE(20 + deepPad.length, 8); deepHead.writeUInt32LE(deepPad.length, 12); deepHead.write('JSON', 16);
  assert.throws(() => readSkeleton(Buffer.concat([deepHead, deepPad])), /deeper than 64/);

  // Prototype pollution key in JSON
  const protoRaw = Buffer.from('{"asset":{"version":"2.0"},"__proto__":{"polluted":1}}');
  const protoPad = Buffer.concat([protoRaw, Buffer.alloc(-protoRaw.length & 3, 0x20)]);
  const protoHead = Buffer.alloc(20);
  protoHead.write('glTF'); protoHead.writeUInt32LE(2, 4); protoHead.writeUInt32LE(20 + protoPad.length, 8); protoHead.writeUInt32LE(protoPad.length, 12); protoHead.write('JSON', 16);
  assert.throws(() => readSkeleton(Buffer.concat([protoHead, protoPad])), /__proto__/);

  // External buffer.uri and image.uri
  const extBuf = structuredClone(doc); extBuf.buffers[0].uri = 'secret.bin';
  assert.throws(() => readSkeleton(makeGlb(extBuf, bin)), /points outside the file/);
  const extImg = structuredClone(doc); extImg.images = [{ uri: 'file:///etc/passwd' }];
  assert.throws(() => readSkeleton(makeGlb(extImg, bin)), /image points outside the file/);

  // BufferView out of bounds and invalid byteStride
  const badView = structuredClone(doc); badView.bufferViews[0].byteLength = 999999;
  assert.throws(() => readSkeleton(makeGlb(badView, bin)), /runs past the buffer/);
  const badStride = structuredClone(doc); badStride.bufferViews[0].byteStride = 6;
  assert.throws(() => readSkeleton(makeGlb(badStride, bin)), /invalid byteStride/);
  const narrowStride = structuredClone(doc); narrowStride.bufferViews[0].byteStride = 8; // < VEC3 f32 (12 B)
  assert.throws(() => readSkeleton(makeGlb(narrowStride, bin)), /wider than byteStride/);

  // Accessor misalignment and overrun
  const unaligned = structuredClone(doc); unaligned.accessors[0].byteOffset = 2;
  assert.throws(() => readSkeleton(makeGlb(unaligned, bin)), /not aligned/);
  const unalignedView = structuredClone(doc); unalignedView.bufferViews[0].byteOffset = 2; unalignedView.bufferViews[0].byteLength = 36;
  assert.throws(() => readSkeleton(makeGlb(unalignedView, bin)), /not aligned/);
  const overrun = structuredClone(doc); overrun.accessors[0].count = 10;
  assert.throws(() => readSkeleton(makeGlb(overrun, bin)), /reads past its bufferView/);

  // Huge uint32 chunk length overflow attempt, unknown required extension, bad sparse accessor, NaN IBM
  const hugeChunk = Buffer.from(bytes); hugeChunk.writeUInt32LE(0xfffffffc, 12);
  assert.throws(() => readSkeleton(hugeChunk), /runs past the end/);
  const draco = structuredClone(doc); draco.extensionsRequired = ['KHR_draco_mesh_compression'];
  assert.throws(() => readSkeleton(makeGlb(draco, bin)), /requires extension/);
  const badSparse = structuredClone(doc); badSparse.accessors[0].sparse = { count: 99, indices: { bufferView: 4, componentType: 5123 }, values: { bufferView: 0 } };
  assert.throws(() => readSkeleton(makeGlb(badSparse, bin)), /sparse count/);
  const nanIbm = Buffer.from(new Float32Array(32).fill(NaN).buffer);
  assert.throws(() => readSkeleton(minimalSkinned({ ibms: nanIbm }).bytes), /inverseBindMatrices has a non-finite/);
  const badAnim = structuredClone(doc); badAnim.animations = [{ name: 'Bad', samplers: [{ input: 99, output: 0 }], channels: [] }];
  assert.throws(() => readSkeleton(makeGlb(badAnim, bin)), /sampler points to a missing accessor/);
});

test('node cycles, dual parents, deep chains without recursion, matrices, bad scales/quats and prototype names', () => {
  const { doc, bin } = minimalSkinned();

  // A matrix beside the three that it stands for
  const mat = structuredClone(doc); mat.nodes[0].matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  assert.throws(() => readSkeleton(makeGlb(mat, bin)), /has a matrix that is more than a place, a turn and a size/);

  // Self-cycle and 2-node cycle
  const selfCyc = structuredClone(doc); selfCyc.nodes[0].children = [0];
  assert.throws(() => readSkeleton(makeGlb(selfCyc, bin)), /own child/);
  const cyc = structuredClone(doc); cyc.nodes[1].children = [0];
  assert.throws(() => readSkeleton(makeGlb(cyc, bin)), /cycle/);

  // Dual parent
  const dual = structuredClone(doc); dual.nodes[2].children = [1];
  assert.throws(() => readSkeleton(makeGlb(dual, bin)), /two parents/);

  // Zero scale, cascaded tiny scale (singular world matrix), non-unit rotation, NaN/huge translation
  const zeroScale = structuredClone(doc); zeroScale.nodes[0].scale = [1, 0, 1];
  assert.throws(() => readSkeleton(makeGlb(zeroScale, bin)), /zero, infinite, or extreme scale/);
  const tinyScale = structuredClone(doc); tinyScale.nodes[0].scale = [1e-5, 1e-5, 1e-5]; tinyScale.nodes[1].scale = [1e-6, 1e-6, 1e-6];
  assert.throws(() => readSkeleton(makeGlb(tinyScale, bin)), /squeezed flat or singular/);
  const badQuat = structuredClone(doc); badQuat.nodes[0].rotation = [0, 0, 0, 0];
  assert.throws(() => readSkeleton(makeGlb(badQuat, bin)), /not a unit quaternion/);
  const bigTrans = structuredClone(doc); bigTrans.nodes[0].translation = [1e9, 0, 0];
  assert.throws(() => readSkeleton(makeGlb(bigTrans, bin)), /broken translation/);

  // Too many joints (> 256)
  const manyNodes = Array.from({ length: 257 }, (_, i) => ({ name: `j${i}`, ...(i === 0 ? { children: Array.from({ length: 256 }, (__, k) => k + 1) } : {}) }));
  const manyJoints = Array.from({ length: 257 }, (_, i) => i);
  assert.throws(() => readSkeleton(minimalSkinned({ nodes: manyNodes, joints: manyJoints }).bytes), /at most 256/);

  // Disconnected 3-node cycle
  const cyc3 = structuredClone(doc);
  cyc3.nodes.push({ name: 'a', children: [4] }, { name: 'b', children: [5] }, { name: 'c', children: [3] });
  assert.throws(() => readSkeleton(makeGlb(cyc3, bin)), /cycle/);

  // Duplicate and invalid joint names (control characters / empty)
  const dupName = structuredClone(doc); dupName.nodes[1].name = 'hips';
  assert.throws(() => readSkeleton(makeGlb(dupName, bin)), /two joints are called hips/);
  const badName = structuredClone(doc); badName.nodes[1].name = 'chest\x1b[31m';
  assert.throws(() => readSkeleton(makeGlb(badName, bin)), /invalid name/);

  // Spaces, Mixamo colons, and Object.prototype names like "__proto__" as joint names are safe via Map
  const protoJoint = structuredClone(doc); protoJoint.nodes[0].name = '__proto__'; protoJoint.nodes[1].name = 'mixamorig:LeftFoot';
  const skProto = readSkeleton(makeGlb(protoJoint, bin));
  assert.deepEqual(skProto.joints.map((j) => j.name), ['__proto__', 'mixamorig:LeftFoot']);
  assert.equal(({}).polluted, undefined);

  // Deep chain (20,000 nodes) walks iteratively without blowing the JS stack
  const depth = 20000;
  const deepNodes = Array.from({ length: depth }, (_, i) => ({
    name: i === 0 ? 'root' : i === depth - 1 ? 'tip' : `n${i}`,
    translation: [0, 0.0001, 0],
    ...(i + 1 < depth ? { children: [i + 1] } : {}),
  }));
  const deepGlb = minimalSkinned({ nodes: deepNodes, joints: [depth - 1, 0] }); // also scrambled joint order!
  const skDeep = readSkeleton(deepGlb.bytes);
  assert.deepEqual(skDeep.joints.map((j) => [j.name, j.up]), [['root', -1], ['tip', 0]]);
  assert.ok(Math.abs(skDeep.joints[1].at[1] - 2.0) < 1e-4, String(skDeep.joints[1].at[1]));
});

test('non-plain rests, cm armature scale, negative mirror, intermediate nodes, copyright, alignment and animation replacement', () => {
  const s45 = Math.SQRT1_2;
  // Armature: scale 0.01 (cm -> m) and 90° X rotation (Z-up -> Y-up); intermediate empty node between hips and chest;
  // hips has non-identity rest rotation (90° Y); skin.joints listed child-before-parent; old animations present; copyright set; unaligned bin.
  const nodes = [
    { name: 'Armature', scale: [0.01, 0.01, 0.01], rotation: [s45, 0, 0, s45], children: [1] },
    { name: 'hips', translation: [0, 0, -100], rotation: [0, s45, 0, s45], children: [2] }, // in world: y = +1.0 m! Wait: Rx(+90) maps (0,0,-100)->(0,+100,0) * 0.01 = (0, 1, 0)
    { name: 'helper_empty', translation: [0, 0, 0], rotation: [0, 0, s45, s45], children: [3] },
    { name: 'chest', translation: [0, 0, -40], rotation: [s45, 0, 0, s45] }, // offset along world +y? We check exact round-trip!
  ];
  const { bytes } = minimalSkinned({
    nodes,
    joints: [3, 1], // scrambled: chest before hips!
    copyright: 'CC-BY-4.0 Example Author',
    animations: [
      { name: 'KeepExisting', samplers: [], channels: [] },
      { name: 'Walk', samplers: [], channels: [] },
    ],
    extraBin: 3, // makes bin.length not a multiple of 4 (tested for 4-byte padding before append)
  });
  const sk = readSkeleton(bytes);
  assert.deepEqual(sk.joints.map((j) => [j.name, j.up]), [['hips', -1], ['chest', 0]]);
  // Verify rest.bin encodes both joints cleanly
  const restBin = encodeRest(sk);
  assert.equal(restBin.readUInt32LE(0), 2);
  assert.ok(Math.abs(sk.joints[0].at[1] - 1.0) < 1e-5, `hips y=${sk.joints[0].at[1]}`);

  // Apply a 2-moment clip: moment 0 = rest, moment 1 = hips shifted by (0, -0.2, 0.3) and turned 90° around world Y; chest turned 45° around world X
  const hipsRest = sk.joints[0].at;
  const chestRest = sk.joints[1].at;
  const qHips = [0, s45, 0, s45]; // +90° about world Y
  const hipsPos1 = [hipsRest[0], hipsRest[1] - 0.2, hipsRest[2] + 0.3];
  // Rigidly rotate (chestRest - hipsRest) by qHips to get chestPos1
  const d = [chestRest[0] - hipsRest[0], chestRest[1] - hipsRest[1], chestRest[2] - hipsRest[2]];
  const chestPos1 = [hipsPos1[0] + d[2], hipsPos1[1] + d[1], hipsPos1[2] - d[0]]; // Ry(+90): (x,y,z) -> (z,y,-x)
  const a22 = Math.PI / 8, qChest = [Math.sin(a22), 0, 0, Math.cos(a22)]; // +45° about world X

  const moves = makeMovesBin([{
    name: 'Walk',
    seconds: 1.0,
    speed: 1.4,
    round: 1,
    moments: 2,
    held: [[1, 0.0, 0.5]],
    tracks: [
      { joint: 0, pos: [hipsRest, hipsPos1], quat: [[0, 0, 0, 1], qHips] },
      { joint: 1, pos: [chestRest, chestPos1], quat: [[0, 0, 0, 1], qChest] },
    ],
  }]);

  const out = applyMoves(sk, moves);
  const { json: outJson } = readGlb(out.bytes);
  // Copyright preserved, generator updated, existing unrelated clip kept, same-named clip replaced and reported
  assert.equal(outJson.asset.copyright, 'CC-BY-4.0 Example Author');
  assert.equal(outJson.asset.generator, MOVE_GENERATOR);
  assert.deepEqual(outJson.animations.map((a) => a.name), ['KeepExisting', 'Walk']);
  assert.ok(out.told.some((l) => /replaced existing clip Walk/.test(l)), out.told.join('\n'));
  // Every new animation bufferView is 4-byte aligned
  for (const bv of outJson.bufferViews) {
    assert.equal((bv.byteOffset ?? 0) % 4, 0, `unaligned bufferView at ${bv.byteOffset}`);
  }
  // Independent FK check at moment 0 (exact rest!) and moment 1 (exact target world positions!)
  const w0 = evalGlbAt(out.bytes, 1, 0);
  const w1 = evalGlbAt(out.bytes, 1, 1);
  for (let k = 0; k < 3; k++) {
    assert.ok(Math.abs(w0[1][12 + k] - hipsRest[k]) < 1e-4, `rest hips[${k}]`);
    assert.ok(Math.abs(w0[3][12 + k] - chestRest[k]) < 1e-4, `rest chest[${k}]`);
    assert.ok(Math.abs(w1[1][12 + k] - hipsPos1[k]) < 1e-4, `posed hips[${k}]: ${w1[1][12 + k]} vs ${hipsPos1[k]}`);
    assert.ok(Math.abs(w1[3][12 + k] - chestPos1[k]) < 1e-4, `posed chest[${k}]: ${w1[3][12 + k]} vs ${chestPos1[k]}`);
  }
  // Also verify mirrored scale [-1, 1, 1] round-trips world positions accurately
  const mirNodes = [
    { name: 'MirrorRoot', scale: [-1, 1, 1], children: [1] },
    { name: 'hips', translation: [0, 1, 0], children: [2] },
    { name: 'chest', translation: [0.1, 0.5, 0] },
  ];
  const skMir = readSkeleton(minimalSkinned({ nodes: mirNodes, joints: [1, 2] }).bytes);
  const mirHips0 = skMir.joints[0].at, mirChest0 = skMir.joints[1].at;
  const dm = [mirChest0[0] - mirHips0[0], mirChest0[1] - mirHips0[1], mirChest0[2] - mirHips0[2]];
  const mirChest1 = [mirHips0[0] + dm[2], mirHips0[1] + dm[1], mirHips0[2] - dm[0]];
  const mirOut = applyMoves(skMir, makeMovesBin([{
    name: 'Turn',
    seconds: 0.5,
    round: 2,
    moments: 2,
    tracks: [
      { joint: 0, pos: [mirHips0, mirHips0], quat: [[0, 0, 0, 1], qHips] },
      { joint: 1, pos: [mirChest0, mirChest1], quat: [[0, 0, 0, 1], qHips] },
    ],
  }]));
  const mw1 = evalGlbAt(mirOut.bytes, 0, 1);
  for (let k = 0; k < 3; k++) {
    assert.ok(Math.abs(mw1[2][12 + k] - mirChest1[k]) < 1e-4, `mirrored chest[${k}]: ${mw1[2][12 + k]} vs ${mirChest1[k]}`);
  }
});

test('a clip that stays keeps its feet when a new one holds none', () => {
  const still = [[0, 1, 0], [0, 1, 0]], turn = [[0, 0, 0, 1], [0, Math.SQRT1_2, 0, Math.SQRT1_2]], empty = (name) => ({ name, samplers: [], channels: [] });
  const feet = (animations, said, clip) => {
    const sk = readSkeleton(minimalSkinned({ animations }).bytes);
    if (said) sk.json.skins[0].extras = { feet: said };
    return readGlb(applyMoves(sk, makeMovesBin([{ name: 'Wave', seconds: 1, moments: 2, tracks: [{ joint: 0, pos: still, quat: turn }], ...clip }])).bytes).json.skins[0].extras?.feet;
  };
  const walk = [empty('Walk')], goes = { speed: 1 }, holds = { held: [[1, 0, 0.5]] };
  assert.equal(feet(walk, null, {}), undefined, 'nothing is known of the feet that Walk goes on');
  assert.equal(feet(walk, null, holds), undefined, 'a hand may be held as well');
  assert.deepEqual(feet(walk, [0], {}), [0]);
  assert.deepEqual(feet(walk, [0], { ...goes, ...holds }), [0, 1]);
  assert.equal(feet(walk, null, goes), undefined, 'a swim tells nothing of the feet of Walk');
  assert.equal(feet(walk, null, { ...goes, ...holds }), undefined, 'nor does a hop on one of them');
  assert.deepEqual(feet([], null, goes), [], 'a snake');
  assert.deepEqual(feet([], [0], {}), []);
  assert.deepEqual(feet([empty('Wave')], [0], holds), [1], 'nothing stays');
});

test('who made a file and under which licence stays in it, wherever its program wrote that down', () => {
  const asset = {
    copyright: '(c) Somebody',
    extras: { author: 'Somebody', license: 'CC-BY-4.0', source: 'https://example.com/figure', title: 'Figure' },
    extensions: { KHR_xmp_json_ld: { packet: 0 } },
  };
  const turn = makeMovesBin([{ name: 'Nod', seconds: 1, round: 2, moments: 2, tracks: [{ joint: 1, quat: [[0, 0, 0, 1], [0.1, 0, 0, Math.sqrt(0.99)]] }] }]);
  const through = (a) => readGlb(applyMoves(readSkeleton(minimalSkinned({ asset: a }).bytes), turn).bytes).json.asset;
  assert.deepEqual(through(asset), { version: '2.0', generator: MOVE_GENERATOR, ...asset });
  assert.deepEqual(through({}), { version: '2.0', generator: MOVE_GENERATOR });
  // nothing in there takes the place of orc's own two lines
  assert.equal(through({ extras: { generator: 'x', version: '9' } }).generator, MOVE_GENERATOR);
  // too much of it is refused and never left out without a word
  assert.throws(() => readSkeleton(minimalSkinned({ asset: { extras: { text: 'x'.repeat(MAX_CREDITS) } } }).bytes), /extras and extensions is over 64 KB/);
});

test('a skeleton that is stretched unevenly is refused with the name of the node, and an even or a mirrored one is not', () => {
  const rig = (armature, hips = [1, 1, 1], chest = [1, 1, 1]) => minimalSkinned({
    nodes: [
      { name: 'Scene root', children: [1] },
      { name: 'Armature', scale: armature, children: [2] },
      { name: 'hips', translation: [0, 1, 0], rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2], scale: hips, children: [3] },
      { name: 'chest', translation: [0, 0.4, 0], scale: chest },
    ],
    joints: [2, 3],
  }).bytes;
  for (const s of [[1.15, 1, 1.15], [1, 1.5, 1], [-1, 1, 1.02], [0.01, 0.0101, 0.01]]) {
    assert.throws(() => readSkeleton(rig(s)), (e) => /stretched unevenly: node 1 \(Armature\) has the scale /.test(e.message) && /Apply the scale/.test(e.fix), String(s));
  }
  // in the skeleton itself it is the joint that is named, for the one below hangs on it
  assert.throws(() => readSkeleton(rig([1, 1, 1], [1, 1.2, 1])), /node 2 \(hips\) has the scale 1, 1\.2, 1/);
  for (const s of [[1, 1, 1], [0.01, 0.01, 0.01], [-1, 1, 1], [-2, -2, -2], [1, 1.0000001, 0.9999999]]) assert.equal(readSkeleton(rig(s)).joints.length, 2, String(s));
  // nothing hangs on the last joint, so its own stretch turns along with it and does no harm
  assert.equal(readSkeleton(rig([1, 1, 1], [1, 1, 1], [1, 1.3, 1])).joints.length, 2);
});

test('a node placed with a matrix is moved like one with place, turn and size, and a slanted one is refused', () => {
  const s45 = Math.SQRT1_2, three = [
    { name: 'Armature', scale: [-0.01, 0.01, 0.01], rotation: [s45, 0, 0, s45], children: [1] },
    { name: 'hips', translation: [3, 5, -100], rotation: [0.5, 0.5, -0.5, 0.5], children: [2] },
    { name: 'chest', translation: [0, 0, -40], rotation: [0, 0, 0.6, 0.8] },
  ];
  const matrix = ({ translation: t = [0, 0, 0], rotation: [x, y, z, w], scale: s = [1, 1, 1] }) => [
    (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
    2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
    2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0, ...t, 1].map(Math.fround);
  const read = (nodes) => readSkeleton(minimalSkinned({ nodes, joints: [1, 2] }).bytes), near = (a, b, why) => a.flat().forEach((x, i) => assert.ok(Math.abs(x - b.flat()[i]) < 1e-4, `${why} ${i}: ${x} for ${b.flat()[i]}`));
  const plain = read(three), other = read(three.map(({ name, children, ...n }) => ({ name, matrix: matrix(n), ...(children && { children }) })));
  near(other.joints.map((j) => j.at), plain.joints.map((j) => j.at), 'at rest');
  const [hips, chest] = plain.joints.map((j) => j.at), turned = [0, s45, 0, s45], d = chest.map((x, i) => x - hips[i]), there = [hips[0] + d[2], hips[1] + d[1], hips[2] - d[0]];
  const moves = makeMovesBin([{ name: 'Turn', seconds: 1, round: 2, moments: 2, tracks: [{ joint: 0, pos: [hips, hips], quat: [[0, 0, 0, 1], turned] }, { joint: 1, pos: [chest, there], quat: [[0, 0, 0, 1], turned] }] }]);
  const [a, b] = [plain, other].map((sk) => applyMoves(sk, moves).bytes);
  assert.ok(!readGlb(b).json.nodes.some((n) => n.matrix), 'the engine reads none');
  for (const k of [0, 1]) near(evalGlbAt(b, 0, k), evalGlbAt(a, 0, k), `moment ${k}`);
  near([evalGlbAt(b, 0, 1)[2].slice(12, 15)], [there], 'the chest');
  const slant = [1, 0, 0, 0, 0.3, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const bad of [slant, slant.with(4, 0).with(3, 0.1), slant.with(4, 0).with(0, 0), slant.slice(1), 'm', slant.with(4, null)]) assert.throws(() => read([{ ...three[0], scale: undefined, rotation: undefined, matrix: bad }, three[1], three[2]].map((n) => JSON.parse(JSON.stringify(n)))), (e) => e.name === 'Stopped' && /node 0 \(Armature\) has a matrix that is more/.test(e.message), String(bad));
});

test('a clip that is replaced takes its numbers along, and what others use stays as it was', () => {
  const { doc, bin } = minimalSkinned(), floats = (...x) => Buffer.from(Float32Array.from(x).buffer), parts = [bin, Buffer.alloc(-bin.length & 3)];
  let at = bin.length + (-bin.length & 3);
  const put = (type, count, ...x) => { const b = floats(...x); parts.push(b); doc.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: b.length }); at += b.length; return doc.accessors.push({ bufferView: doc.bufferViews.length - 1, componentType: 5126, count, type }) - 1; };
  // the time is shared by both clips, the long turn is the old Walk's alone, and what Keep uses lies behind it
  const time = put('SCALAR', 2, 0, 1), long = put('VEC4', 500, ...Array(500).fill([0, 0, 0, 1]).flat()), kept = put('VEC3', 2, 1, 2, 3, 4, 5, 6);
  const clip = (name, output, where) => ({ name, samplers: [{ input: time, output }], channels: [{ sampler: 0, target: { node: 0, path: where } }] });
  doc.animations = [clip('Walk', long, 'rotation'), clip('Keep', kept, 'translation'), clip('Walk', long, 'rotation')];
  doc.buffers[0].byteLength = at;
  doc.images = [{ bufferView: 0, mimeType: 'image/png' }];
  const file = (change = () => {}) => { const d = structuredClone(doc); change(d); return makeGlb(d, Buffer.concat(parts)); };
  const read = (bytes, i) => { const { json, bin: b } = readGlb(bytes), a = json.accessors[i], v = json.bufferViews[a.bufferView]; return b.subarray(v.byteOffset, v.byteOffset + v.byteLength).toString('hex'); };
  const walk = makeMovesBin([{ name: 'Walk', seconds: 1, round: 1, moments: 2, tracks: [{ joint: 0, pos: [[0, 1, 0], [0, 1.2, 0]] }] }]);
  const from = file(), out = applyMoves(readSkeleton(from), walk), { json } = readGlb(out.bytes);
  assert.deepEqual([json.animations.map((a) => a.name), out.replaced], [['Walk', 'Keep'], ['Walk']]);
  assert.ok(out.bytes.length < from.length - 7000, `${out.bytes.length} of ${from.length}`);
  const uses = ({ meshes: [{ primitives: [p] }], skins: [s], animations }) => [...Object.values(p.attributes), p.indices, s.inverseBindMatrices, ...Object.values(animations.find((a) => a.name === 'Keep').samplers[0])];
  assert.deepEqual(uses(json).map((i) => read(out.bytes, i)), uses(doc).map((i) => read(from, i)));
  assert.equal(json.images[0].bufferView, 0);
  readSkeleton(out.bytes);
  // over and over it stays as long as it is
  const again = applyMoves(readSkeleton(out.bytes), walk);
  assert.equal(again.bytes.length, out.bytes.length);
  // what orc can't see through stays whole
  const odd = applyMoves(readSkeleton(file((d) => { d.nodes[0].extensions = { VENDOR_numbers: { accessor: long } }; })), walk);
  assert.equal(readGlb(odd.bytes).json.accessors[long].count, 500);
  assert.equal(read(odd.bytes, long), read(from, long));
  const malformed = { attributes: { POSITION: { toString: 1 }, NORMAL: 'length' }, indices: { toString: 1 }, targets: [{ POSITION: { toString: 1 }, NORMAL: '0' }] };
  const moved = applyMoves(readSkeleton(file((d) => { d.meshes[0].primitives = [malformed]; })), walk);
  assert.deepEqual(readGlb(moved.bytes).json.meshes[0].primitives, [malformed]);
  for (const primitives of [7, [null], [{ attributes: 3, targets: 'x' }]]) applyMoves(readSkeleton(file((d) => { d.meshes[0].primitives = primitives; })), walk);
});

test('a node whose name is no text is told like any other fault', () => {
  const odd = { toString: 1 }, rig = (up, joint) => minimalSkinned({ nodes: [{ name: odd, ...up, children: [1] }, { name: 'hips', translation: [0, 1, 0], ...joint }], joints: [1] }).bytes;
  for (const [bytes, says] of [
    [rig({ scale: [1, 2, 1] }), /stretched unevenly: node 0 \(unnamed\)/],
    [rig({ matrix: [1, 0, 0, 0, 0.5, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }), /node 0 \(unnamed\) has a matrix that is more/],
    [rig({}, { name: odd }), /joint node 1 has an invalid name \(unnamed\)/],
  ]) assert.throws(() => readSkeleton(bytes), (e) => e.name === 'Stopped' && says.test(e.message));
});

test('decodeMoves reads what a hand holds, and whether it slides along it', () => {
  const clip = (...held) => makeMovesBin([{ name: 'A', seconds: 1, moments: 2, held, tracks: [] }]), read = (...held) => decodeMoves(clip(...held), 3).clips[0].held;
  assert.deepEqual(read([0, 0, 0.5], [0, 0, 0.5, 2], [0, 0.5, 1, 2, true]), [{ joint: 0, from: 0, to: 0.5 }, { joint: 0, from: 0, to: 0.5, on: 2 }, { joint: 0, from: 0.5, to: 1, on: 2, slide: true }]);
  for (const odd of [[0, 0, 1, -1, true], [0, 0, 1, 0, true], [0, 0, 1, 3, true]]) assert.throws(() => read(odd), /holds a joint that can't be/, 'along nothing, along itself, along what isn\'t there');
});

test('decodeMoves rejects truncated, non-finite, duplicate, or out-of-range movement binaries', () => {
  assert.throws(() => decodeMoves(Buffer.alloc(2), 2), /cut off/);
  assert.throws(() => decodeMoves(makeMovesBin([]), 2), /no movements/);
  const good = { name: 'Walk', seconds: 1, moments: 2, tracks: [{ joint: 0, quat: [[0, 0, 0, 1], [0, 0, 0, 1]] }] };
  assert.throws(() => decodeMoves(makeMovesBin([good, good]), 2), /two of its clips/);
  assert.throws(() => decodeMoves(makeMovesBin([{ ...good, tracks: [{ joint: 9, quat: [[0, 0, 0, 1], [0, 0, 0, 1]] }] }]), 2), /broken joint track/);
  assert.throws(() => decodeMoves(makeMovesBin([{ ...good, tracks: [{ joint: 0, quat: [[0, 0, 0, 0], [0, 0, 0, 1]] }] }]), 2), /turn that is none/);
});

test('while a clip stays from the source, so do its arms beside the new ones', () => {
  const limb = (side, i) => [{ name: `upper.${side}`, translation: [0, 1, 0], children: [i + 1] }, { name: `lower.${side}`, translation: [0, -0.3, 0], children: [i + 2] }, { name: `hand.${side}`, translation: [0, -0.3, 0] }];
  const nodes = [{ name: 'chest', children: [1, 4] }, ...limb('L', 1), ...limb('R', 4)], left = [1, 2, 3], right = [4, 5, 6];
  const arms = (clip, said, told) => {
    const sk = readSkeleton(minimalSkinned({ nodes, joints: [0, 1, 2, 3, 4, 5, 6], animations: [{ name: clip, samplers: [], channels: [] }] }).bytes), at = (i) => sk.joints.findIndex((j) => j.name === nodes[i].name);
    if (said) sk.json.skins[0].extras = { arms: said };
    const wave = { name: 'Wave', seconds: 1, moments: 2, tracks: [{ joint: at(4), quat: [[0, 0, 0, 1], [0, Math.SQRT1_2, 0, Math.SQRT1_2]] }] };
    return readGlb(applyMoves(sk, makeMovesBin([wave], told.map((arm) => arm.map(at)))).bytes).json.skins[0].extras?.arms;
  };
  assert.deepEqual(arms('Walk', [left, right], [right]), [right, left]);
  assert.deepEqual(arms('Walk', [left, [0, 4, 5]], [right]), [right, left], 'an arm that shares a joint with a new one is told anew');
  assert.deepEqual(arms('Walk', [left, right], []), [left, right]);
  assert.deepEqual(arms('Walk', null, [right]), [right]);
  assert.deepEqual(arms('Walk', [left, [4, 5, 99]], [right]), [right], 'a list that can\'t be right tells nothing');
  assert.deepEqual(arms('Wave', [left, right], [right]), [right], 'nothing stays');
});

test('which joints are arms goes into the file as numbers of its skin, and an arm that the skin lacks a joint of stays out', () => {
  const nodes = [{ name: 'upper', translation: [0, 1, 0], children: [1] }, { name: 'lower', translation: [0, -0.3, 0], children: [2] }, { name: 'hand', translation: [0, -0.3, 0] }];
  const arms = (joints, told) => {
    const sk = readSkeleton(minimalSkinned({ nodes, joints }).bytes), at = (name) => sk.joints.findIndex((j) => j.name === name);
    const wave = { name: 'Wave', seconds: 1, moments: 2, tracks: [{ joint: at('upper'), quat: [[0, 0, 0, 1], [0, Math.SQRT1_2, 0, Math.SQRT1_2]] }] };
    return readGlb(applyMoves(sk, makeMovesBin([wave], told ? [told.map(at)] : [])).bytes).json.skins[0].extras?.arms;
  };
  assert.deepEqual(arms([2, 0, 1], ['upper', 'lower', 'hand']), [[1, 2, 0]]);
  assert.equal(arms([0, 1, 2], null), undefined);
  assert.throws(() => decodeMoves(makeMovesBin([{ name: 'A', seconds: 1, moments: 2, tracks: [] }], [[0, 1, 9]]), 3), /one of its arms/);
});
