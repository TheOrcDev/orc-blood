// The height of plain and of weathered stone in kit/plain/stuff.wgsl, worked out with its own text and without a card: the statement is taken out of the file
// and run as JavaScript. The slope of a surface is the difference between two pixels beside each other, so a height that jumps
// where two blocks meet lights every other pixel along the seam from anywhere: dotted lines on a broken rock.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const WGSL = fs.readFileSync(path.join(import.meta.dirname, '../../kit/plain/stuff.wgsl'), 'utf8').replace(/\/\/.*$/gm, '');

test('the height of stone does not jump where two blocks or two flakes meet', () => {
  const from = WGSL.indexOf('case STONE: {'), stone = WGSL.slice(from, WGSL.indexOf('case ', from + 5)), lines = stone.match(/m\.high\s*=[^;]+;/g);
  assert.equal(lines?.length, 1, 'stone says its height once');
  const high = new Function('blocks', 'flakes', 'crack', 'small', `const m = {}; ${lines[0]} return m.high;`);
  // on the seam both middles are equally far (x), the crack is at 0 (y), and only the chance of each piece (z) differs from one side to the other
  const seam = (x) => ({ x, y: 0 }), one = { x: 0.3, y: 0.2, z: 0.5 };
  for (const x of [0.2, 0.5, 0.8]) for (const crack of [0, 1]) for (const [a, b] of [[0, 1], [0.3, 0.6]]) {
    const blocks = Math.abs(high({ ...seam(x), z: a }, one, crack, 0.5) - high({ ...seam(x), z: b }, one, crack, 0.5));
    const flakes = Math.abs(high(one, { ...seam(x), z: a }, crack, 0.5) - high(one, { ...seam(x), z: b }, crack, 0.5));
    assert.ok(blocks < 1e-9, `between two blocks it jumps by ${(blocks * 1000).toFixed(2)} mm`);
    assert.ok(flakes < 1e-9, `between two flakes it jumps by ${(flakes * 1000).toFixed(2)} mm`);
  }
  // and it still has a relief: lower in a crack, and not the same all over a block
  assert.ok(high(one, one, 1, 0.5) < high(one, one, 0, 0.5) - 0.005);
  assert.ok(Math.abs(high({ ...one, x: 0.1 }, one, 0, 0.5) - high({ ...one, x: 0.6 }, one, 0, 0.5)) > 0.002);
});

test('the height of weathered limestone does not jump from chip to chip', () => {
  const from = WGSL.indexOf('case OLD_STONE: {'), stone = WGSL.slice(from, WGSL.indexOf('case ', from + 5)), lines = stone.match(/m\.high\s*=[^;]+;/g);
  assert.equal(lines?.length, 1, 'weathered limestone says its height once');
  const given = { cloud_: 0.4, small: 0.6, grit: 0.5, crack: 0, pit: 0, lichen: 0, damp: 0, near: 1 };
  const high = (more, z = 0.5) => { const all = { ...given, ...more, chip: { x: 0.3, y: 0, z } }; return new Function(...Object.keys(all), `const m = {}; ${lines[0]} return m.high;`)(...Object.values(all)); };
  const jump = Math.abs(high({}, 0) - high({}, 1));
  assert.ok(jump < 1e-9, `between two chips it jumps by ${(jump * 1000).toFixed(2)} mm`);
  // its cracks and pits still go in
  assert.ok(high({ crack: 1 }) < high({}) - 0.005 && high({ pit: 1 }) < high({}) - 0.002);
});
