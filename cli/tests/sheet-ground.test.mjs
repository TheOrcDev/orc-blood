// orc sheet --ground: the guide to the 16 squares of kit.flat_ground, and a check of a drawn one. Sheets are the guide itself,
// and the guide with an edge spoiled on purpose. Needs no tools.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { colourPng } from '../lib/png.mjs';
import { ABOVE, BELOW, LEFT, RIGHT, checkGround, guide, neighbours } from '../lib/sheet_ground.mjs';
import { readSheet } from '../lib/sheet.mjs';

const ORC = path.join(import.meta.dirname, '../orc.mjs'), CELLS = { wide: 64, high: 64 };
const GRASS = '88,168,60', RIM = '74,46,26', EARTH = '138,90,52', NUMBER = '240,224,192';
const at = (s, n, x, y, cells = CELLS, columns = s.wide / cells.wide) => {
  const i = ((Math.floor(n / columns) * cells.high + y) * s.wide + (n % columns) * cells.wide + x) * 4;
  return [...s.dots.subarray(i, i + 3)].join();
};
const paint = (s, n, xs, ys, rgba, cells = CELLS) => {
  const columns = s.wide / cells.wide;
  for (const y of ys) for (const x of xs) s.dots.set(rgba, ((Math.floor(n / columns) * cells.high + y) * s.wide + (n % columns) * cells.wide + x) * 4);
};
const all = (n) => Array.from({ length: n }, (_, i) => i);
const inFolder = (run) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-ground-')); try { return run(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); } };
const orc = (args, cwd) => { const r = spawnSync(process.execPath, [ORC, 'sheet', ...args, '--json'], { cwd, encoding: 'utf8' }); return { status: r.status, json: JSON.parse(r.stdout) }; };

test('the 16 squares of the guide are numbered as kit.flat_ground counts: 1 above, 2 right, 4 below, 8 left', () => {
  const s = guide(CELLS);
  assert.deepEqual([s.wide, s.high], [256, 256]);
  for (let k = 0; k < 16; k++) {
    // grass only where the sky is above, a rim at the other open sides, earth where ground goes on
    assert.equal(at(s, k, 32, 0), k & ABOVE ? EARTH : GRASS, `case ${k} above`);
    assert.equal(at(s, k, 63, 20), k & RIGHT ? EARTH : RIM, `case ${k} right`);
    assert.equal(at(s, k, 32, 63), k & BELOW ? EARTH : RIM, `case ${k} below`);
    assert.equal(at(s, k, 0, 20), k & LEFT ? EARTH : RIM, `case ${k} left`);
    // each bears its own number, in a figure 3 by 5 of squares of 4 by 4 points
    const lit = all(64).flatMap((y) => all(64).filter((x) => at(s, k, x, y) === NUMBER)).length, ones = { 0: 12, 1: 8, 2: 11, 3: 11, 4: 9, 5: 11, 6: 12, 7: 7, 8: 13, 9: 12 };
    assert.equal(lit, [...String(k)].reduce((n, d) => n + ones[d], 0) * 16, `case ${k} has its number`);
  }
  assert.deepEqual([neighbours(0), neighbours(6), neighbours(15)], ['none', 'on the right, below', 'above, on the right, below, on the left']);
  // from another cell on: the cells before it stay clear
  const later = guide(CELLS, 4);
  assert.deepEqual([later.wide, later.high, later.dots[3], at(later, 4, 32, 0)], [256, 320, 0, GRASS]);
});

test('the guide fits itself at all 128 shared edges', () => {
  assert.deepEqual(checkGround(guide(CELLS), CELLS, 0, 'guide.png'), { problems: [], pairs: 128 });
  assert.deepEqual(checkGround(guide({ wide: 8, high: 12 }), { wide: 8, high: 12 }, 0, 'small.png').problems, []);
});

