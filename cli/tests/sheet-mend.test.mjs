// orc sheet --mend: a first sheet that the test draws itself, and paintings over it that grew, moved, lie on a ground that isn't clear, and
// have single cells moved, painted otherwise, or in other colours. Needs no tools.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { colourPng } from '../lib/png.mjs';
import { cellLook } from '../lib/sheet.mjs';
import { mend } from '../lib/sheet_mend.mjs';

const ORC = path.join(import.meta.dirname, '../orc.mjs'), CELLS = { wide: 32, high: 40 }, FEET = 37, COUNT = 8;
const SHIRT = [192, 48, 32], SKIN = [230, 190, 150], NEAR = [40, 60, 200], FAR = [20, 30, 110];

/** The first sheet, as orc sheet would draw it: a box with a head and two legs that swap from cell to cell, on clear ground. */
function first() {
  const wide = COUNT * CELLS.wide, dots = Buffer.alloc(wide * CELLS.high * 4);
  for (let n = 0; n < COUNT; n++) {
    const front = n % 2 ? 17 : 12, back = n % 2 ? 12 : 17;
    for (const [l, t, r, b, c] of [[13, 2, 18, 7, SKIN], [10, 8, 21, 27, SHIRT], [back, 28, back + 2, FEET, FAR], [front, 28, front + 2, FEET, NEAR]]) {
      for (let y = t; y <= b; y++) for (let x = l; x <= r; x++) dots.set([...c, 255], (y * wide + n * CELLS.wide + x) * 4);
    }
  }
  return { wide, high: CELLS.high, dots, clear: true };
}
/** Paints over it: `scale` times as large, moved by `x`, `y`, on an even ground of its own, in slightly other colours. `cell(n, u, v)` may
 *  move a cell's points or paint something else: it gives the point of the first sheet to take, or a colour. */
function painted(s, { scale = 1.03, x = 5, y = 4, ground = [236, 230, 218], clear = false, cell = null, tint = [12, -6, 4] } = {}) {
  const wide = Math.round(s.wide * scale + 12), high = Math.round(s.high * scale + 10), dots = Buffer.alloc(wide * high * 4);
  for (let py = 0; py < high; py++) for (let px = 0; px < wide; px++) {
    let u = Math.floor((px - x) / scale), v = Math.floor((py - y) / scale), colour = null;
    // a point from outside the cell is nothing: a painter who moves a figure doesn't bring in a piece of the next one
    if (cell && u >= 0 && u < s.wide) { const got = cell(Math.floor(u / CELLS.wide), u % CELLS.wide, v); if (got?.colour) colour = got.colour; else if (got) [u, v] = got[0] >= 0 && got[0] < CELLS.wide && got[1] >= 0 && got[1] < CELLS.high ? [Math.floor(u / CELLS.wide) * CELLS.wide + got[0], got[1]] : [-1, -1]; }
    const inside = u >= 0 && v >= 0 && u < s.wide && v < s.high, i = (v * s.wide + u) * 4, o = (py * wide + px) * 4;
    if (!colour && inside && s.dots[i + 3]) colour = [0, 1, 2].map((c) => Math.min(255, Math.max(0, s.dots[i + c] + tint[c] + ((px * 7 + py * 13) % 5) - 2)));
    if (colour) dots.set([...colour, 255], o); else if (!clear) dots.set([...ground, 255], o);
  }
  return { wide, high, dots, clear: true };
}
const solid = (s, n) => { const l = cellLook(s, CELLS, n), m = []; for (let y = 0; y < CELLS.high; y++) for (let x = 0; x < CELLS.wide; x++) m.push(s.dots[(y * s.wide + n * CELLS.wide + x) * 4 + 3] >= 128 ? 1 : 0); return { l, m }; };
const alike = (a, b, n) => { const p = solid(a, n).m, q = solid(b, n).m; let both = 0, either = 0; for (let i = 0; i < p.length; i++) { both += p[i] & q[i]; either += p[i] | q[i]; } return both / either; };

