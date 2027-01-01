// What a picture leaves out, and what goes to the card for nothing: `orc see --left-out`, `--whole` and `--unseen`.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { byKind, unseenLines } from '../lib/unseen.mjs';
import { drawsOf, kindsOf } from '../web/unseen.js';
import { game } from './kit.mjs';

const ORC = path.join(import.meta.dirname, '../orc.mjs');
const orc = (cwd, ...args) => new Promise((done) => {
  execFile(process.execPath, [ORC, ...args, '--json'], { cwd, maxBuffer: 1 << 26 }, (_, out) => { let json = null; try { json = JSON.parse(out); } catch { /* then the test says what came */ } done({ json, out }); });
});

/** Commands as a game writes them: code, how many words, the words. */
const stream = (...all) => { const w = all.flatMap(([op, ...words]) => [op, words.length, ...words]); return new Uint8Array(new Uint32Array(w).buffer); };

test('each draw is kept with all that was set for it, and each pass has its name', () => {
  // a pass says first how many colours it has, then which timer; the three are a map of the sun, the depth before the light, and the light
  const s = stream(
    [12, 0, 1, 1, 901, 2, 1, 0], [13, 37], [14, 0, 3], [15, 0, 1000, 0], [16, 1001, 0], [18, 36, 5, 0, 0, 2], [19],
    [12, 1, 1, 58, 0, 0, 1, 0, 0, 0, 0, 1, 50, 0, 1, 0], [13, 40], [15, 0, 1000, 0], [16, 1001, 0], [18, 36, 1, 0, 0, 7], [19],
    [12, 1, 1, 51, 0, 0, 1, 0, 0, 0, 0, 1, 50, 0, 0, 0], [13, 30], [17, 3, 1, 0, 0], [19],
  );
  const [sun, depth] = drawsOf(s);
  assert.deepEqual([sun.depth, sun.layer, sun.colors], [901, 2, 0]);
  assert.deepEqual(sun.draws, [{ pipeline: 37, groups: [3], buffers: [[1000, 0]], index: [1001, 0], indexed: true, count: 36, instances: 5, first: 0, base: 0, from: 2 }]);
  assert.equal(depth.draws[0].from, 7);
  assert.deepEqual(kindsOf(s), ['sun', 'depth', 'light']);
  // on low the depth before the light has no picture beside it
  assert.deepEqual(kindsOf(stream([12, 0, 1, 1, 50, 0, 1, 0], [19], [12, 1, 1, 51, 0, 0, 1, 0, 0, 0, 0, 1, 50, 0, 0, 0], [19])), ['depth', 'light']);
});

