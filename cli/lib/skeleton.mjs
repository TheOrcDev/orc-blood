// Reads a .glb with a skeleton once, safely and capped, and writes a new .glb with animations added.
// Keeps every mesh, material, skin and what asset says of copyright, author and licence untouched; replaces animations cleanly with 4-byte aligned data.
import { plainly } from './apart.mjs';
import { armsSaid, feetSaid } from './moves-check.mjs';
import { stopped } from './say.mjs';

/** Stands in every model that orc move wrote. */
export const MOVE_GENERATOR = 'ORC BLOOD, orc move';

export const MAX_GLB_BYTES = 128 * 1024 * 1024;
export const MAX_JSON_BYTES = 16 * 1024 * 1024;
export const MAX_JSON_DEPTH = 64;
export const MAX_NODES = 65536;
export const MAX_JOINTS = 256;
export const MAX_SKINS = 256;
export const MAX_VIEWS = 65536;
export const MAX_ACCESSORS = 65536;
export const MAX_CLIPS = 100;
export const MAX_MOMENTS = 2000;
export const MAX_HELD = 1000;
/** What asset.extras and asset.extensions may hold together, as text: author, licence and source, and no more. */
export const MAX_CREDITS = 64 * 1024;
const MAX_COORD = 1e6;
const MAX_WORLD = 1e9;
const MAX_COUNT = 5_000_000;
const JOINT_NAME = /^[\x20-\x7e]{1,64}$/;

const COMP_SIZE = new Map([[5120, 1], [5121, 1], [5122, 2], [5123, 2], [5125, 4], [5126, 4]]);
const SPARSE_INDEX_SIZE = new Map([[5121, 1], [5123, 2], [5125, 4]]);
const broken = (what, fix = 'Export the file again as glTF 2.0 binary (.glb).') => stopped(what, fix);
const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isWhole = (x) => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
/** A node's name for a sentence. In a file from elsewhere it can be anything, also what no text can be made of. */
const called = (n) => (typeof n.name === 'string' && plainly(n.name)) || 'unnamed';
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** The extensions that name no numbers of the file: how a surface looks, and lights. */
const LOOKS_ONLY = /^(KHR_materials_|KHR_texture_|KHR_lights_punctual$|KHR_mesh_quantization$|EXT_texture_)/;

function elemBytes(type, compSize) {
  switch (type) {
    case 'SCALAR': return compSize;
    case 'VEC2': return 2 * compSize;
    case 'VEC3': return 3 * compSize;
    case 'VEC4': return 4 * compSize;
    // glTF 2.0: matrix columns are padded to 4-byte boundaries
    case 'MAT2': return 2 * Math.ceil((2 * compSize) / 4) * 4;
    case 'MAT3': return 3 * Math.ceil((3 * compSize) / 4) * 4;
    case 'MAT4': return 16 * compSize;
    default: return 0;
  }
}

/** Rejects deeply nested JSON before V8 parses it, so a crafted file can't blow the stack. */
function checkJsonDepth(buf, maxDepth) {
  let depth = 0, inStr = false, esc = false;
  for (let i = 0; i < buf.length; i++) {
    const c = buf[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === 0x5c) esc = true;
      else if (c === 0x22) inStr = false;
      continue;
    }
    if (c === 0x22) inStr = true;
    else if (c === 0x7b || c === 0x5b) {
      depth += 1;
      if (depth > maxDepth) throw broken(`its JSON nests deeper than ${maxDepth} levels`);
    } else if (c === 0x7d || c === 0x5d) {
      depth -= 1;
      if (depth < 0) throw broken('its JSON brackets do not match');
    }
  }
}

// --- 3D math (Float64, column-major 4x4 and 3x3) ---

function quatToMat3([x, y, z, w]) {
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w),
    2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w),
    2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y),
  ];
}

function trsToMat4(t, r, s) {
  const m = quatToMat3(r);
  return [
    m[0] * s[0], m[1] * s[0], m[2] * s[0], 0,
    m[3] * s[1], m[4] * s[1], m[5] * s[1], 0,
    m[6] * s[2], m[7] * s[2], m[8] * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}

function mul4(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = s;
  }
  return o;
}

function mul3(a, b) {
  const o = new Array(9).fill(0);
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) {
    o[c * 3 + r] = a[r] * b[c * 3] + a[3 + r] * b[c * 3 + 1] + a[6 + r] * b[c * 3 + 2];
  }
  return o;
}

function transpose3(m) {
  return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
}

function mat3Vec(m, v) {
  return [
    m[0] * v[0] + m[3] * v[1] + m[6] * v[2],
    m[1] * v[0] + m[4] * v[1] + m[7] * v[2],
    m[2] * v[0] + m[5] * v[1] + m[8] * v[2],
  ];
}

function mat3ToQuat(m) {
  // column-major: m[col * 3 + row], so R(r, c) = m[c * 3 + r]
  const m00 = m[0], m10 = m[1], m20 = m[2];
  const m01 = m[3], m11 = m[4], m21 = m[5];
  const m02 = m[6], m12 = m[7], m22 = m[8];
  const tr = m00 + m11 + m22;
  let x, y, z, w;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    w = 0.25 * s; x = (m21 - m12) / s; y = (m02 - m20) / s; z = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    w = (m21 - m12) / s; x = 0.25 * s; y = (m01 + m10) / s; z = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    w = (m02 - m20) / s; x = (m01 + m10) / s; y = 0.25 * s; z = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    w = (m10 - m01) / s; x = (m02 + m20) / s; y = (m12 + m21) / s; z = 0.25 * s;
  }
  const l = Math.hypot(x, y, z, w) || 1;
  return [x / l, y / l, z / l, w / l];
}

/** A node's matrix as the place, turn and size that make it up, or null for one that is more than that, such as a slant. The engine
 *  reads only the three, and only they can be moved. */
function threeOf(m) {
  if (!Array.isArray(m) || m.length !== 16 || !m.every((x) => typeof x === 'number' && Math.abs(x) <= MAX_COORD)) return null;
  if (Math.hypot(m[3], m[7], m[11], m[15] - 1) > 1e-5) return null;
  const cols = [0, 4, 8].map((at) => m.slice(at, at + 3)), scale = cols.map((c) => Math.hypot(...c));
  if (scale.some((x) => x < 1e-6)) return null;
  const [a, b, c] = cols;
  if (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]) < 0) scale[0] = -scale[0];
  const translation = m.slice(12, 15), rotation = mat3ToQuat(cols.flatMap((v, i) => v.map((x) => x / scale[i]))), again = trsToMat4(translation, rotation, scale);
  return m.slice(0, 12).some((x, i) => Math.abs(x - again[i]) > 1e-4 * Math.max(...scale.map(Math.abs))) ? null : { translation, rotation, scale };
}

