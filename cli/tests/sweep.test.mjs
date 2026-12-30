// The light behind a blade, by its pixels: an even edge, and light that fades. What the shader makes of the strokes no test in Blood can see.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import zlib from 'node:zlib';
import { throwAway } from '../lib/cache.mjs';
import { assemble } from '../lib/new.mjs';

const REPO = path.join(import.meta.dirname, '../..'), at = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-sweep-'));
after(() => throwAway(at));

// A hand one metre up turns half round in 0.2 s, evenly, and then holds still. The sword it swings is one metre long and can't be seen.
const GAME = `namespace game
pub struct Play { arm: kit.Actor, steps: u32 = 0 }
impl kit.Game for Play {
    fn about() -> kit.About { kit.about("An arm") }
    fn meshes(_level: u32) -> Vec<kit.Mesh> { [] }
    fn figures() -> Vec<str> { ["arm.glb"] }
    fn start(_seed: u64, _level: u32) -> Self { Play { arm: kit.actor("arm.glb", 1.0, kit.Vec3 {}) } }
    fn step(mut g: Self, _i: kit.Input, mut _sound: kit.Sound) {
        g.steps += 1
        g.arm.act("Turn", g.steps)
        g.arm.step(kit.Vec3 {}, kit.AHEAD)
    }
    fn draw(g: Self, mut p: kit.Picture) {
        p.camera = kit.camera(kit.vec3(0.0, 1.0, 3.4), kit.UP, 40.0)
        p.sky = kit.rgb(0x000000)
        p.horizon = kit.rgb(0x000000)
        p.sun_color = kit.rgb(0x000000)
        p.bloom = 0.0
        p.actor(g.arm)
        p.sweep(g.arm, "hand", kit.RIGHT.times(0.3), kit.RIGHT, kit.rgb(0xFFFFFF), 0.12)
    }
    fn numbers(_g: Self, mut _n: kit.Numbers) {}
    fn state(_g: Self) -> kit.State { .Playing }
    fn auto(_g: Self) -> Option<kit.Moves> { .None }
}
`;
function arm() {
  const bins = [], views = [], accessors = [];
  const put = (array, componentType, type, count, more = {}) => {
    const b = Buffer.from(array.buffer);
    views.push({ buffer: 0, byteOffset: bins.reduce((n, x) => n + x.length, 0), byteLength: b.length });
    bins.push(b, Buffer.alloc(-b.length & 3));
    return accessors.push({ bufferView: views.length - 1, componentType, type, count, ...more }) - 1;
  };
  const POSITION = put(new Float32Array([0, 0, 0, 0.02, 0, 0, 0, 1, 0]), 5126, 'VEC3', 3, { min: [0, 0, 0], max: [0.02, 1, 0] }), NORMAL = put(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 5126, 'VEC3', 3);
  const JOINTS_0 = put(new Uint8Array(12), 5121, 'VEC4', 3), WEIGHTS_0 = put(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 5126, 'VEC4', 3), indices = put(new Uint16Array([0, 1, 2]), 5123, 'SCALAR', 3);
  const bind = put(new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -1, 0, 1]), 5126, 'MAT4', 2);
  const h = Math.SQRT1_2, times = put(new Float32Array([0, 0.1, 0.2, 1]), 5126, 'SCALAR', 4, { min: [0], max: [1] }), turns = put(new Float32Array([0, 0, 0, 1, 0, 0, h, h, 0, 0, 1, 0, 0, 0, 1, 0]), 5126, 'VEC4', 4);
  const bin = Buffer.concat(bins), text = Buffer.from(JSON.stringify({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0, 2] }],
    nodes: [{ name: 'root', children: [1] }, { name: 'hand', translation: [0, 1, 0] }, { name: 'body', mesh: 0, skin: 0 }],
    skins: [{ joints: [0, 1], inverseBindMatrices: bind }], meshes: [{ name: 'body', primitives: [{ attributes: { POSITION, NORMAL, JOINTS_0, WEIGHTS_0 }, indices }] }],
    animations: [{ name: 'Turn', samplers: [{ input: times, output: turns }], channels: [{ sampler: 0, target: { node: 1, path: 'rotation' } }] }],
    accessors, bufferViews: views, buffers: [{ byteLength: bin.length }],
  })), json = Buffer.concat([text, Buffer.alloc(-text.length & 3, 32)]), u32 = (...n) => Buffer.from(new Uint32Array(n).buffer);
  return Buffer.concat([u32(0x46546c67, 2, 28 + json.length + bin.length, json.length, 0x4e4f534a), json, u32(bin.length, 0x004e4942), bin]);
}
/** The green of a PNG as `orc see` writes them, 8 bits a colour. */
function green(file) {
  const b = fs.readFileSync(file), wide = b.readUInt32BE(16), high = b.readUInt32BE(20), size = { 2: 3, 6: 4 }[b[25]], parts = [];
  for (let k = 8; k < b.length; k += 12 + b.readUInt32BE(k)) if (b.toString('latin1', k + 4, k + 8) === 'IDAT') parts.push(b.subarray(k + 8, k + 8 + b.readUInt32BE(k)));
  const raw = zlib.inflateSync(Buffer.concat(parts)), row = wide * size, out = Buffer.alloc(row * high);
  for (let y = 0; y < high; y++) for (let x = 0; x < row; x++) {
    const [left, up, slant] = [x >= size ? out[y * row + x - size] : 0, y ? out[(y - 1) * row + x] : 0, y && x >= size ? out[(y - 1) * row + x - size] : 0], p = left + up - slant;
    const guess = [0, left, up, (left + up) >> 1, Math.abs(p - left) <= Math.abs(p - up) && Math.abs(p - left) <= Math.abs(p - slant) ? left : Math.abs(p - up) <= Math.abs(p - slant) ? up : slant][raw[y * (row + 1)]];
    out[y * row + x] = raw[y * (row + 1) + 1 + x] + guess;
  }
  const there = (x, y) => out[(y * wide + x) * size + 1];
  return { wide, high, at: (x, y) => { const [i, j] = [Math.floor(x), Math.floor(y)], [u, v] = [x - i, y - j]; return (there(i, j) * (1 - u) + there(i + 1, j) * u) * (1 - v) + (there(i, j + 1) * (1 - u) + there(i + 1, j + 1) * u) * v; } };
}