test('the count is told in words, for each kind of pass', () => {
  const look = { things: 10, triangles: 1000, wholeThings: { outside: 100, hidden: 200, unread: 0 } };
  const kinds = byKind([
    { kind: 'sun', ...look, shown: 8, read: 2, byTriangle: { useful: 50, outside: 100, small: 150, back: 0, hidden: 400, unread: 200 } },
    { kind: 'sun', ...look, shown: 8, read: 1, byTriangle: { useful: 50, outside: 100, small: 150, back: 0, hidden: 400, unread: 200 } },
    { kind: 'picture', ...look, shown: 7, byTriangle: { useful: 300, outside: 0, small: 100, back: 200, hidden: 300, unread: 0 } },
    { kind: 'picture', again: true, things: 10, triangles: 1000 }, { kind: 'other', things: 1, triangles: 1 },
  ]);
  assert.deepEqual(kinds.map((k) => [k.kind, k.passes, k.things, k.thingsSeen, k.triangles, k.trianglesSeen, k.outside]), [['sun', 2, 20, 3, 2000, 100, 400], ['picture', 1, 10, 7, 1000, 300, 100]]);
  const [sun, picture] = unseenLines(kinds);
  assert.match(sun, /^the sun's shadows: 3\/20 things and 100\/2000 triangles \(5%\) are seen; the rest is outside 20%, smaller than a point 15%, where nobody looks 60%$/);
  assert.match(picture, /^the picture: 7\/10 things and 300\/1000 triangles \(30%\) are seen; .*turned away 20%, behind others 30%$/);
});

test('what doesn\'t go together is said, and a game that can\'t be asked says so', async () => {
  const g = game();
  try {
    for (const [args, why] of [[['--left-out', '--whole', '--from', '0,9,1', '--to', '0,0,0'], /don't go together/], [['--left-out'], /a camera beside the player's own/], [['--unseen', '--at', '1s', '--at', '2s'], /one picture at a time/], [['--unseen', '--film'], /one picture at a time/]]) {
      const { json } = await g.orc('see', ...args, '--json');
      assert.match(JSON.stringify(json), why);
    }
    const { json, code } = await g.orc('see', '--whole', '--size', '160x90', '--json');
    assert.equal(code, 1);
    assert.match(JSON.stringify(json.problems), /can't be asked to leave out nothing/);
  } finally { g.end(); }
});

// A wall with a box behind it, two pillars whose shadows fall into the picture and away from it, and a ground.
const ROOM = `
namespace game
pub struct Play { t: f32 }
impl kit.Game for Play {
    fn about() -> kit.About { kit.about("Left out") }
    fn meshes(_level: u32) -> Vec<kit.Mesh> { [] }
    fn start(_seed: u64, _level: u32) -> Self { Play { t: 0.0 } }
    fn step(mut g: Self, _i: kit.Input, mut _s: kit.Sound) { g.t += 1.0 / 60.0 }
    fn draw(g: Self, mut p: kit.Picture) {
        p.camera = kit.camera(kit.vec3(0.0, 2.0, 10.0), kit.vec3(0.0, 1.0, 0.0), 50.0)
        p.sun = kit.vec3(0.4, 0.5, 1.0)
        p.box(kit.vec3(0.0, -0.5, 0.0), kit.vec3(60.0, 1.0, 60.0), kit.rgb(0x808080))
        p.box(kit.vec3(0.0, 1.5, 0.0), kit.vec3(5.0, 3.0, 0.4), kit.rgb(0xC08040))
        p.box(kit.vec3(0.0, 0.5, -3.0), kit.vec3(1.0, 1.0, 1.0), kit.rgb(0x4080C0))
        // behind the eye: its shadow falls into the picture
        p.box(kit.vec3(3.5, 3.0, 14.0), kit.vec3(1.0, 6.0, 1.0), kit.rgb(0xFFFFFF))
        // far to the left: its shadow falls further to the left
        p.box(kit.vec3(-16.0, 3.0, 4.0), kit.vec3(1.0, 6.0, 1.0), kit.rgb(0xFFFFFF))
    }
    fn state(_g: Self) -> kit.State { .Playing }
    fn numbers(g: Self, mut n: kit.Numbers) { n.number("t", g.t) }
    fn auto(_g: Self) -> Option<kit.Moves> { .None }
}
`;
test('a game made with the kit: the same picture with nothing left out, the count, and a look from above', async () => {
  const at = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-unseen-')), dir = path.join(at, 'left-out');
  try {
    const made = await orc(at, 'new', dir, '--from', 'space');
    assert.equal(made.json?.verdict, 'pass', made.out);
    for (const f of fs.readdirSync(path.join(dir, 'game'))) if (f.endsWith('.blood') && f !== 'web.blood' && f !== 'package.blood') fs.rmSync(path.join(dir, 'game', f));
    fs.writeFileSync(path.join(dir, 'game/game.blood'), ROOM);
    const size = ['--size', '480x270'], usual = await orc(dir, 'see', ...size, '--unseen', '--out', 'usual.png');
    assert.equal(usual.json?.verdict, 'pass', usual.out);
    assert.deepEqual(usual.json.drawn.things, { total: 5, seen: 3 });
    const [sun, picture] = ['sun', 'picture'].map((k) => usual.json.unseen.find((o) => o.kind === k));
    // the box behind the wall is in the picture's list, and no point of it is there
    assert.deepEqual([picture.things, picture.thingsSeen], [3, 2]);
    assert.ok(picture.trianglesSeen > 0 && picture.back > 0 && picture.trianglesSeen < picture.triangles, JSON.stringify(picture));
    const whole = await orc(dir, 'see', ...size, '--unseen', '--whole', '--compare', 'usual.png', '--out', 'whole.png');
    assert.equal(whole.json?.compare?.changedPixels, 0, whole.out);
    const all = whole.json.unseen.find((o) => o.kind === 'sun');
    // two maps with nearly all five in each; what is seen of them is the same as in the usual picture, and that sent less
    assert.ok(all.things >= 8, JSON.stringify(all));
    assert.ok(sun.things < all.things && sun.thingsSeen === all.thingsSeen, JSON.stringify({ sun, all }));
    const above = ['--from', '0,60,0.1', '--to', '0,0,0', ...size];
    const [left, free] = [await orc(dir, 'see', ...above, '--left-out', '--out', 'left.png'), await orc(dir, 'see', ...above, '--out', 'free.png')];
    assert.deepEqual([left.json?.drawn.things.seen, free.json?.drawn.things.seen], [3, 5], left.out + free.out);
  } finally { fs.rmSync(at, { recursive: true, force: true }); }
});
