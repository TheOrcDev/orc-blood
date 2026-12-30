// What files bring into a game: shapes of models wait for the graphics card among its commands, and have to leave before they fill its memory.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, test } from 'node:test';
import { Game, WAITING } from '../web/game.js';
import { game as folder } from './kit.mjs';

const EACH = 25000000;
/** The test game with so many files, each of which becomes a buffer of 25 MB for the card. The game stops itself when more than
 *  110 MB wait, as a real one does at its limit, only much earlier. */
const heavy = (files) => folder(({ swap }) => {
  swap('game/game.blood', 'wants: ["colours.txt"]', `wants: [${Array(files).fill('"colours.txt"').join(', ')}]`);
  swap('game/game.blood', '/// The codes are those', `/// The \`n\`-th file has come: a buffer full of its number.
pub fn Game.shapes(mut g: Game, n: u32) {
    let bytes: Vec<u8> = Vec.filled(${EACH}, n.to_u8())
    g.put(1, [49 + n, ${EACH}, 0x20])
    g.put_bytes(3, [49 + n, 0], bytes)
    assert g.out.view_of().len() <= 110000000
}

/// The codes are those`);
  swap('game/web.blood', 'g.got += 1', 'g.got += 1 ; g.shapes(g.got)');
});
const games = { many: heavy(8), few: heavy(3) };
after(() => { for (const g of Object.values(games)) g.end(); });

test('orc play has no card, and large shapes don\'t fill the memory', async () => {
  const { code, json } = await games.many.orc('play', 'win', '--json');
  assert.equal(code, 0, JSON.stringify(json.problems ?? json));
});

test('large shapes go to the card while the game still loads', async () => {
  const { code, json } = await games.many.orc('see', '--at', '0.1s', '--size', '160x90', '--json');
  assert.equal(code, 0, JSON.stringify(json.problems ?? json));
  assert.equal(json.numbers.files, 8);
});

test('in parts it is the same as in one piece, and what was taken out is let go', async () => {
  const { few } = games, { code, json } = await few.orc('play', 'win', '--json');
  assert.equal(code, 0, JSON.stringify(json.problems ?? json));
  const module = new WebAssembly.Module(fs.readFileSync(few.file('.orc/game.wasm'))), read = (f) => fs.readFileSync(few.file(`assets/${f}`));
  const load = async (flush) => { const g = new Game(module), parts = []; if (flush) g.flush = (s) => parts.push(s); await g.settle(read); parts.push(g.draw(160, 90)); return { g, parts }; };
  const whole = await load(false), taken = await load(true);
  assert.equal(whole.parts.length, 1);
  assert.equal(taken.parts.length, 4, 'one for each file, and the picture');
  assert.ok(taken.parts.at(-1).length < 10000, 'nothing large is left for the picture');
  assert.ok(Buffer.concat(taken.parts).equals(Buffer.from(whole.parts[0])));
  assert.ok(taken.g.memory() < EACH * 5, `${taken.g.memory()} bytes for ${EACH} at a time`);
  assert.ok(taken.g.waits() < WAITING);
});