test('behind an even swing the edge is even, and behind a blade that stops the light fades', async (t) => {
  const from = path.join(at, 'from'), game = path.join(at, 'game');
  fs.mkdirSync(path.join(from, 'game'), { recursive: true });
  for (const f of ['package.blood', 'web.blood']) fs.copyFileSync(path.join(REPO, 'kit/example/game', f), path.join(from, 'game', f));
  fs.writeFileSync(path.join(from, 'game/game.blood'), GAME);
  assemble(from, game, 'an-arm');
  fs.mkdirSync(path.join(game, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(game, 'assets/arm.glb'), arm());
  const steps = [12, 14, 16, 22];
  const { code, said } = await new Promise((done) => {
    const c = spawn(process.execPath, [path.join(REPO, 'cli/orc.mjs'), 'see', ...steps.flatMap((n) => ['--at', String(n)]), '--size', '640x640', '--level', 'low', '--no-words', '--out', path.join(at, 'arm.png')], { cwd: game }), said = [];
    for (const s of [c.stdout, c.stderr]) s.on('data', (d) => said.push(d));
    c.on('close', (code) => done({ code, said: Buffer.concat(said).toString() }));
  });
  assert.equal(code, 0, said);
  // The tip goes round on a circle of one metre about the middle of the picture.
  const round = 640 / 2 / (3.4 * Math.tan(20 * Math.PI / 180));
  const rings = steps.map((n) => { const p = green(path.join(at, `arm-${(n / 60).toFixed(2)}s.png`)); return Array.from({ length: 1440 }, (_, k) => { const a = k * Math.PI / 720; return p.at(319.5 + Math.cos(a) * round, 319.5 - Math.sin(a) * round); }); });
  // Long after the blow only what stands there anyway is left.
  const there = rings.at(-1);
  rings.forEach((r, i) => { rings[i] = r.map((v, k) => Math.max(0, v - there[k])); });
  const most = Math.max(...rings[0]), sums = rings.map((r) => r.reduce((a, b) => a + b, 0));
  t.diagnostic(`brightest ${most.toFixed(0)}, light on the ring ${sums.map((s) => s.toFixed(0)).join(', ')}`);
  assert.ok(most > 60 && most < 235, `the brightest of the edge is ${most}: too dark or too bright to see a bead`);
  // From the blade backwards it only gets darker. The way round is the one that gets dark slowly.
  const top = rings[0].indexOf(most), walk = (way) => { const out = []; for (let k = 0; k < 1440; k++) { const v = rings[0][(top + way * k + 1440) % 1440]; if (v < most * 0.03) break; out.push(v); } return out; };
  const trail = [walk(1), walk(-1)].sort((a, b) => b.length - a.length)[0];
  let low = Infinity, bead = 0;
  for (const v of trail) { low = Math.min(low, v); bead = Math.max(bead, v - low); }
  t.diagnostic(`trail over ${trail.length / 4} degrees, largest bead ${bead.toFixed(1)}`);
  assert.ok(trail.length > 200, `the trail is only ${trail.length / 4} degrees long`);
  assert.ok(bead < most * 0.05, `the edge gets brighter again by ${bead.toFixed(1)} of ${most.toFixed(0)}: beads`);
  // It stops at step 12. A little later part of the light is still there, and then less.
  assert.ok(sums[1] > sums[0] * 0.1 && sums[1] < sums[0] * 0.9, `${sums}`);
  assert.ok(sums[2] < sums[1] * 0.8 && sums[2] > 0, `${sums}`);
});