function quatMul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] + a[1] * b[3] + a[2] * b[0] - a[0] * b[2],
    a[3] * b[2] + a[2] * b[3] + a[0] * b[1] - a[1] * b[0],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
const quatConj = ([x, y, z, w]) => [-x, -y, -z, w];
function rotVec([qx, qy, qz, qw], [px, py, pz]) {
  const tx = 2 * (qy * pz - qz * py), ty = 2 * (qz * px - qx * pz), tz = 2 * (qx * py - qy * px);
  return [
    px + qw * tx + (qy * tz - qz * ty),
    py + qw * ty + (qz * tx - qx * tz),
    pz + qw * tz + (qx * ty - qy * tx),
  ];
}
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** How far a world matrix is from a turn with one scale for all three directions (mirrored or not): 0 for such a one, and
 *  about twice the stretch for the others, 0.02 for 1.01 beside 1. */
function unevenness(w) {
  const c = [[w[0], w[1], w[2]], [w[4], w[5], w[6]], [w[8], w[9], w[10]]];
  const mean = (dot3(c[0], c[0]) + dot3(c[1], c[1]) + dot3(c[2], c[2])) / 3;
  let most = 0;
  for (let a = 0; a < 3; a++) for (let b = a; b < 3; b++) most = Math.max(most, Math.abs(dot3(c[a], c[b]) / mean - (a === b ? 1 : 0)));
  return most;
}
const EVEN = 0.002;      // a thousandth of stretch: on a leg of a metre less than a millimetre

/** Checks non-singularity of the 3x3 linear part of a world matrix and returns { inv, ortho }. */
function linearOf(w) {
  const a00 = w[0], a10 = w[1], a20 = w[2];
  const a01 = w[4], a11 = w[5], a21 = w[6];
  const a02 = w[8], a12 = w[9], a22 = w[10];
  const c0 = a11 * a22 - a12 * a21;
  const c1 = a12 * a20 - a10 * a22;
  const c2 = a10 * a21 - a11 * a20;
  const det = a00 * c0 + a01 * c1 + a02 * c2;
  const norm2 = a00 * a00 + a10 * a10 + a20 * a20 + a01 * a01 + a11 * a11 + a21 * a21 + a02 * a02 + a12 * a12 + a22 * a22;
  if (!(norm2 > 1e-20 && norm2 < 1e20 && Math.abs(det) > 1e-6 * norm2 * Math.sqrt(norm2))) return null;
  const k = 1 / det;
  // Column-major inverse of column-major 3x3 A
  const inv = [
    c0 * k, c1 * k, c2 * k,
    (a02 * a21 - a01 * a22) * k, (a00 * a22 - a02 * a20) * k, (a01 * a20 - a00 * a21) * k,
    (a01 * a12 - a02 * a11) * k, (a02 * a10 - a00 * a12) * k, (a00 * a11 - a01 * a10) * k,
  ];
  // Orthonormal frame preserving handedness (exact for uniform/mirrored scales, clean for skewed ancestors)
  const v0 = [a00, a10, a20], v1 = [a01, a11, a21];
  const l0 = Math.hypot(...v0);
  const e0 = [v0[0] / l0, v0[1] / l0, v0[2] / l0];
  const d01 = dot3(e0, v1);
  const u1 = [v1[0] - d01 * e0[0], v1[1] - d01 * e0[1], v1[2] - d01 * e0[2]];
  const l1 = Math.hypot(...u1);
  if (!(l1 > 1e-12)) return null;
  const e1 = [u1[0] / l1, u1[1] / l1, u1[2] / l1];
  const sgn = det < 0 ? -1 : 1;
  const e2 = cross3(e0, e1).map((x) => x * sgn);
  const ortho = [e0[0], e0[1], e0[2], e1[0], e1[1], e1[2], e2[0], e2[1], e2[2]];
  return { inv, ortho };
}

