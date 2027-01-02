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

let game;
before(() => {
  if (skip) return;
  game = flatGame(at);
  fs.mkdirSync(path.join(game, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(game, 'assets/hero.png'), rgbaPng(32, 24, (x, y) => (x < 16 ? [50, 50, 50, 255] : hero(x - 16, y))));
  fs.writeFileSync(path.join(game, 'assets/ball.png'), rgbaPng(32, 32, ball));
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
test('a sheet that is not there stops the game with its file', { skip }, async () => {
  const file = path.join(game, 'assets/ball.png'), kept = path.join(at, 'ball.png');
  fs.renameSync(file, kept);
  try {
    const { code, text } = await orc(game, 'see', '--scene', 'white', '--at', '0.5s', '--size', '320x180', '--out', '.orc/see/gone.png', '--json');
    assert.notEqual(code, 0, text);
    assert.match(text, /The sheet assets\/ball\.png, named in `fn sheets\(\)`, didn't come/);
  } finally { fs.renameSync(kept, file); }
});