test('one edge spoiled on purpose is found, and named with its cell and every cell it does not fit', () => {
  const s = guide(CELLS);
  // case 6 has ground on its right: its right edge goes red
  paint(s, 6, [63], all(64), [220, 30, 30, 255]);
  const { problems } = checkGround(s, CELLS, 0, 'tiles.png');
  assert.deepEqual(problems.map((p) => [p.kind, p.cell, p.with]), [['edge', 6, [8, 9, 10, 11, 12, 13, 14, 15]]]);
  assert.match(problems[0].what, /^its right edge doesn't go on into the left edge of cells 8, 9, 10, 11, 12, 13, 14, 15, which can lie on the right of it/);
  assert.match(problems[0].fix, /right edge of cell 6 so that it goes on into the left edge of those cells/);
  // below: case 5 has ground above and below, so it is also its own neighbour
  const t = guide(CELLS);
  paint(t, 5, all(64), [63], [30, 30, 220, 255]);
  assert.deepEqual(checkGround(t, CELLS, 0, 'tiles.png').problems.map((p) => [p.cell, p.with]), [[5, [1, 3, 5, 7, 9, 11, 13, 15]]]);
  // near its corners an edge may differ: there the square across the corner has its say
  const u = guide(CELLS);
  paint(u, 6, [63], all(14), [220, 30, 30, 255]);
  assert.deepEqual(checkGround(u, CELLS, 0, 'tiles.png').problems, []);
});

test('a square that is clear along an edge where ground lies beside it leaves a gap', () => {
  const s = guide(CELLS);
  paint(s, 8, [0], [30, 31, 32], [0, 0, 0, 0]);
  const gaps = checkGround(s, CELLS, 0, 'tiles.png').problems.filter((p) => p.kind === 'gap');
  assert.deepEqual(gaps.map((p) => [p.cell, p.where]), [[8, 'tiles.png, cell 8']]);
  assert.match(gaps[0].what, /^3 points along its edge on the left are not solid, and there lies ground too \(case 8: ground on the left\)/);
});

test('the command writes a guide where there is none, checks it when it is there, and never writes over it', () => inFolder((dir) => {
  const args = ['--ground', 'art/tiles.png', '--cells', '32x32'];
  const made = orc(args, dir), file = path.join(dir, 'art/tiles.png');
  assert.deepEqual([made.status, made.json.verdict, made.json.written], [0, 'pass', 'art/tiles.png']);
  const told = spawnSync(process.execPath, [ORC, 'sheet', '--ground', 'told.png', '--cells', '32x32'], { cwd: dir, encoding: 'utf8' }).stdout;
  assert.match(told, /^told.png wasn't there, so it is a guide now: the 16 squares of kit.flat_ground, cells 0 to 15, 128 x 128 points\..*run the same command again.*\nPASS\n$/s);
  const before = fs.readFileSync(file), checked = orc(args, dir);
  assert.deepEqual([checked.status, checked.json.verdict, checked.json.pairs], [0, 'pass', 128]);
  assert.ok(checked.json.unchecked.some((u) => /corners/.test(u)));
  assert.deepEqual(fs.readFileSync(file), before);
  const s = readSheet(file);
  paint(s, 3, [31], all(32), [255, 255, 255, 255], { wide: 32, high: 32 });
  fs.writeFileSync(file, colourPng(s.wide, s.high, s.dots));
  const spoiled = orc(args, dir);
  assert.deepEqual([spoiled.status, spoiled.json.problems.map((p) => p.cell)], [1, [3]]);
  // the 16 from cell 4 on
  assert.equal(orc(['--ground', 'later.png', '--cells', '32x32', '--from', '4'], dir).status, 0);
  assert.equal(orc(['--ground', 'later.png', '--cells', '32x32', '--from', '4'], dir).json.verdict, 'pass');
  assert.equal(orc(['--ground', 'later.png', '--cells', '32x32'], dir).status, 1);
  assert.match(orc(['--ground', 'art/tiles.png', '--cells', '32x32', '--from', '1'], dir).json.problems[0].what, /16 squares from cell 1 on need 17/);
  for (const bad of [['--ground', 'x.png'], ['--ground', 'x.png', '--cells', '32x32', '--from', 'two'], ['--check', 'x.png', '--from', '2', '--cells', '32x32'], ['--check', 'x.png', '--ground', 'y.png', '--cells', '32x32']]) assert.equal(orc(bad, dir).status, 2, bad.join(' '));
}));