/** Reads a .glb once, checks all structural/security bounds, and returns the parsed skeleton and original chunks. */
export function readSkeleton(rawBytes, { still = false } = {}) {
  const b = Buffer.isBuffer(rawBytes) ? rawBytes : Buffer.from(rawBytes);
  if (b.length > MAX_GLB_BYTES) throw broken(`the file is ${(b.length / 1048576).toFixed(1)} MB, over the ${MAX_GLB_BYTES / 1048576} MB limit`, 'Make the model or its textures smaller.');
  if (b.length < 20 || b.toString('latin1', 0, 4) !== 'glTF') throw broken('it is no .glb file', 'Export the model as glTF binary (.glb).');
  if (b.readUInt32LE(4) !== 2) throw broken(`it is glTF ${b.readUInt32LE(4)}, and only 2 is read`, 'Export it as glTF 2.0.');
  const total = b.readUInt32LE(8);
  if (total < 20 || total > b.length || total % 4 !== 0) throw broken(`its header length (${total}) does not match the file (${b.length} bytes)`);
  if (total !== b.length) throw broken(`it has ${b.length - total} extra bytes past its end`);

  let jsonBuf = null, bin = Buffer.alloc(0), hasBin = false, chunks = 0;
  for (let at = 12; at < total;) {
    if (at + 8 > total) throw broken('a chunk header is cut off');
    const len = b.readUInt32LE(at), kind = b.readUInt32LE(at + 4);
    if (len % 4 !== 0) throw broken(`a chunk length (${len}) is not a multiple of 4`);
    if (at + 8 + len > total) throw broken('a chunk runs past the end of the file');
    const body = b.subarray(at + 8, at + 8 + len);
    if (chunks === 0) {
      if (kind !== 0x4e4f534a) throw broken('its first chunk is not JSON');
      if (len > MAX_JSON_BYTES) throw broken(`its JSON chunk is over ${MAX_JSON_BYTES / 1048576} MB`);
      jsonBuf = body;
    } else if (kind === 0x4e4f534a) {
      throw broken('it has more than one JSON chunk');
    } else if (kind === 0x004e4942) {
      if (hasBin) throw broken('it has more than one BIN chunk');
      bin = body;
      hasBin = true;
    } else {
      throw broken(`it has an unknown chunk type 0x${kind.toString(16)}`);
    }
    chunks += 1;
    at += 8 + len;
  }
  if (!jsonBuf) throw broken('it has no JSON chunk');

  checkJsonDepth(jsonBuf, MAX_JSON_DEPTH);
  let json;
  try {
    json = JSON.parse(jsonBuf.toString('utf8'), (k, v) => {
      if (k === '__proto__') throw broken('its JSON carries a __proto__ key');
      return v;
    });
  } catch (e) {
    if (e.name === 'Stopped') throw e;
    throw broken(`its JSON can't be read: ${plainly(e.message)}`);
  }
  if (!isPlain(json)) throw broken('its JSON root is not an object');
  if (!isPlain(json.asset) || typeof json.asset.version !== 'string' || !json.asset.version.startsWith('2.')) {
    throw broken('its asset.version is missing or not glTF 2.x');
  }
  if (has(json.asset, 'copyright') && (typeof json.asset.copyright !== 'string' || json.asset.copyright.length > 4096)) {
    throw broken('its asset.copyright is broken');
  }
  if (Buffer.byteLength(JSON.stringify([json.asset.extras, json.asset.extensions])) > MAX_CREDITS) {
    throw broken(`what its asset says in extras and extensions is over ${MAX_CREDITS / 1024} KB`, 'Leave only author, licence and source there.');
  }

  for (const k of ['accessors', 'animations', 'buffers', 'bufferViews', 'cameras', 'images', 'materials', 'meshes', 'nodes', 'samplers', 'scenes', 'skins', 'textures']) {
    if (has(json, k) && !(Array.isArray(json[k]) && json[k].every(isPlain))) throw broken(`its ${k} are not a list of objects`);
  }
  const KNOWN_EXT = new Set(['KHR_materials_specular', 'KHR_mesh_quantization', 'KHR_texture_transform', 'KHR_materials_pbrSpecularGlossiness']);
  for (const k of ['extensionsUsed', 'extensionsRequired']) {
    if (!has(json, k)) continue;
    if (!Array.isArray(json[k]) || !json[k].every((e) => typeof e === 'string')) throw broken(`its ${k} are not a list of names`);
    if (k === 'extensionsRequired') for (const e of json[k]) if (!KNOWN_EXT.has(e)) throw broken(`it requires extension ${plainly(e)}, which the engine does not read`, 'Export it without compression or extra extensions.');
  }

  // No external references anywhere
  const buffers = json.buffers ?? [];
  if (buffers.length > 1) throw broken(`it has ${buffers.length} buffers, and only 1 embedded buffer is read`, 'Export one .glb with everything inside.');
  if (buffers.length === 1) {
    if (has(buffers[0], 'uri')) throw broken('its buffer points outside the file', 'Export one .glb with everything embedded.');
    if (!isWhole(buffers[0].byteLength) || buffers[0].byteLength > bin.length) throw broken('its buffer byteLength runs past the BIN chunk');
  }
  const bufLen = buffers.length === 1 ? buffers[0].byteLength : bin.length;
  for (const img of json.images ?? []) {
    if (has(img, 'uri')) throw broken('an image points outside the file', 'Export one .glb with images embedded.');
    if (has(img, 'bufferView') && (!isWhole(img.bufferView) || img.bufferView >= (json.bufferViews?.length ?? 0))) {
      throw broken('an image points to a missing bufferView');
    }
  }

  // BufferViews: bounds and stride rules
  const views = json.bufferViews ?? [];
  if (views.length > MAX_VIEWS) throw broken(`it has ${views.length} bufferViews: at most ${MAX_VIEWS}`);
  for (let i = 0; i < views.length; i++) {
    const v = views[i];
    if (v.buffer !== 0 || buffers.length !== 1) throw broken(`bufferView ${i} references a missing buffer`);
    const off = has(v, 'byteOffset') ? v.byteOffset : 0;
    if (!isWhole(off) || !isWhole(v.byteLength) || off + v.byteLength > bufLen) throw broken(`bufferView ${i} runs past the buffer`);
    if (has(v, 'byteStride')) {
      if (!isWhole(v.byteStride) || v.byteStride < 4 || v.byteStride > 252 || v.byteStride % 4 !== 0) {
        throw broken(`bufferView ${i} has an invalid byteStride (${v.byteStride})`);
      }
    }
  }

  // Accessors: bounds, alignment, strides, sparse
  const accessors = json.accessors ?? [];
  if (accessors.length > MAX_ACCESSORS) throw broken(`it has ${accessors.length} accessors: at most ${MAX_ACCESSORS}`);
  for (let i = 0; i < accessors.length; i++) {
    const a = accessors[i];
    const compSize = COMP_SIZE.get(a.componentType);
    if (!compSize) throw broken(`accessor ${i} has an unknown componentType`);
    const eb = elemBytes(a.type, compSize);
    if (!eb) throw broken(`accessor ${i} has an unknown type`);
    if (!isWhole(a.count) || a.count > MAX_COUNT) throw broken(`accessor ${i} has an invalid count`);
    const aOff = has(a, 'byteOffset') ? a.byteOffset : 0;
    if (!isWhole(aOff) || aOff % compSize !== 0) throw broken(`accessor ${i} byteOffset is not aligned to ${compSize} bytes`);
    if (has(a, 'bufferView')) {
      if (!isWhole(a.bufferView) || a.bufferView >= views.length) throw broken(`accessor ${i} points to a missing bufferView`);
      const v = views[a.bufferView], vOff = has(v, 'byteOffset') ? v.byteOffset : 0;
      if ((vOff + aOff) % compSize !== 0) throw broken(`accessor ${i} is not aligned to ${compSize} bytes in the buffer`);
      if (has(v, 'byteStride') && v.byteStride < eb) throw broken(`accessor ${i} element (${eb} B) is wider than byteStride (${v.byteStride} B)`);
      const stride = has(v, 'byteStride') ? v.byteStride : eb;
      if (a.count > 0 && aOff + stride * (a.count - 1) + eb > v.byteLength) throw broken(`accessor ${i} reads past its bufferView`);
    }
    if (has(a, 'sparse')) {
      const sp = a.sparse;
      if (!isPlain(sp) || !isWhole(sp.count) || sp.count < 1 || sp.count > a.count) throw broken(`accessor ${i} has broken sparse count`);
      if (!isPlain(sp.indices) || !isPlain(sp.values)) throw broken(`accessor ${i} has broken sparse data`);
      const ic = SPARSE_INDEX_SIZE.get(sp.indices.componentType);
      if (!ic || !isWhole(sp.indices.bufferView) || sp.indices.bufferView >= views.length) throw broken(`accessor ${i} has broken sparse indices`);
      const iv = views[sp.indices.bufferView], io = has(sp.indices, 'byteOffset') ? sp.indices.byteOffset : 0, ivo = has(iv, 'byteOffset') ? iv.byteOffset : 0;
      if (has(iv, 'byteStride') || !isWhole(io) || (ivo + io) % ic !== 0 || io + ic * sp.count > iv.byteLength) {
        throw broken(`accessor ${i} sparse indices are misaligned or out of bounds`);
      }
      if (!isWhole(sp.values.bufferView) || sp.values.bufferView >= views.length) throw broken(`accessor ${i} has broken sparse values`);
      const vv = views[sp.values.bufferView], vo = has(sp.values, 'byteOffset') ? sp.values.byteOffset : 0, vvo = has(vv, 'byteOffset') ? vv.byteOffset : 0;
      if (has(vv, 'byteStride') || !isWhole(vo) || (vvo + vo) % compSize !== 0 || vo + eb * sp.count > vv.byteLength) {
        throw broken(`accessor ${i} sparse values are misaligned or out of bounds`);
      }
    }
  }

  // Nodes: a matrix becomes the three it is made of, valid TRS, iterative topological walk (no recursion, no cycles, no dual parents)
  const nodes = json.nodes ?? [];
  if (nodes.length === 0) throw broken('it has no nodes', 'Export the model with its skeleton.');
  if (nodes.length > MAX_NODES) throw broken(`it has ${nodes.length} nodes: at most ${MAX_NODES}`);

  const parent = new Int32Array(nodes.length).fill(-1);
  const restTrans = new Array(nodes.length);
  const restRot = new Array(nodes.length);
  const restScale = new Array(nodes.length);

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (has(n, 'matrix')) {
      const three = ['translation', 'rotation', 'scale'].some((k) => has(n, k)) ? null : threeOf(n.matrix);
      if (!three) throw broken(`node ${i} (${called(n)}) has a matrix that is more than a place, a turn and a size`, 'Export node transforms as translation, rotation and scale (no matrices).');
      delete n.matrix;
      Object.assign(n, three);
    }
    if (has(n, 'translation')) {
      if (!Array.isArray(n.translation) || n.translation.length !== 3 || !n.translation.every((x) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= MAX_COORD)) {
        throw broken(`node ${i} has a broken translation`);
      }
      restTrans[i] = [...n.translation];
    } else restTrans[i] = [0, 0, 0];

    if (has(n, 'rotation')) {
      if (!Array.isArray(n.rotation) || n.rotation.length !== 4 || !n.rotation.every((x) => typeof x === 'number' && Number.isFinite(x))) {
        throw broken(`node ${i} has a broken rotation`);
      }
      const l2 = n.rotation[0] ** 2 + n.rotation[1] ** 2 + n.rotation[2] ** 2 + n.rotation[3] ** 2;
      if (!(l2 > 0.5 && l2 < 2.0)) throw broken(`node ${i} has a rotation that is not a unit quaternion`);
      const l = Math.sqrt(l2);
      restRot[i] = n.rotation.map((x) => x / l);
    } else restRot[i] = [0, 0, 0, 1];

    if (has(n, 'scale')) {
      if (!Array.isArray(n.scale) || n.scale.length !== 3 || !n.scale.every((x) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) >= 1e-6 && Math.abs(x) <= MAX_COORD)) {
        throw broken(`node ${i} has a zero, infinite, or extreme scale`);
      }
      restScale[i] = [...n.scale];
    } else restScale[i] = [1, 1, 1];

    if (has(n, 'children')) {
      if (!Array.isArray(n.children)) throw broken(`node ${i} children is not a list`);
      for (const c of n.children) {
        if (!isWhole(c) || c >= nodes.length) throw broken(`node ${i} names a missing child`);
        if (c === i) throw broken(`node ${i} is its own child`);
        if (parent[c] !== -1) throw broken(`node ${c} has two parents`);
        parent[c] = i;
      }
    }
  }

  // Iterative BFS topological order: guarantees parent before child and detects any cycle without recursion
  const order = new Int32Array(nodes.length);
  const rank = new Int32Array(nodes.length);
  let head = 0, tail = 0;
  for (let i = 0; i < nodes.length; i++) if (parent[i] === -1) order[tail++] = i;
  while (head < tail) {
    const u = order[head];
    rank[u] = head;
    head += 1;
    const kids = nodes[u].children;
    if (kids) for (let k = 0; k < kids.length; k++) order[tail++] = kids[k];
  }
  if (tail !== nodes.length) throw broken('its nodes stand in a cycle');

  // Rest world transforms & invertible linear parts
  const worldMat = new Array(nodes.length);
  const restPos = new Array(nodes.length);
  const invA = new Array(nodes.length);
  const orthoA = new Array(nodes.length);
  for (let idx = 0; idx < nodes.length; idx++) {
    const u = order[idx];
    const local = trsToMat4(restTrans[u], restRot[u], restScale[u]);
    const wm = parent[u] >= 0 ? mul4(worldMat[parent[u]], local) : local;
    if (!wm.every((x) => Number.isFinite(x) && Math.abs(x) < MAX_WORLD)) throw broken(`node ${u} world transform overflows`);
    const lin = linearOf(wm);
    if (!lin) throw broken(`node ${u} is squeezed flat or singular`);
    worldMat[u] = wm;
    restPos[u] = [wm[12], wm[13], wm[14]];
    invA[u] = lin.inv;
    orthoA[u] = lin.ortho;
  }

  // Skins & joints
  const skins = json.skins ?? [];
  // every check above has seen it, too: what is left is for joints only
  if (skins.length === 0 && still) return { still: true, json, bin, bufLen, parent, order, worldMat };
  if (skins.length === 0) throw broken('the model has no skeleton', 'Export it with its armature and skinning switched on.');
  if (skins.length > MAX_SKINS) throw broken(`it has ${skins.length} skins: at most ${MAX_SKINS}`);
  const meshes = json.meshes ?? [];
  let hasSkinnedMesh = false;
  for (const n of nodes) {
    if (has(n, 'mesh') && (!isWhole(n.mesh) || n.mesh >= meshes.length)) throw broken('a node points to a missing mesh');
    if (has(n, 'skin')) {
      if (!isWhole(n.skin) || n.skin >= skins.length) throw broken('a node points to a missing skin');
      if (has(n, 'mesh')) hasSkinnedMesh = true;
    }
  }
  if (!hasSkinnedMesh) throw broken('there is a skeleton, but no mesh is bound to it', 'Bind the mesh to the armature with weights and export both.');

  const jointNodeSet = new Set();
  for (let si = 0; si < skins.length; si++) {
    const s = skins[si];
    if (!Array.isArray(s.joints) || s.joints.length === 0) throw broken(`skin ${si} has no joints`);
    if (s.joints.length > MAX_JOINTS) throw broken(`skin ${si} has ${s.joints.length} joints: at most ${MAX_JOINTS}`);
    const seenInSkin = new Set();
    for (const j of s.joints) {
      if (!isWhole(j) || j >= nodes.length) throw broken(`skin ${si} names a missing joint node`);
      if (seenInSkin.has(j)) throw broken(`skin ${si} lists node ${j} twice`);
      seenInSkin.add(j);
      jointNodeSet.add(j);
    }
    if (has(s, 'inverseBindMatrices')) {
      const idx = s.inverseBindMatrices;
      if (!isWhole(idx) || idx >= accessors.length) throw broken(`skin ${si} inverseBindMatrices points to a missing accessor`);
      const a = accessors[idx];
      if (a.componentType !== 5126 || a.type !== 'MAT4' || a.count !== s.joints.length || !has(a, 'bufferView')) {
        throw broken(`skin ${si} inverseBindMatrices must be MAT4 floats matching its joints`);
      }
      const v = views[a.bufferView], base = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), stride = v.byteStride ?? 64;
      const dv = new DataView(bin.buffer, bin.byteOffset, bin.length);
      for (let j = 0; j < a.count; j++) for (let k = 0; k < 16; k++) {
        const val = dv.getFloat32(base + j * stride + k * 4, true);
        if (!Number.isFinite(val) || Math.abs(val) >= MAX_WORLD) throw broken(`skin ${si} inverseBindMatrices has a non-finite number`);
      }
    }
  }
  if (jointNodeSet.size > MAX_JOINTS) throw broken(`it has ${jointNodeSet.size} joints across its skins: at most ${MAX_JOINTS}`);

  // Topological order of skin joints (parents first even if skin.joints was scrambled)
  const jointNodes = [...jointNodeSet].sort((a, b) => rank[a] - rank[b]);
  const jointIndexByNode = new Map();
  const jointByName = new Map();
  const joints = [];
  for (let i = 0; i < jointNodes.length; i++) {
    const nodeIdx = jointNodes[i], rawName = nodes[nodeIdx].name;
    if (typeof rawName !== 'string' || !JOINT_NAME.test(rawName)) {
      throw broken(`joint node ${nodeIdx} has an invalid name (${called(nodes[nodeIdx])}): each joint needs 1 to 64 plain ASCII characters`);
    }
    if (jointByName.has(rawName)) throw broken(`two joints are called ${plainly(rawName)}`, 'Give every joint in the skeleton a unique name.');
    jointIndexByNode.set(nodeIdx, i);
    jointByName.set(rawName, i);
    // Nearest skin-joint ancestor (skipping intermediate non-joint nodes)
    let p = parent[nodeIdx], upJoint = -1;
    while (p !== -1) {
      if (jointIndexByNode.has(p)) { upJoint = jointIndexByNode.get(p); break; }
      p = parent[p];
    }
    joints.push({ index: i, node: nodeIdx, up: upJoint, name: rawName, at: restPos[nodeIdx] });
    // Under a node that is stretched unevenly a turn is none any more: no rotation in the file could say where the joint has to go.
    // The joint's own stretch does no harm as long as nothing hangs on it.
    let by = parent[nodeIdx];
    if (by !== -1 && unevenness(worldMat[by]) > EVEN) {
      while (parent[by] !== -1 && unevenness(worldMat[parent[by]]) > EVEN) by = parent[by];
      const s = restScale[by].map((x) => +x.toPrecision(4));
      throw broken(`its skeleton is stretched unevenly: node ${by} (${called(nodes[by])}) has the scale ${s.join(', ')}, and its joints hang on it`, 'Apply the scale in the program that made it, or give all three directions the same one.');
    }
  }

  // Existing animations are kept (same-named ones replaced), so validate their structure and cap their count.
  const existingAnims = json.animations ?? [];
  if (existingAnims.length > MAX_CLIPS) throw broken(`it has ${existingAnims.length} animations: at most ${MAX_CLIPS}`);
  const ANIM_PATHS = new Set(['translation', 'rotation', 'scale', 'weights']);
  for (let ai = 0; ai < existingAnims.length; ai++) {
    const anim = existingAnims[ai];
    if (!Array.isArray(anim.samplers) || !anim.samplers.every(isPlain) || anim.samplers.length > 4096) throw broken(`animation ${ai} has broken samplers`);
    for (const sm of anim.samplers) {
      if (!isWhole(sm.input) || sm.input >= accessors.length || !isWhole(sm.output) || sm.output >= accessors.length) {
        throw broken(`animation ${ai} sampler points to a missing accessor`);
      }
    }
    if (!Array.isArray(anim.channels) || !anim.channels.every(isPlain) || anim.channels.length > 4096) throw broken(`animation ${ai} has broken channels`);
    for (const ch of anim.channels) {
      if (!isWhole(ch.sampler) || ch.sampler >= anim.samplers.length) throw broken(`animation ${ai} channel points to a missing sampler`);
      if (!isPlain(ch.target) || !ANIM_PATHS.has(ch.target.path)) throw broken(`animation ${ai} channel has a broken target`);
      if (has(ch.target, 'node') && (!isWhole(ch.target.node) || ch.target.node >= nodes.length)) throw broken(`animation ${ai} channel points to a missing node`);
    }
  }

  return { json, bin, bufLen, parent, order, restTrans, restRot, restScale, restPos, invA, orthoA, joints };
}

