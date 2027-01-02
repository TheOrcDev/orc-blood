// The flat test game (cli/tests/flat-game/, issue #545) with this checkout's engine: what `orc see` shows of it. Needs the browser.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { throwAway } from '../lib/cache.mjs';
import { dotsOf } from '../lib/png.mjs';
import { wrong } from '../lib/tools.mjs';
import { kitGame } from './kit-game.mjs';

const ORC = path.join(import.meta.dirname, '../orc.mjs'), FLAT = path.join(import.meta.dirname, 'flat-game');
const missing = ['blood', 'llvm', 'playwright', 'browser'].filter((p) => wrong(p));
const at = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-flat-'));
after(() => throwAway(at));
/** The kit's example with the flat test game in place of its own. */
function flatGame(where, name = 'flat') {
  return kitGame(where, name, (engine, own) => fs.cpSync(FLAT, own, { recursive: true }));
}
const orc = (cwd, ...args) => new Promise((done) => {
  const c = spawn(process.execPath, [ORC, ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'] }), out = [];
  c.stdout.on('data', (d) => out.push(d));
  c.on('close', (code) => { const text = Buffer.concat(out).toString(); let json = null; try { json = JSON.parse(text); } catch { /* not json */ } done({ code, text, json }); });
});
/** How many points of each colour, as RRGGBB. */
const colours = (png) => {
  const { wide, high, dots } = dotsOf(png), count = new Map();
  for (let i = 0; i < wide * high; i++) { const c = dots.subarray(i * 3, i * 3 + 3).toString('hex'); count.set(c, (count.get(c) ?? 0) + 1); }
  return { wide, high, count };
};

test('orc see of the flat test game shows one even colour, equal to its `back`', { skip: missing.length ? `needs orc doctor --install (${missing.join(', ')})` : false }, async () => {
  const game = flatGame(at);
  for (const size of ['320x180', '180x390']) {
    const { json, text } = await orc(game, 'see', 'plays/walk.play', '--at', '1s', '--size', size, '--out', `.orc/see/${size}.png`, '--json');
    assert.ok(json, text);
    // nothing is drawn on it yet, and orc says so
    assert.deepEqual(json.problems.map((p) => p.what), ['the game drew nothing, only the background']);
    assert.deepEqual(json.camera.ahead, [0, 0, -1]);
    const { wide, high, count } = colours(fs.readFileSync(path.join(game, json.file)));
    assert.equal(`${wide}x${high}`, size);
    // SKY in the test game
    assert.deepEqual([...count], [['87b5e0', wide * high]]);
  }
});
