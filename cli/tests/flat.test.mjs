// The flat test game (cli/tests/flat-game/, issue #545) with this checkout's engine: what `orc see` shows of it. Needs the browser.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import zlib from 'node:zlib';
import { throwAway } from '../lib/cache.mjs';
import { dotsOf } from '../lib/png.mjs';
import { wrong } from '../lib/tools.mjs';
import { kitGame } from './kit-game.mjs';

const ORC = path.join(import.meta.dirname, '../orc.mjs'), FLAT = path.join(import.meta.dirname, 'flat-game');
const missing = ['blood', 'llvm', 'playwright', 'browser'].filter((p) => wrong(p));
const skip = missing.length ? `needs orc doctor --install (${missing.join(', ')})` : false;
const at = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-flat-'));
after(() => throwAway(at));
/** The kit's example with the flat test game in place of its own. */
function flatGame(where, name = 'flat') {
  return kitGame(where, name, (engine, own) => fs.cpSync(FLAT, own, { recursive: true }));
}
const orc = (cwd, ...args) => new Promise((done) => {
  const c = spawn(process.execPath, [ORC, ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'] }), out = [], err = [];
  c.stdout.on('data', (d) => out.push(d));
  c.stderr.on('data', (d) => err.push(d));
  c.on('close', (code) => { const text = Buffer.concat(out).toString(); let json = null; try { json = JSON.parse(text); } catch { /* not json */ } done({ code, text: text + Buffer.concat(err).toString(), json }); });
});

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (kind, data) => { const b = Buffer.alloc(data.length + 12); b.writeUInt32BE(data.length, 0); b.write(kind, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, data.length + 8)), data.length + 8); return b; };
/** A PNG with red, green, blue and how solid: `point(x, y)` gives the four. */
function rgbaPng(wide, high, point) {
  const head = Buffer.alloc(13), raw = Buffer.alloc((wide * 4 + 1) * high);
  head.writeUInt32BE(wide, 0); head.writeUInt32BE(high, 4); head[8] = 8; head[9] = 6;
  for (let y = 0; y < high; y++) for (let x = 0; x < wide; x++) raw.set(point(x, y), y * (wide * 4 + 1) + 1 + x * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
/** Cell 1 of hero.png: points of many colours, and every seventh one clear, with a colour in it that must never be seen. */
const hero = (u, y) => (u + y) % 7 === 0 ? [255, 0, 255, 0] : [10 + (u * 13) % 240, 20 + y * 9, (u * y * 5) % 256, 255];
const BALL = [200, 40, 40];
/** A round thing with soft edges, on clear points that hide green. */
function ball(x, y) {
  let inside = 0;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if ((x + (i + 0.5) / 4 - 16) ** 2 + (y + (j + 0.5) / 4 - 16) ** 2 < 144) inside++;
  const a = Math.round((inside / 16) * 255);
  return a ? [...BALL, a] : [0, 255, 0, 0];
}
const SKY = [135, 181, 224];
/** dots.png, a sheet of pixels: two cells of 8 by 8, each point of its own colour. */
const dot = (x, y) => [(x % 8) * 30 + 10, y * 30 + 10, x < 8 ? 200 : 100, 255];
/** ground.png: a metre of ground with a dark line at its left. */
const LINE = [20, 60, 20], GRASS = [90, 160, 60];

let game;
before(() => {
  if (skip) return;
  game = flatGame(at);
  fs.mkdirSync(path.join(game, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(game, 'assets/hero.png'), rgbaPng(32, 24, (x, y) => (x < 16 ? [50, 50, 50, 255] : hero(x - 16, y))));
  fs.writeFileSync(path.join(game, 'assets/ball.png'), rgbaPng(32, 32, ball));
  fs.writeFileSync(path.join(game, 'assets/dots.png'), rgbaPng(16, 8, dot));
  fs.writeFileSync(path.join(game, 'assets/ground.png'), rgbaPng(20, 20, (x) => [...(x === 0 ? LINE : GRASS), 255]));
});
const see = async (...args) => {
  const { json, text } = await orc(game, 'see', ...args, '--json');
  assert.ok(json, text);
  assert.deepEqual(json.problems, [], text);
  return { json, ...dotsOf(fs.readFileSync(path.join(game, json.file))) };
};

test('a cell at its own size shows the points of its file, and the sky round it', { skip }, async () => {
  const { json, wide, high, dots } = await see('plays/walk.play', '--at', '1s', '--size', '320x180', '--out', '.orc/see/own.png');
  assert.deepEqual(json.camera.ahead, [0, 0, -1]);
  assert.equal(`${wide}x${high}`, '320x180');
  // 16 by 24 points with its feet in the middle: from 152 to 168 across, from 66 to 90 down
  const wrongs = [];
  for (let y = 0; y < high; y++) for (let x = 0; x < wide; x++) {
    const inside = x >= 152 && x < 168 && y >= 66 && y < 90, own = inside && hero(x - 152, y - 66);
    const want = own && own[3] ? own.slice(0, 3) : SKY, got = [...dots.subarray((y * wide + x) * 3, (y * wide + x) * 3 + 3)];
    if (got.join() !== want.join()) wrongs.push(`${x},${y}: ${got} for ${want}`);
  }
  assert.deepEqual(wrongs.slice(0, 8), []);
});
test('the same game on a narrow phone draws without a problem', { skip }, async () => {
  const { wide, high } = await see('plays/walk.play', '--at', '1s', '--size', '180x390', '--out', '.orc/see/phone.png');
  assert.equal(`${wide}x${high}`, '180x390');
});
test('a clear edge has no rim of another colour, larger, smaller and turned, on a white and on a black ground', { skip }, async () => {
  for (const [scene, back] of [['white', [255, 255, 255]], ['black', [0, 0, 0]]]) {
    const { wide, high, dots } = await see('--scene', scene, '--at', '0.5s', '--size', '320x180', '--out', `.orc/see/${scene}.png`);
    let edge = 0, solid = 0;
    const wrongs = [];
    for (let i = 0; i < wide * high; i++) {
      const got = [...dots.subarray(i * 3, i * 3 + 3)];
      // how much of the ball is in this point, by the channel that tells it best
      const a = back[0] ? (255 - got[1]) / 215 : got[0] / 200, want = BALL.map((c, k) => c * a + back[k] * (1 - a));
      if (a < -0.02 || a > 1.02 || want.some((w, k) => Math.abs(w - got[k]) > 3)) wrongs.push(`${i % wide},${Math.floor(i / wide)}: ${got}`);
      if (a > 0.1 && a < 0.9) edge++;
      if (a > 0.99) solid++;
    }
    assert.deepEqual(wrongs.slice(0, 8), [], scene);
    assert.ok(edge > 40 && solid > 400, `${scene}: ${edge} points of edge, ${solid} solid`);
  }
});
/** A colour as one number, quicker to hold and compare than three. */
const key = ([r, g, b]) => (r << 16) | (g << 8) | b;
const colourAt = (dots, wide, x, y) => { const i = (y * wide + x) * 3; return (dots[i] << 16) | (dots[i + 1] << 8) | dots[i + 2]; };
test('at 180 rows each drawn point is a square of 4 by 4, also in windows that do not divide evenly and on a narrow phone', { skip }, async () => {
  for (const size of ['1280x720', '1366x768', '390x844']) {
    const { json, wide, high, dots } = await see('--scene', 'rows', '--at', '0.5s', '--size', size, '--out', `.orc/see/rows-${size}.png`);
    // the camera's middle lies on a corner of the drawn points, at the window's middle point
    const [ox, oy] = [Math.floor(wide / 2) % 4, Math.floor(high / 2) % 4], wrongs = [];
    let blocks = 0, seen = 0;
    for (let y = oy; y + 4 <= high; y += 4) for (let x = ox; x + 4 <= wide; x += 4) {
      const first = colourAt(dots, wide, x, y);
      for (let j = 0; j < 16; j++) if (colourAt(dots, wide, x + (j % 4), y + (j >> 2)) !== first) { wrongs.push(`${x},${y}`); break; }
      blocks++;
      if (first !== key(SKY)) seen++;
    }
    assert.deepEqual(wrongs.slice(0, 8), [], size);
    assert.ok(blocks > 10000 && seen > 300, `${size}: ${seen} of ${blocks} drawn points show a sprite`);
    // what is left over shows a little more of the world: 768 points are 192 rows of 4, 9.6 metres
    const shown = 2 * json.camera.eye[2] * Math.tan((25 * Math.PI) / 180);
    assert.ok(Math.abs(shown - (high / 4) * 0.05) < 0.001, `${size}: shows ${shown} metres`);
  }
});
test('a cell of a sheet of pixels three times its size shows each of its points as 3 by 3 drawn points', { skip }, async () => {
  const { wide, high, dots } = await see('--scene', 'rows', '--at', '0.5s', '--size', '1280x720', '--out', '.orc/see/rows-3.png');
  // the second cell of dots.png: each of its points is 12 by 12 points of the window
  const found = new Map();
  for (let i = 0; i < wide * high; i++) {
    const key = colourAt(dots, wide, i % wide, Math.floor(i / wide)), box = found.get(key) ?? { n: 0, x0: wide, x1: 0, y0: high, y1: 0 };
    const [x, y] = [i % wide, Math.floor(i / wide)];
    found.set(key, { n: box.n + 1, x0: Math.min(box.x0, x), x1: Math.max(box.x1, x), y0: Math.min(box.y0, y), y1: Math.max(box.y1, y) });
  }
  const wrongs = [];
  for (let v = 0; v < 8; v++) for (let u = 0; u < 8; u++) {
    const box = found.get(key(dot(8 + u, v)));
    if (!box || box.n !== 144 || box.x1 - box.x0 !== 11 || box.y1 - box.y0 !== 11) wrongs.push(`${u},${v}: ${JSON.stringify(box)}`);
  }
  assert.deepEqual(wrongs.slice(0, 8), []);
});
test('in a slow walk the figure moves against the ground by whole drawn points, never back, and keeps the points of its file', { skip }, async () => {
  const moments = Array.from({ length: 24 }, (_, k) => ['--at', `${(0.5 + k / 30).toFixed(4)}s`]).flat();
  const { json, text } = await orc(game, 'see', '--scene', 'walk', ...moments, '--size', '640x360', '--json');
  assert.ok(json && json.looks?.length === 24, text);
  assert.deepEqual(json.problems, [], text);
  const ahead = [], ground = [key(LINE), key(GRASS)];
  for (const look of json.looks) {
    const { wide, high, dots } = dotsOf(fs.readFileSync(path.join(game, look.file)));
    // the figure is what is neither sky nor ground; its feet stand on the ground's upper edge
    let top = -1;
    for (let y = 0; y < high && top < 0; y++) if (ground.includes(colourAt(dots, wide, 0, y))) top = y;
    let left = wide;
    for (let y = 0; y < top; y++) for (let x = 0; x < wide; x++) if (colourAt(dots, wide, x, y) !== key(SKY)) left = Math.min(left, x);
    assert.ok(top > 0 && left < wide, `${look.file}: no figure or no ground`);
    // 2 by 2 window points a drawn point, one drawn point a point of the sheet: each is the file's, or the sky where it is clear
    assert.equal(left % 2, 0, look.file);
    const wrongs = [];
    for (let y = top - 48; y < top; y++) for (let x = left; x < left + 32; x++) {
      const own = hero((x - left) >> 1, (y - top + 48) >> 1), want = own[3] ? key(own) : key(SKY);
      if (colourAt(dots, wide, x, y) !== want) wrongs.push(`${x},${y}`);
    }
    assert.deepEqual(wrongs.slice(0, 4), [], look.file);
    // the tiles lie side by side across the window, with no seam of sky between them
    const seams = [];
    for (let x = 0; x < wide; x++) if (!ground.includes(colourAt(dots, wide, x, top + 2))) seams.push(x);
    assert.deepEqual(seams.slice(0, 4), [], look.file);
    let line = -1;
    for (let x = 1; x <= left; x++) if (colourAt(dots, wide, x, top + 2) === key(LINE) && colourAt(dots, wide, x - 1, top + 2) !== key(LINE)) line = x;
    assert.ok(line >= 0, look.file);
    ahead.push((left - line) / 2);
  }
  const steps = ahead.slice(1).map((a, k) => (((a - ahead[k]) % 20) + 20) % 20);
  assert.deepEqual(steps.filter((d) => d !== 0 && d !== 1), [], `drawn points from a line of the ground: ${ahead}`);
  // 0.37 metres a second for 23 thirtieths: 5.7 drawn points
  const gone = steps.reduce((a, b) => a + b, 0);
  assert.ok(gone >= 5 && gone <= 6, `${ahead}`);
});
test('a sheet that is not there stops the game with its file', { skip }, async () => {
  const file = path.join(game, 'assets/ball.png'), kept = path.join(at, 'ball.png');
  fs.renameSync(file, kept);
  try {
    const { code, text } = await orc(game, 'see', '--scene', 'white', '--at', '0.5s', '--size', '320x180', '--out', '.orc/see/gone.png', '--json');
    assert.notEqual(code, 0, text);
    assert.match(text, /The sheet assets\/ball\.png, named in `fn sheets\(\)`, didn't come/);
  } finally { fs.renameSync(kept, file); }
});