/** Encodes the validated rest skeleton into binary rest.bin for the sandboxed Blood program. */
export function encodeRest(skeleton) {
  const parts = [];
  const u32 = (x) => { const b = Buffer.alloc(4); b.writeUInt32LE(x >>> 0, 0); return b; };
  const f32x3 = ([x, y, z]) => { const b = Buffer.alloc(12); b.writeFloatLE(x, 0); b.writeFloatLE(y, 4); b.writeFloatLE(z, 8); return b; };
  parts.push(u32(skeleton.joints.length));
  for (const j of skeleton.joints) {
    const nameBytes = Buffer.from(j.name, 'utf8');
    parts.push(u32(j.up + 1), f32x3(j.at), u32(nameBytes.length), nameBytes);
  }
  return Buffer.concat(parts);
}

/** Parses binary moves.bin emitted by carve.moved_onto into { clips, arms }: validated world-space clip tracks, and the joints of each arm, from the upper arm to the hand. */
export function decodeMoves(rawBytes, jointCount) {
  const b = Buffer.isBuffer(rawBytes) ? rawBytes : Buffer.from(rawBytes);
  let at = 0;
  const need = (n) => { if (at + n > b.length) throw Error('its movement numbers are cut off'); };
  const u32 = () => { need(4); const v = b.readUInt32LE(at); at += 4; return v; };
  const f32 = () => { need(4); const v = b.readFloatLE(at); at += 4; return v; };
  const text = () => { const n = u32(); if (n > 1024) throw Error('a clip name is too long'); need(n); const s = b.toString('utf8', at, at + n); at += n; return s; };

  const clipCount = u32();
  if (clipCount === 0) throw Error('it wrote no movements');
  if (clipCount > MAX_CLIPS) throw Error(`it has ${clipCount} clips: at most ${MAX_CLIPS}`);
  const seenClips = new Set();
  const clips = [];
  for (let ci = 0; ci < clipCount; ci++) {
    const name = text(), seconds = f32(), speed = f32(), lands = f32(), roundCode = u32(), moments = u32(), heldCount = u32();
    if (!JOINT_NAME.test(name)) throw Error(`one of its clips is called ${JSON.stringify(plainly(name))}: a name has 1 to 64 plain letters`);
    if (seenClips.has(name)) throw Error(`two of its clips are called ${plainly(name)}`);
    seenClips.add(name);
    if (!(seconds > 0 && seconds <= 600)) throw Error(`the clip ${plainly(name)} takes ${seconds} seconds: more than 0 and at most 600`);
    if (!(speed >= 0 && speed < 1000 && lands >= 0 && lands < 1)) throw Error(`the clip ${plainly(name)} has an invalid speed or landing share`);
    if (roundCode > 2) throw Error(`the clip ${plainly(name)} has an invalid loop flag`);
    if (moments < 2 || moments > MAX_MOMENTS) throw Error(`the clip ${plainly(name)} has ${moments} moments: 2 to ${MAX_MOMENTS}`);
    if (heldCount > MAX_HELD) throw Error(`the clip ${plainly(name)} holds more than ${MAX_HELD} joints`);
    const held = [];
    for (let h = 0; h < heldCount; h++) {
      const joint = u32(), from = f32(), to = f32(), onRaw = u32(), slide = (onRaw & 0x80000000) !== 0, on = (onRaw & 0x7fffffff) - 1;
      if ((slide && on < 0) || !(joint < jointCount && on < jointCount && on !== joint && from >= 0 && from <= 1 && to > from && to <= from + 1)) {
        throw Error(`the clip ${plainly(name)} holds a joint that can't be`);
      }
      held.push({ joint, from, to, ...(on >= 0 ? { on } : {}), ...(slide ? { slide } : {}) });
    }
    const movedCount = u32();
    if (movedCount > jointCount) throw Error(`the clip ${plainly(name)} moves more joints than the skeleton has`);
    const tracks = new Map();
    for (let mi = 0; mi < movedCount; mi++) {
      const joint = u32(), flags = u32();
      if (joint >= jointCount || tracks.has(joint) || (flags & ~3) !== 0 || flags === 0) {
        throw Error(`the clip ${plainly(name)} has a broken joint track`);
      }
      let pos = null, quat = null;
      if (flags & 1) {
        pos = new Array(moments);
        for (let k = 0; k < moments; k++) {
          const p = [f32(), f32(), f32()];
          if (!p.every((x) => Number.isFinite(x) && Math.abs(x) < MAX_COORD)) throw Error(`the clip ${plainly(name)} gives a joint a non-finite place`);
          pos[k] = p;
        }
      }
      if (flags & 2) {
        quat = new Array(moments);
        for (let k = 0; k < moments; k++) {
          const q = [f32(), f32(), f32(), f32()];
          if (!q.every(Number.isFinite)) throw Error(`the clip ${plainly(name)} gives a joint a non-finite turn`);
          const l = Math.hypot(...q);
          if (!(l > 0.5 && l < 2.0)) throw Error(`the clip ${plainly(name)} gives a joint a turn that is none`);
          quat[k] = q.map((x) => x / l);
        }
      }
      tracks.set(joint, { pos, quat });
    }
    clips.push({ name, seconds, speed, lands, round: [undefined, true, false][roundCode], moments, held, tracks });
  }
  const arms = Array.from({ length: Math.min(u32(), jointCount) }, () => [u32(), u32(), u32()]);
  if (!arms.flat().every((j) => j < jointCount)) throw Error('one of its arms has a joint that can\'t be');
  if (at !== b.length) throw Error('its movement numbers have trailing bytes');
  return { clips, arms };
}