test('a painting that grew by 3 hundredths and moved by some points comes back in its place, on clear ground', () => {
  const one = first();
  for (const options of [{}, { clear: true }, { scale: 0.98, x: 2, y: 1 }]) {
    const { sheet, refused, found } = mend(one, painted(one, options), CELLS);
    assert.deepEqual(refused, []);
    assert.ok(Math.abs(found.scale - (options.scale ?? 1.03)) < 0.006, JSON.stringify(found));
    for (let n = 0; n < COUNT; n++) {
      assert.ok(alike(sheet, one, n) > 0.9, `cell ${n}: ${alike(sheet, one, n)}`);
      assert.equal(cellLook(sheet, CELLS, n).feet, FEET, `cell ${n}`);
      // the ground of the painting is gone
      assert.equal(sheet.dots[(n * CELLS.wide + 2) * 4 + 3], 0);
    }
    // the colours are those painted, not those of the first sheet
    const at = (20 * sheet.wide + 15) * 4;
    assert.ok(Math.abs(sheet.dots[at] - (SHIRT[0] + 12)) <= 4, `${sheet.dots[at]}`);
  }
});

test('a single cell that the painter moved goes back, with its feet on their row', () => {
  const one = first(), { sheet, refused } = mend(one, painted(one, { cell: (n, u, v) => (n === 3 ? [u + 3, v - 2] : null) }), CELLS);
  assert.deepEqual(refused, []);
  assert.equal(cellLook(sheet, CELLS, 3).feet, FEET);
  assert.ok(alike(sheet, one, 3) > 0.9, `${alike(sheet, one, 3)}`);
});

test('what cannot be put right is refused with the number of its cell', () => {
  const one = first();
  // cell 5 painted as something else: a bar across the cell's middle
  const other = mend(one, painted(one, { cell: (n, u, v) => (n === 5 ? (v >= 14 && v <= 18 && u >= 2 && u <= 29 ? { colour: [30, 160, 60] } : [-1, -1]) : null) }), CELLS);
  assert.deepEqual(other.refused.map((r) => r.cell), [5]);
  assert.match(other.refused[0].what, /covers only \d+% of what the first sheet has there/);
  assert.match(other.refused[0].fix, /^Paint cell 5 again/);
  // moved further than a painting can be trusted to have moved
  assert.deepEqual(mend(one, painted(one, { cell: (n, u, v) => (n === 2 ? [u - 12, v] : null) }), CELLS).refused.map((r) => r.cell), [2]);
});

test('the command: writes PAINTED-mended.png, refuses cells and colours with their numbers, and writes over nothing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-mend-'));
  try {
    const one = first(), write = (name, s) => fs.writeFileSync(path.join(dir, name), colourPng(s.wide, s.high, s.dots));
    const orc = (...args) => { const r = spawnSync(process.execPath, [ORC, 'sheet', ...args, '--json'], { cwd: dir, encoding: 'utf8' }); return { status: r.status, json: JSON.parse(r.stdout) }; };
    write('walk.png', one);
    write('painted.png', painted(one));
    // cell 4 in other colours than cell 3 and cell 5
    write('green.png', painted(one, { cell: (n, u, v) => (n === 4 && u >= 10 && u <= 21 && v >= 8 && v <= 27 ? { colour: [40, 180, 60] } : null) }));
    const good = orc('--mend', 'painted.png', '--like', 'walk.png', '--cells', '32x40');
    assert.deepEqual([good.status, good.json.verdict, good.json.written, good.json.feet], [0, 'pass', 'painted-mended.png', FEET]);
    assert.ok(fs.existsSync(path.join(dir, 'painted-mended.png')));
    const checked = orc('--check', 'painted-mended.png', '--cells', '32x40');
    assert.deepEqual([checked.status, checked.json.problems, checked.json.hints ?? []], [0, [], []]);
    assert.equal(orc('--mend', 'painted.png', '--like', 'walk.png', '--cells', '32x40').status, 2, 'it writes over nothing');
    const green = orc('--mend', 'green.png', '--like', 'walk.png', '--cells', '32x40', '--out', 'green-out.png');
    assert.deepEqual([green.status, green.json.problems.map((p) => [p.kind, p.cell])], [1, [['refused', 4], ['refused', 5]]]);
    assert.match(green.json.problems[0].fix, /^Paint it in the colours of the cell before it, and mend it again/);
    assert.ok(!fs.existsSync(path.join(dir, 'green-out.png')), 'nothing is written then');
    for (const args of [['--mend', 'painted.png', '--cells', '32x40'], ['--mend', 'painted.png', '--like', 'walk.png'], ['--like', 'walk.png', '--check', 'walk.png', '--cells', '32x40'], ['--mend', 'none.png', '--like', 'walk.png', '--cells', '32x40', '--out', 'x.png']]) assert.equal(orc(...args).status, 2, args.join(' '));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
