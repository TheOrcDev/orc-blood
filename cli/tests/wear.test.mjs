// Old surfaces, by their pixels: whether the card takes the shader, whether each stuff ages, and whether what is new stays as it was. The
// tests in Blood only see the commands.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import zlib from 'node:zlib';
import { throwAway } from '../lib/cache.mjs';
import { assemble } from '../lib/new.mjs';

const REPO = path.join(import.meta.dirname, '../..'), at = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-wear-'));
after(() => throwAway(at));

// Nine boxes side by side, one for each stuff that ages, in front of nothing. At step 1 all is new, from step 2 on all is old but the last
// box, which says that it stays new. Above them a wall in two pieces.
const STUFFS = ['Plain', 'Stone', 'Brick', 'Tile', 'Wood', 'Metal', 'Rust', 'Cloth', 'Plaster'];
const GAME = `namespace game
pub struct Play { steps: u32 = 0 }
impl kit.Game for Play {
    fn about() -> kit.About { kit.about("Old and new") }
    fn meshes(_level: u32) -> Vec<kit.Mesh> { [] }
    fn wears() -> bool { true }
    fn start(_seed: u64, _level: u32) -> Self { Play {} }
    fn step(mut g: Self, _i: kit.Input, mut _sound: kit.Sound) { g.steps += 1 }
    fn draw(g: Self, mut p: kit.Picture) {
        p.camera = kit.camera(kit.vec3(0.0, 1.0, 8.0), kit.vec3(0.0, 1.0, 0.0), 40.0)
        p.sun = kit.vec3(0.3, 0.6, 0.8)
        p.clouds = 0.0
        if g.steps > 1 { p.wear = .Some(kit.Wear { age: 0.9, rain: 0.8, touch: 0.5, damp: 0.8, knocks: 0.8 }) }
        let k = 0.0f32
        for stuff in [${STUFFS.map((s) => `kit.Stuff.${s}`).join(', ')}] {
            p.add(kit.Thing { shape: .Box, at: kit.vec3(-4.0 + k, 0.0, 0.0), size: kit.vec3(0.8, 1.4, 0.4), color: kit.rgb(0xB0A090), stuff })
            k += 0.9
        }
        p.add(kit.Thing { shape: .Box, at: kit.vec3(-4.0 + k, 0.0, 0.0), size: kit.vec3(0.8, 1.4, 0.4), color: kit.rgb(0xB0A090), stuff: .Stone, wear: .Some(kit.worn(0.0)) })
        for x in [-1.0f32, 1.0] { p.add(kit.Thing { shape: .Box, at: kit.vec3(x, 2.2, 0.0), size: kit.vec3(2.0, 1.4, 0.4), color: kit.rgb(0xB0A090), stuff: .Stone }) }
    }
    fn numbers(_g: Self, mut _n: kit.Numbers) {}
    fn state(_g: Self) -> kit.State { .Playing }
    fn auto(_g: Self) -> Option<kit.Moves> { .None }
}
`;
/** A PNG as `orc see` writes them, 8 bits a colour: how bright each point is, 0 to 765. */
function bright(file) {
  const b = fs.readFileSync(file), wide = b.readUInt32BE(16), high = b.readUInt32BE(20), size = { 2: 3, 6: 4 }[b[25]], parts = [];
  for (let k = 8; k < b.length; k += 12 + b.readUInt32BE(k)) if (b.toString('latin1', k + 4, k + 8) === 'IDAT') parts.push(b.subarray(k + 8, k + 8 + b.readUInt32BE(k)));
  const raw = zlib.inflateSync(Buffer.concat(parts)), row = wide * size, out = Buffer.alloc(row * high);
  for (let y = 0; y < high; y++) for (let x = 0; x < row; x++) {
    const [left, up, slant] = [x >= size ? out[y * row + x - size] : 0, y ? out[(y - 1) * row + x] : 0, y && x >= size ? out[(y - 1) * row + x - size] : 0], p = left + up - slant;
    const guess = [0, left, up, (left + up) >> 1, Math.abs(p - left) <= Math.abs(p - up) && Math.abs(p - left) <= Math.abs(p - slant) ? left : Math.abs(p - up) <= Math.abs(p - slant) ? up : slant][raw[y * (row + 1)]];
    out[y * row + x] = raw[y * (row + 1) + 1 + x] + guess;
  }
  return { wide, high, at: (x, y) => { const k = (Math.round(y) * wide + Math.round(x)) * size; return out[k] + out[k + 1] + out[k + 2]; } };
}
// Where a place in the plane of the fronts, 7.8 m from the eye, lies in a picture of 960 x 540.
const scale = 270 / (7.8 * Math.tan(20 * Math.PI / 180)), X = (x) => 480 + x * scale, Y = (y) => 270 - (y - 1) * scale;
const mean = (p, x0, x1, y0, y1) => { let sum = 0, n = 0; for (let y = Math.ceil(Y(y1)); y <= Y(y0); y++) for (let x = Math.ceil(X(x0)); x <= X(x1); x++) { sum += p.at(x, y); n++; } return sum / n; };

