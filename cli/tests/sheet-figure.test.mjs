// orc sheet FIGURE.glb --clip NAME: a clip of a real figure drawn by the engine into a sheet, and the sums of its moments and steps. Drawing
// needs what `orc doctor --install` brings and the browser of orc model.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { throwAway } from '../lib/cache.mjs';
import { checkSheet, readSheet } from '../lib/sheet.mjs';
import { clearOut, framing, momentsOf, stepsOf } from '../lib/sheet_figure.mjs';

const ORC = path.join(import.meta.dirname, '../orc.mjs'), STRIDER = path.join(import.meta.dirname, '../../figure/files/strider.glb');
const at = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-sheet-figure-'));
after(() => throwAway(at));
const orc = (...args) => { const r = spawnSync(process.execPath, [ORC, 'sheet', ...args, '--json'], { cwd: at, encoding: 'utf8' }); return { code: r.status, json: JSON.parse(r.stdout) }; };

test('moments are even, from the beginning on, and the last leads into the first; the steps add up to the clip', () => {
  assert.deepEqual(momentsOf(0.8, 8).map((s) => Number(s.toFixed(6))), [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7]);
  assert.deepEqual(stepsOf(0.8, 8), [6, 6, 6, 6, 6, 6, 6, 6]);
  // 50 steps in 8 cells: never more than one apart, and together exactly the clip
  const uneven = stepsOf(50 / 60, 8);
  assert.equal(uneven.reduce((s, n) => s + n, 0), 50);
  assert.ok(Math.max(...uneven) - Math.min(...uneven) <= 1, uneven.join(' '));
});

test('framing: the whole clip fits a cell with room at its edges, its ground on one row', () => {
  const all = [{ lo: [-0.3, -0.02, -0.6], hi: [0.3, 2, 0.6] }, { lo: [-0.3, 0, -0.5], hi: [0.3, 1.9, 0.7] }], cells = { wide: 128, high: 160 };
  const { metre, feet, eye, middle } = framing(all, cells, 'right');
  // 2.02 metres high, 1.3 across: the height decides
  assert.ok(2.02 / metre < cells.high - 10 && 2.02 / metre > cells.high * 0.8, `${1 / metre} points a metre`);
  assert.ok(feet < cells.high - 5 && feet > cells.high - 12, `feet on row ${feet}`);
  // seen from its right: the eye far out on +x, level with the middle
  assert.ok(eye[0] > 50 && eye[1] === middle[1] && eye[2] === middle[2]);
});

test('clearOut: what differs between the white and the black wall is how clear a point is', () => {
  const cells = { wide: 1, high: 1 }, n = 4 * 4 * 3, fill = (v) => Buffer.alloc(n, v);
  // half of the fine points hold a red that covers the wall, half show the wall
  const white = fill(255), black = fill(0);
  for (let i = 0; i < n / 2; i += 3) { white.set([200, 10, 10], i); black.set([200, 10, 10], i); }
  const out = clearOut({ white, black, whiteWall: fill(255), blackWall: fill(0) }, cells);
  assert.deepEqual([...out], [200, 10, 10, 128]);
});

test('the Walk of strider.glb: one cell size, its feet on one row, nothing over an edge, and the line for the game', { timeout: 600_000 }, () => {
  const drawn = orc(STRIDER, '--clip', 'Walk', '--count', '8', '--cells', '96x120');
  assert.equal(drawn.code, 0, JSON.stringify(drawn.json.problems));
  assert.equal(drawn.json.file, 'strider-walk.png');
  assert.deepEqual([drawn.json.columns, drawn.json.rows, drawn.json.steps.length], [8, 1, 8]);
  assert.equal(drawn.json.steps.reduce((s, n) => s + n, 0), Math.round(drawn.json.long * 60));
  assert.match(drawn.json.forGame, /^kit\.sheet\("strider-walk\.png", 96, 120, [\d.]+\)\.clip\("walk", 0, \[/);
  const sheet = readSheet(path.join(at, 'strider-walk.png'));
  assert.deepEqual([sheet.wide, sheet.high, sheet.clear], [8 * 96, 120, true]);
  const { problems, hints, found } = checkSheet(sheet, { wide: 96, high: 120 }, 'strider-walk.png');
  assert.deepEqual(problems, []);
  assert.deepEqual(hints.filter((h) => h.kind === 'edge'), []);
  // none sinks into the ground; in the middle of a stride the clip lifts it a little, and that stays as it is
  assert.ok(found.looks.every((l) => l.feet <= found.feet && l.feet >= found.feet - 2), JSON.stringify(found.looks.map((l) => l.feet)));
  assert.equal(found.feet, drawn.json.feet);
  // the figure fills its cell: a walk has the head high in it
  assert.ok(found.looks.every((l) => l.box[1] < 20), JSON.stringify(found.looks.map((l) => l.box)));
  // the same again writes over nothing; a clip that isn't there is named with those that are
  assert.equal(orc(STRIDER, '--clip', 'Walk').code, 2);
  const none = orc(STRIDER, '--clip', 'Fly', '--out', 'fly.png');
  assert.equal(none.code, 1);
  assert.match(none.json.problems[0].fix, /It has: .*Walk/);
});

test('what a figure is drawn with is asked for before anything is drawn', () => {
  for (const args of [[STRIDER], [STRIDER, '--clip', 'Walk', '--count', '0'], [STRIDER, '--clip', 'Walk', '--count', '65'], [STRIDER, '--clip', 'Walk', '--side', 'up'], [STRIDER, '--clip', 'Walk', '--from', '2'], [STRIDER, STRIDER, '--clip', 'Walk'], ['--clip', 'Walk'], ['none.glb', '--clip', 'Walk']]) {
    const r = orc(...args);
    assert.deepEqual([r.code, r.json.verdict], [2, 'void'], args.join(' '));
    assert.ok(r.json.problems[0].fix, args.join(' '));
  }
  assert.deepEqual(fs.readdirSync(at).filter((f) => f.endsWith('.png') && f !== 'strider-walk.png'), []);
});
