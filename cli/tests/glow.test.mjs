// What glows in a shape of orc make gets a picture of its own in the file; what doesn't has none.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { packed } from '../lib/pack.mjs';

/** One triangle with pictures of 16 points, as carve/painted.blood writes it. `glow`: how much each point glows, or null. */
function part(glow) {
  const size = 16, head = Buffer.alloc(16), corners = Buffer.alloc(3 * 32), order = Buffer.alloc(12), art = Buffer.alloc(size * size * 9);
  [3, 3, size + (glow ? 65536 : 0), 0].forEach((x, i) => head.writeUInt32LE(x, i * 4));
  [[0, 0, 0, 0, 0, 1, 0, 0], [1, 0, 0, 0, 0, 1, 1, 0], [0, 1, 0, 0, 0, 1, 0, 1]].forEach((c, i) => c.forEach((x, j) => corners.writeFloatLE(x, i * 32 + j * 4)));
  [0, 1, 2].forEach((x, i) => order.writeUInt32LE(x, i * 4));
  for (let i = 0; i < size * size; i++) [200, 100, 50, 128, 128, 255, 255, 180, 0].forEach((x, j) => { art[i * 9 + j] = x; });
  return Buffer.concat([head, corners, order, art, ...(glow ? [Buffer.alloc(size * size, glow)] : [])]);
}
async function file(t, bytes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-glow-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'a.part'), bytes);
  const glb = (await packed([['a', path.join(dir, 'a.part')]])).bytes;
  return JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
}

test('only what glows has a picture of its light', async (t) => {
  const [dark, lit] = [await file(t, part(null)), await file(t, part(255))];
  assert.equal(dark.images.length, 3);
  assert.equal(dark.materials[0].emissiveTexture, undefined);
  assert.equal(dark.materials[0].emissiveFactor, undefined);
  assert.equal(lit.images.length, 4);
  assert.deepEqual(lit.materials[0].emissiveTexture, { index: 3 });
  assert.deepEqual(lit.materials[0].emissiveFactor, [1, 1, 1]);
});
test('a file that says it glows and ends too early is refused', async (t) => {
  await assert.rejects(file(t, part(255).subarray(0, -1)), /is not whole/);
});