for (const level of ['low', 'medium']) test(`on ${level} the card takes the shader, each stuff ages, and what is new stays as it was`, async (t) => {
  const from = path.join(at, 'from'), game = path.join(at, 'game');
  if (!fs.existsSync(game)) {
    fs.mkdirSync(path.join(from, 'game'), { recursive: true });
    for (const f of ['package.blood', 'web.blood']) fs.copyFileSync(path.join(REPO, 'kit/example/game', f), path.join(from, 'game', f));
    fs.writeFileSync(path.join(from, 'game/game.blood'), GAME);
    assemble(from, game, 'old-and-new');
  }
  const { code, said } = await new Promise((done) => {
    const c = spawn(process.execPath, [path.join(REPO, 'cli/orc.mjs'), 'see', '--at', '1', '--at', '2', '--size', '960x540', '--level', level, '--no-words', '--out', path.join(at, `${level}.png`)], { cwd: game }), said = [];
    for (const s of [c.stdout, c.stderr]) s.on('data', (d) => said.push(d));
    c.on('close', (code) => done({ code, said: Buffer.concat(said).toString() }));
  });
  assert.equal(code, 0, said);
  const [fresh, old] = [1, 2].map((n) => bright(path.join(at, `${level}-${(n / 60).toFixed(2)}s.png`)));
  const told = [];
  STUFFS.forEach((stuff, k) => {
    const x = -4 + 0.9 * k;
    let far = 0, n = 0;
    for (let i = Math.ceil(X(x - 0.35)); i <= X(x + 0.35); i++) for (let j = Math.ceil(Y(0.65)); j <= Y(-0.65); j++) { far += Math.abs(fresh.at(i, j) - old.at(i, j)); n++; }
    told.push(`${stuff} ${(far / n).toFixed(0)}`);
    assert.ok(far / n > 25, `${stuff} looks hardly older: ${told.at(-1)}`);
    // drawn, and not black
    assert.ok(mean(old, x - 0.35, x + 0.35, -0.65, 0.65) > 60, `${stuff} is black`);
  });
  t.diagnostic(`how far old is from new, of 765: ${told.join(', ')}`);
  // new plaster is one even colour, without a bare place
  { const x = -4 + 0.9 * STUFFS.indexOf('Plaster'), all = []; for (let i = Math.ceil(X(x - 0.3)); i <= X(x + 0.3); i++) for (let j = Math.ceil(Y(0.6)); j <= Y(-0.6); j++) all.push(fresh.at(i, j)); all.sort((a, b) => a - b);
    assert.ok(all[Math.floor(all.length * 0.01)] > all[Math.floor(all.length / 2)] * 0.85, `new plaster has dark places: ${all[Math.floor(all.length * 0.01)]} beside ${all[Math.floor(all.length / 2)]}`); }
  // the box that says so is the same to the last point, though everything round it has another shader now
  const last = -4 + 0.9 * STUFFS.length;
  for (let i = Math.ceil(X(last - 0.35)); i <= X(last + 0.35); i++) for (let j = Math.ceil(Y(0.65)); j <= Y(-0.65); j++) assert.equal(old.at(i, j), fresh.at(i, j), `at ${i}, ${j}`);
  // a wall in two pieces shows no line where they meet: the strip there is about as bright as those beside it
  const strip = (x) => mean(old, x - 0.03, x + 0.03, 1.7, 2.7), joint = strip(0), beside = [-0.2, -0.13, 0.13, 0.2].map(strip);
  t.diagnostic(`at the joint ${joint.toFixed(0)}, beside it ${beside.map((v) => v.toFixed(0)).join(', ')}`);
  assert.ok(joint > Math.min(...beside) * 0.9 && joint < Math.max(...beside) * 1.1, 'the joint of the wall shows');
});

