// The same source gives the same bytes: from another folder, from a store of Blood's that is empty or full, and after a change that was
// taken back. So whoever builds a published game again can see that it is this one, and a player's browser keeps what it has.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { test } from 'node:test';
import { build } from '../lib/project.mjs';
import { game } from './kit.mjs';

const sum = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16);
const made = async (g) => { const r = await build(g.at, { anew: true }); assert.deepEqual(r.problems, []); return sum(r.bytes); };

test('the same game in two folders is the same module, also after a change that was taken back', async () => {
  const [a, b] = [game(), game()];
  try {
    const first = await made(a);
    assert.equal(await made(b), first, 'another folder');
    assert.equal(await made(a), first, 'once more, from a full store');
    const file = a.file('game/game.blood'), text = fs.readFileSync(file, 'utf8');
    // more places that can stop the game, before all others
    fs.writeFileSync(file, text.replace('const RIGHT: u32 = 1', 'fn more(list: [u32], i: u64) -> u32 { list[i] + list[i + 1] }\nconst RIGHT: u32 = 1').replace('g.steps += 1', 'g.steps += more([1, 0], 0)'));
    assert.notEqual(await made(a), first, 'the change is in it');
    fs.writeFileSync(file, text);
    assert.equal(await made(a), first, 'and out of it again');
    const nowhere = [a.at, b.at].map((at) => Buffer.from(at));
    const { bytes } = await build(b.at, { anew: true });
    assert.ok(nowhere.every((at) => !Buffer.from(bytes).includes(at)), 'no folder of this computer stands in it');
  } finally { a.end(); b.end(); }
});