/** Converts world-space clip tracks into glTF local channels on the original skeleton and writes a new .glb. */
/** Takes the clips `gone` out of `doc`, and with them the numbers that nothing else in the file uses. Gives back what is left of `bin`. */
function without(doc, bin, gone) {
  const usedBy = (clips) => new Set(clips.flatMap((a) => a.samplers.flatMap((s) => [s.input, s.output])));
  const theirs = usedBy([...gone]), others = usedBy((doc.animations ?? []).filter((a) => !gone.has(a)));
  for (const a of gone) { a.samplers = []; a.channels = []; }
  // an extension that orc doesn't know may name numbers in its own way: then they all stay
  let strange = false;
  JSON.stringify(doc, (k, v) => { if (k === 'extensions' && isPlain(v) && !Object.keys(v).every((e) => LOOKS_ONLY.test(e))) strange = true; return v; });
  if (strange || !theirs.size) return bin;
  const list = (x) => (Array.isArray(x) ? x.filter(isPlain) : []), pieces = (doc.meshes ?? []).flatMap((m) => list(m.primitives)), lists = pieces.flatMap((p) => [p.attributes, ...list(p.targets)]).filter(isPlain);
  for (const l of lists) for (const i of Object.values(l)) others.add(i);
  for (const p of pieces) others.add(p.indices);
  for (const s of doc.skins ?? []) others.add(s.inverseBindMatrices);
  const dead = new Set([...theirs].filter((i) => !others.has(i)));
  const viewsOf = (a) => [a, a.sparse?.indices, a.sparse?.values].filter((x) => x?.bufferView !== undefined), images = doc.images ?? [];
  const living = new Set([...doc.accessors.filter((_, i) => !dead.has(i)).flatMap(viewsOf), ...images].map((x) => x.bufferView));
  const deadViews = new Set(doc.accessors.filter((_, i) => dead.has(i)).flatMap(viewsOf).map((x) => x.bufferView).filter((i) => !living.has(i)));

  // what stays moves together, and keeps its place within four bytes
  const parts = [], runs = [];
  let at = 0;
  for (const v of doc.bufferViews.filter((_, i) => !deadViews.has(i)).sort((a, b) => (a.byteOffset ?? 0) - (b.byteOffset ?? 0))) {
    const from = v.byteOffset ?? 0, to = from + v.byteLength;
    if (!runs.length || from - from % 4 > runs.at(-1).to) runs.push({ from: from - from % 4, to, views: [] });
    runs.at(-1).to = Math.max(runs.at(-1).to, to);
    runs.at(-1).views.push(v);
  }
  for (const { from, to, views } of runs) {
    for (const v of views) v.byteOffset = (v.byteOffset ?? 0) - from + at;
    parts.push(bin.subarray(from, to), Buffer.alloc(-(to - from) & 3));
    at += to - from + (-(to - from) & 3);
  }
  const renumbered = (list, out) => { let n = 0; return list.map((_, i) => (out.has(i) ? -1 : n++)); };
  const accessor = renumbered(doc.accessors, dead), view = renumbered(doc.bufferViews, deadViews);
  doc.accessors = doc.accessors.filter((_, i) => !dead.has(i));
  doc.bufferViews = doc.bufferViews.filter((_, i) => !deadViews.has(i));
  for (const x of [...doc.accessors.flatMap(viewsOf), ...images]) if (x.bufferView !== undefined) x.bufferView = view[x.bufferView];
  for (const l of lists) for (const k of Object.keys(l)) if (isWhole(l[k]) && l[k] < accessor.length) l[k] = accessor[l[k]];
  for (const p of pieces) if (isWhole(p.indices) && p.indices < accessor.length) p.indices = accessor[p.indices];
  for (const s of doc.skins ?? []) if (s.inverseBindMatrices !== undefined) s.inverseBindMatrices = accessor[s.inverseBindMatrices];
  for (const a of doc.animations) for (const s of a.samplers) { s.input = accessor[s.input]; s.output = accessor[s.output]; }
  return Buffer.concat(parts);
}