// Boards that touch. Between them is a fine dark gap, because their edges are broken. If the light that reads the store takes those edges for whole, the
// gap is filled: so low and medium are held against high, which works everything out in the picture itself.
const BOARDS = GAME.replace(/ {8}p\.camera = [\s\S]*?\n {4}\}\n {4}fn numbers/, () => `        p.camera = kit.camera(kit.vec3(-0.18, 1.1, 0.8), kit.vec3(0.07, 1.05, 0.0), 40.0)
        p.sun = kit.vec3(0.3, 0.6, 0.8)
        p.clouds = 0.0
        p.wear = .Some(kit.Wear { age: 0.9, rain: 0.8, touch: 0.5, damp: 0.8, knocks: 1.0 })
        for i in 0..9u32 { p.add(kit.Thing { shape: .Box, at: kit.vec3(i.to_f32() * 0.14 - 0.56, 1.0, 0.0), size: kit.vec3(0.14, 1.0, 0.1), color: kit.rgb(0xB0A090), stuff: .Wood }) }
    }
    fn numbers`);
test('on low and medium old boards that touch have the same dark gaps between them as on high', async (t) => {
  assert.match(BOARDS, /0\.14 - 0\.56/);
  const from = path.join(at, 'boards-from'), game = path.join(at, 'boards');
  fs.mkdirSync(path.join(from, 'game'), { recursive: true });
  for (const f of ['package.blood', 'web.blood']) fs.copyFileSync(path.join(REPO, 'kit/example/game', f), path.join(from, 'game', f));
  fs.writeFileSync(path.join(from, 'game/game.blood'), BOARDS);
  assemble(from, game, 'old-boards');
  const pictures = {};
  for (const level of ['high', 'medium', 'low']) {
    const out = path.join(at, `boards-${level}.png`);
    const { code, said } = await new Promise((done) => {
      const c = spawn(process.execPath, [path.join(REPO, 'cli/orc.mjs'), 'see', '--at', '1', '--size', '960x540', '--level', level, '--no-words', '--out', out], { cwd: game }), said = [];
      for (const s of [c.stdout, c.stderr]) s.on('data', (d) => said.push(d));
      c.on('close', (code) => done({ code, said: Buffer.concat(said).toString() }));
    });
    assert.equal(code, 0, said);
    pictures[level] = bright(out);
  }
  const { high } = pictures, filled = {};
  for (const level of ['medium', 'low']) {
    const p = pictures[level];
    filled[level] = 0;
    for (let y = 0; y < p.high; y++) for (let x = 0; x < p.wide; x++) if (p.at(x, y) - high.at(x, y) > 120) filled[level]++;
  }
  t.diagnostic(`points much lighter than on high, of ${high.wide * high.high}: medium ${filled.medium}, low ${filled.low}`);
  // with whole edges in the light it was 2,100 to 4,000
  for (const level of ['medium', 'low']) assert.ok(filled[level] < 1500, `${level}: ${filled[level]} points are much lighter than on high: gaps between boards are filled`);
});

test('on high, where the finest looks are, the card takes the shader too', async () => {
  const game = path.join(at, 'game');
  const { code, said } = await new Promise((done) => {
    const c = spawn(process.execPath, [path.join(REPO, 'cli/orc.mjs'), 'see', '--at', '2', '--size', '480x270', '--level', 'high', '--no-words', '--out', path.join(at, 'high.png')], { cwd: game }), said = [];
    for (const s of [c.stdout, c.stderr]) s.on('data', (d) => said.push(d));
    c.on('close', (code) => done({ code, said: Buffer.concat(said).toString() }));
  });
  assert.equal(code, 0, said);
  const p = bright(path.join(at, 'high.png'));
  let sum = 0;
  for (let x = 40; x < 440; x += 4) sum += p.at(x, 175);
  assert.ok(sum / 100 > 60, 'the row of boxes is black');
});
