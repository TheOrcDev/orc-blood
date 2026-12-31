// orc sense in games that say nothing about their things. Needs what `orc doctor --install` brings, but no browser.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { throwAway } from '../lib/cache.mjs';
import { build } from '../lib/project.mjs';
import { Game } from '../web/game.js';
import { kitGame } from './kit-game.mjs';
import { game } from './kit.mjs';

const at = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-silent-')), other = game();
after(() => { throwAway(at); other.end(); });
const EXPORT = /@export\("orc_senses"\)\n.*\n/;

test('the kit\'s example plays the same with and without orc_senses, and can be asked', async () => {
  // It has no `senses`. One of the two has the web.blood of a game that was made before there was any.
  const folders = [kitGame(at, 'now'), kitGame(at, 'old', (_, g) => { const f = path.join(g, 'game/web.blood'), t = fs.readFileSync(f, 'utf8'); assert.match(t, EXPORT); fs.writeFileSync(f, t.replace(EXPORT, '')); })];
  const built = await Promise.all(folders.map((f) => build(f)));
  for (const b of built) assert.deepEqual(b.problems, []);
  const games = built.map((b) => new Game(b.module, { seed: 1 })), drawn = [[], []];
  assert.deepEqual(games.map((g) => g.i.has('orc_senses')), [true, false]);
  assert.deepEqual(games.map((g) => g.senses()), [{ things: [] }, { things: [] }]);
  games.forEach((g, k) => {
    g.flush = (s) => drawn[k].push(Buffer.from(s));
    for (let n = 0; n < 900; n++) { g.step(g.auto()); if (n % 100 === 0) drawn[k].push(Buffer.from(g.draw(320, 180, 1))); }
  });
  assert.equal(games[0].numbersText(), games[1].numbersText());
  assert.ok(Buffer.concat(drawn[0]).equals(Buffer.concat(drawn[1])), 'the drawing commands differ');
  const r = spawnSync(process.execPath, [path.join(import.meta.dirname, '../orc.mjs'), 'sense', '--do', 'hold ahead 1s'], { cwd: folders[1], encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /"Coins 0 of 3"/);
});
test('a game with a painter of its own is told as one that can\'t be read, and never as an empty picture', async () => {
  const { code, text } = await other.orc('sense');
  assert.equal(code, 0, text);
  assert.match(text, /draws in a way of its own/);
  assert.ok(!text.includes('nothing with a name'), text);
});