export function applyMoves(skeleton, movesBytes) {
  const { clips, arms } = decodeMoves(movesBytes, skeleton.joints.length);
  const { parent, order, restTrans, restRot, restPos, invA, orthoA, joints } = skeleton;
  const nodeCount = order.length;
  const jointByNode = new Map(joints.map((j) => [j.node, j]));

  // Deep-clone JSON safely and strip old animations cleanly
  const doc = JSON.parse(JSON.stringify(skeleton.json));
  doc.asset = {
    version: '2.0',
    generator: MOVE_GENERATOR,
    // who made it and under which licence stays with the model: programs write it into any of the three
    ...Object.fromEntries(['copyright', 'extras', 'extensions'].filter((k) => has(skeleton.json.asset, k)).map((k) => [k, skeleton.json.asset[k]])),
  };
  doc.bufferViews = doc.bufferViews ? [...doc.bufferViews] : [];
  doc.accessors = doc.accessors ? [...doc.accessors] : [];

  // Pad existing BIN to 4-byte alignment before appending animation data
  const names = new Set(clips.map((c) => c.name)), gone = new Set((doc.animations ?? []).filter((a) => typeof a.name === 'string' && names.has(a.name)));
  const baseBin = without(doc, skeleton.bin.subarray(0, skeleton.bufLen), gone);
  const basePad = Buffer.alloc(-baseBin.length & 3);
  const binParts = [baseBin, basePad];
  let binAt = baseBin.length + basePad.length;

  const pushView = (buf) => {
    const idx = doc.bufferViews.push({ buffer: 0, byteOffset: binAt, byteLength: buf.length }) - 1;
    const pad = Buffer.alloc(-buf.length & 3);
    binParts.push(buf, pad);
    binAt += buf.length + pad.length;
    return idx;
  };
  const pushFloats = (list, type, more = {}) => {
    const width = type === 'SCALAR' ? 1 : type === 'VEC3' ? 3 : 4;
    const buf = Buffer.alloc(list.length * 4);
    for (let i = 0; i < list.length; i++) buf.writeFloatLE(list[i], i * 4);
    return doc.accessors.push({ bufferView: pushView(buf), componentType: 5126, count: list.length / width, type, ...more }) - 1;
  };

  const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const IQ = [0, 0, 0, 1];
  const ZERO = [0, 0, 0];

  const animations = [];
  const moved = Object.create(null);
  const speeds = Object.create(null);
  const told = [];
  const clipMeta = [];
  const checkClips = [];

  for (const clip of clips) {
    const { name, seconds, speed, lands, moments, held, tracks } = clip;
    const times = Array.from({ length: moments }, (_, k) => (k / (moments - 1)) * seconds);
    const input = pushFloats(times, 'SCALAR', { min: [0], max: [Math.fround(seconds)] });

    // Preallocate per-moved-joint output arrays
    const movedJoints = [...tracks.keys()].sort((a, b) => a - b);
    const outRot = new Map(), outTrans = new Map(), rotChanged = new Map(), transChanged = new Map();
    for (const jIdx of movedJoints) {
      outRot.set(jIdx, new Array(moments));
      outTrans.set(jIdx, new Array(moments));
      rotChanged.set(jIdx, false);
      transChanged.set(jIdx, false);
    }

    // Solve all moments iteratively in topological node order
    const dq = new Array(nodeCount);
    const wp = new Array(nodeCount);
    for (let k = 0; k < moments; k++) {
      for (let oi = 0; oi < nodeCount; oi++) {
        const u = order[oi], p = parent[u];
        const jInfo = jointByNode.get(u);
        const tr = jInfo ? tracks.get(jInfo.index) : undefined;
        const pDq = p >= 0 ? dq[p] : IQ;
        const pWp = p >= 0 ? wp[p] : ZERO;
        const rigidP = p >= 0 ? add3(pWp, rotVec(pDq, sub3(restPos[u], restPos[p]))) : restPos[u];
        if (tr) {
          dq[u] = tr.quat ? tr.quat[k] : pDq;
          wp[u] = tr.pos ? tr.pos[k] : rigidP;
          // Convert world (wp[u], dq[u]) back into glTF local (t', r') relative to actual glTF parent p
          const Op = p >= 0 ? orthoA[p] : I3;
          const invAp = p >= 0 ? invA[p] : I3;
          const rel = quatMul(quatConj(pDq), dq[u]);
          const rLocalMat = mul3(mul3(transpose3(Op), quatToMat3(rel)), mul3(Op, quatToMat3(restRot[u])));
          let qLocal = mat3ToQuat(rLocalMat);
          if (k > 0) {
            const prev = outRot.get(jInfo.index)[k - 1];
            if (qLocal[0] * prev[0] + qLocal[1] * prev[1] + qLocal[2] * prev[2] + qLocal[3] * prev[3] < 0) {
              qLocal = [-qLocal[0], -qLocal[1], -qLocal[2], -qLocal[3]];
            }
          }
          outRot.get(jInfo.index)[k] = qLocal;
          const r0 = restRot[u];
          if (1 - Math.abs(qLocal[0] * r0[0] + qLocal[1] * r0[1] + qLocal[2] * r0[2] + qLocal[3] * r0[3]) > 1e-9) {
            rotChanged.set(jInfo.index, true);
          }

          const tLocal = mat3Vec(invAp, rotVec(quatConj(pDq), sub3(wp[u], pWp)));
          outTrans.get(jInfo.index)[k] = tLocal;
          const drift = sub3(wp[u], rigidP);
          if (Math.hypot(drift[0], drift[1], drift[2]) > 1e-5) {
            transChanged.set(jInfo.index, true);
          }
        } else {
          dq[u] = pDq;
          wp[u] = rigidP;
        }
      }
    }

    const samplers = [], channels = [], movedNames = [];
    for (const jIdx of movedJoints) {
      const node = joints[jIdx].node;
      let any = false;
      if (transChanged.get(jIdx)) {
        const output = pushFloats(outTrans.get(jIdx).flat(), 'VEC3');
        channels.push({ sampler: samplers.push({ input, output, interpolation: 'LINEAR' }) - 1, target: { node, path: 'translation' } });
        any = true;
      }
      if (rotChanged.get(jIdx)) {
        const output = pushFloats(outRot.get(jIdx).flat(), 'VEC4');
        channels.push({ sampler: samplers.push({ input, output, interpolation: 'LINEAR' }) - 1, target: { node, path: 'rotation' } });
        any = true;
      }
      if (any) movedNames.push(joints[jIdx].name);
    }
    if (!channels.length) throw Error(`the clip ${plainly(name)} moves nothing`);
    animations.push({ name, samplers, channels });
    moved[name] = movedNames;
    if (speed) speeds[name] = +speed.toFixed(3);
    told.push(`${name}: ${+seconds.toFixed(2)} s${speed ? `, made for ${+speed.toFixed(3)} metres a second` : ''}, moves ${movedNames.join(', ')}`);
    const nodeHeld = held.map((h) => ({ node: joints[h.joint].node, from: h.from, to: h.to, ...(h.on !== undefined ? { on: joints[h.on].node } : {}), ...(h.slide ? { slide: true } : {}) }));
    clipMeta.push({ name, seconds, speed, lands, round: clip.round, held: nodeHeld });
    checkClips.push({ name, seconds, speed, lands, round: clip.round, held: nodeHeld });
  }

  // Record which skin joints are feet so orc model and moves-check know without guessing.
  // Include both heel and toe when both are held: external rigs often bind boot geometry to the ankle/foot bone.
  // Clips that stay from the source may walk on feet that no new one holds. When the source names none, nothing is known of
  // them, and nothing is written. Else those stay, and a new clip that goes somewhere adds its own: what a wave holds is no foot.
  const stays = (doc.animations ?? []).some((a) => !checkClips.some((c) => c.name === a.name)), said = feetSaid(doc);
  if (doc.skins?.length && checkClips.length && checkClips.every((c) => c.round !== undefined) && (!stays || (said && checkClips.some((c) => c.speed > 0)))) {
    const skin0 = doc.skins[0];
    const footNodes = checkClips.flatMap((c) => c.held.filter((h) => h.on === undefined).map((h) => h.node));
    const feet = [...new Set([...(stays ? said : []), ...footNodes.map((n) => skin0.joints.indexOf(n)).filter((i) => i >= 0)])].sort((a, b) => a - b);
    skin0.extras = { ...(isPlain(skin0.extras) ? skin0.extras : {}), feet };
  }
  // and which are arms: the figure's own lines say it. One of which the skin doesn't have every joint is left out.
  // While clips stay from the source, so do its arms, but not one that shares a joint with a new one: that is the same arm, told anew.
  if (doc.skins?.length && arms.length) {
    const skin0 = doc.skins[0], worn = arms.map((arm) => arm.map((j) => skin0.joints.indexOf(joints[j].node))).filter((arm) => arm.every((i) => i >= 0));
    const taken = new Set(worn.flat()), kept = stays ? armsSaid(doc).map((arm) => arm.map((n) => skin0.joints.indexOf(n))).filter((arm) => !arm.some((i) => taken.has(i))) : [];
    if (worn.length) skin0.extras = { ...(isPlain(skin0.extras) ? skin0.extras : {}), arms: [...worn, ...kept].slice(0, 16) };
  }

  // Keep existing animations from the source file; replace any with the same name and say so.
  const newByName = new Map(animations.map((a) => [a.name, a]));
  const replaced = new Set();
  const mergedAnims = [];
  for (const old of doc.animations ?? []) {
    if (typeof old.name === 'string' && newByName.has(old.name)) {
      if (!replaced.has(old.name)) {
        mergedAnims.push(newByName.get(old.name));
        replaced.add(old.name);
        told.push(`replaced existing clip ${plainly(old.name)}`);
      }
    } else {
      mergedAnims.push(old);
    }
  }
  for (const a of animations) if (!replaced.has(a.name)) mergedAnims.push(a);
  if (mergedAnims.length > MAX_CLIPS) throw Error(`keeping existing clips and adding new ones makes ${mergedAnims.length} clips: at most ${MAX_CLIPS}`);
  doc.animations = mergedAnims;
  doc.buffers = [{ byteLength: binAt }];

  const jRaw = Buffer.from(JSON.stringify(doc), 'utf8');
  const jsonChunk = Buffer.concat([jRaw, Buffer.alloc(-jRaw.length & 3, 0x20)]);
  const binChunk = Buffer.concat(binParts);
  const head = Buffer.alloc(20);
  head.write('glTF', 0, 'latin1');
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(28 + jsonChunk.length + binChunk.length, 8);
  head.writeUInt32LE(jsonChunk.length, 12);
  head.write('JSON', 16, 'latin1');
  const binHead = Buffer.alloc(8);
  binHead.writeUInt32LE(binChunk.length, 0);
  binHead.write('BIN\0', 4, 'latin1');
  return { bytes: Buffer.concat([head, jsonChunk, binHead, binChunk]), told, moved, speeds, replaced: [...replaced], clipMeta, clips: checkClips };
}
