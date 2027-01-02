// orc sheet: sheets that the test draws itself, one finding each. A figure is an upright box with a head and two legs in
// two colours, which swap from cell to cell. Needs no tools.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { colourPng, png } from '../lib/png.mjs';
import { checkSheet, readSheet } from '../lib/sheet.mjs';

const ORC = path.join(import.meta.dirname, '../orc.mjs'), CELLS = { wide: 32, high: 40 }, FEET = 37;
const SHIRT = [192, 48, 32], SKIN = [230, 190, 150], NEAR = [40, 60, 200], FAR = [20, 30, 110];

/** A sheet of `columns` x `rows` cells. `draw(n)` gives the boxes of cell n: [left, top, right, bottom, colour], in the cell's own points. */
function sheetOf(columns, rows, draw, cells = CELLS) {
  const wide = columns * cells.wide, high = rows * cells.high, dots = Buffer.alloc(wide * high * 4);
  for (let n = 0; n < columns * rows; n++) for (const [l, t, r, b, [red, green, blue], a = 255] of draw(n)) {
    for (let y = t; y <= b; y++) for (let x = l; x <= r; x++) {
      const i = ((Math.floor(n / columns) * cells.high + y) * wide + (n % columns) * cells.wide + x) * 4;
      dots[i] = red; dots[i + 1] = green; dots[i + 2] = blue; dots[i + 3] = a;
    }
  }
  return { wide, high, dots, clear: true };
}
/** The figure of cell n: its legs swap with every cell. `down` moves all of it down, `right` to the right. */
const figure = (n, { down = 0, right = 0, shirt = SHIRT } = {}) => {
  const front = n % 2 ? 17 : 12, back = n % 2 ? 12 : 17, at = ([l, t, r, b, c]) => [l + right, t + down, r + right, b + down, c];
  return [[13, 2, 18, 7, SKIN], [10, 8, 21, 27, shirt], [back, 28, back + 2, FEET, FAR], [front, 28, front + 2, FEET, NEAR]].map(at);
};
const kinds = (list) => list.map((p) => [p.kind, p.cell ?? null]);
const inFolder = (run) => { const at = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-sheet-')); try { return run(at); } finally { fs.rmSync(at, { recursive: true, force: true }); } };
const orc = (args, cwd) => { const r = spawnSync(process.execPath, [ORC, 'sheet', ...args, '--json'], { cwd, encoding: 'utf8' }); return { status: r.status, json: JSON.parse(r.stdout) }; };

test('a walk of eight cells whose legs swap passes, with its feet on one line', () => {
  const { problems, hints, found } = checkSheet(sheetOf(8, 1, (n) => figure(n)), CELLS, 'walk.png');
  assert.deepEqual([problems, hints], [[], []]);
  assert.deepEqual([found.columns, found.rows, found.drawn, found.feet], [8, 1, 8, FEET]);
  assert.deepEqual(found.looks[3].box, [10, 2, 21, FEET]);
});

test('a size that is no whole number of cells names both sizes and one that fits', () => {
  const s = sheetOf(8, 1, (n) => figure(n)), cut = { ...s, wide: 250, dots: Buffer.alloc(250 * 40 * 4) };
  const { problems } = checkSheet(cut, CELLS, 'walk.png');
  assert.deepEqual(kinds(problems), [['size', null]]);
  assert.match(problems[0].what, /250 x 40 points.*cells of 32 x 40/);
  assert.match(problems[0].fix, /256 x 40 points/);
  assert.deepEqual(kinds(checkSheet({ ...s, wide: 20, dots: Buffer.alloc(20 * 40 * 4) }, CELLS, 'walk.png').problems), [['size', null]]);
});

test('ground that is not clear: no transparency, or filled everywhere', () => {
  const s = sheetOf(4, 1, () => [[0, 0, 31, 39, [255, 255, 255]]]);
  assert.match(checkSheet({ ...s, clear: false }, CELLS, 'flat.png').problems[0].what, /no transparency/);
  const { problems } = checkSheet(s, CELLS, 'flat.png');
  assert.deepEqual(kinds(problems), [['ground', null]]);
  assert.match(problems[0].what, /only 0 of 5120 points are/);
});

test('an empty cell between drawn ones fails; empty ones at the end are only said', () => {
  const { problems, hints } = checkSheet(sheetOf(4, 2, (n) => (n === 2 || n >= 6 ? [] : figure(n))), CELLS, 'walk.png');
  assert.deepEqual(kinds(problems), [['empty', 2]]);
  assert.match(problems[0].what, /cell 5 after it/);
  assert.deepEqual(kinds(hints), [['empty', null]]);
  assert.match(hints[0].what, /last 2 cells, 6 to 7, are empty/);
  assert.match(checkSheet(sheetOf(2, 1, () => []), CELLS, 'none.png').problems[0].what, /nothing is drawn in any of its 2 cells/);
});

test('what touches the edge of its cell is named with its sides, and how far to move it', () => {
  const { problems } = checkSheet(sheetOf(4, 1, (n) => figure(n, { right: n === 2 ? -10 : 0 })), CELLS, 'walk.png');
  assert.deepEqual(kinds(problems), [['edge', 2]]);
  assert.match(problems[0].what, /touches the edge of its cell on the left$/);
  assert.match(problems[0].fix, /^Move it right by 1 point\./);
  const big = checkSheet(sheetOf(2, 1, (n) => (n ? [[0, 0, 31, 39, SHIRT]] : figure(n))), CELLS, 'walk.png').problems;
  assert.match(big.find((p) => p.kind === 'edge').what, /at the top, on the right, at the bottom and on the left/);
  assert.match(big.find((p) => p.kind === 'edge').fix, /Draw it smaller: it is 32 points wide, and a cell of 32 holds 30/);
});

test('feet lower than the others fail; higher ones are only said, as in a jump', () => {
  const { problems, hints, found } = checkSheet(sheetOf(6, 1, (n) => figure(n, { down: { 2: 1, 4: -1 }[n] ?? 0 })), CELLS, 'walk.png');
  assert.equal(found.feet, FEET);
  assert.deepEqual(kinds(problems), [['feet', 2]]);
  assert.match(problems[0].what, /1 point lower.*row 38 of the cell, theirs on row 37/);
  assert.match(problems[0].fix, /^Move it up by 1 point\./);
  assert.deepEqual(kinds(hints), [['feet', 4]]);
  assert.match(hints[0].fix, /in the air, as in a jump/);
  // a faint shadow below the feet is no foot
  assert.deepEqual(checkSheet(sheetOf(2, 1, (n) => [...figure(n), [10, 38, 21, 38, [0, 0, 0], 60]]), CELLS, 'walk.png').found.feet, FEET);
});

test('a colour that jumps from one cell to the next names both cells and both colours', () => {
  const { problems } = checkSheet(sheetOf(6, 1, (n) => figure(n, { shirt: n === 4 ? [40, 180, 60] : SHIRT })), CELLS, 'walk.png');
  assert.deepEqual(kinds(problems), [['colour', 4], ['colour', 5]]);
  assert.match(problems[0].what, /^\d+% of its colour is other than in cell 3: #c03020 went, and #28b43c came$/);
  assert.match(problems[1].what, /other than in cell 4/);
  // light and shade on the same shirt is no jump
  assert.deepEqual(checkSheet(sheetOf(4, 1, (n) => figure(n, { shirt: SHIRT.map((c) => c + n * 4) })), CELLS, 'walk.png').problems, []);
});

test('the command: pass, fail, what it did not judge, and words for a file that is missing or no PNG', () => inFolder((at) => {
  const write = (name, s) => fs.writeFileSync(path.join(at, name), colourPng(s.wide, s.high, s.dots));
  write('walk.png', sheetOf(4, 1, (n) => figure(n)));
  write('sunk.png', sheetOf(4, 1, (n) => figure(n, { down: n === 1 ? 1 : 0 })));
  const good = orc(['--check', 'walk.png', '--cells', '32x40'], at);
  assert.deepEqual([good.status, good.json.verdict, good.json.feet, good.json.columns], [0, 'pass', FEET, 4]);
  assert.ok(good.json.unchecked.some((u) => /legs are right/.test(u)));
  const bad = orc(['--check', 'sunk.png', '--cells', '32x40'], at);
  assert.deepEqual([bad.status, bad.json.verdict, bad.json.problems.map((p) => [p.where, p.cell])], [1, 'fail', [['sunk.png, cell 1', 1]]]);
  fs.writeFileSync(path.join(at, 'grey.png'), png(32, 40, () => 0));
  assert.match(orc(['--check', 'grey.png', '--cells', '32x40'], at).json.problems[0].what, /can't be read: it has to be in colour/);
  assert.deepEqual(readSheet(path.join(at, 'walk.png')).clear, true);
  for (const args of [['--check', 'nothing.png', '--cells', '32x40'], ['--check', 'walk.png'], ['--check', 'walk.png', '--cells', '32'], []]) assert.equal(orc(args, at).status, 2, args.join(' '));
  const help = spawnSync(process.execPath, [ORC, 'help', 'sheet'], { encoding: 'utf8' }).stdout;
  assert.match(help, /whether the legs are right/);
}));
