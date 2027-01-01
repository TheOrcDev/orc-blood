// What the parts that a game has to ask for (`kit.Game.decals` and its like) cost a game that doesn't: nothing. Needs what `orc doctor --install`
// brings, but no browser.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { throwAway } from '../lib/cache.mjs';
import { build } from '../lib/project.mjs';
import { kitGame } from './kit-game.mjs';

const at = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-unused-'));
after(() => throwAway(at));
/** The kit's example, which uses none of them, as the browser gets it. With `word` it says that it uses that one. */
async function built(word, figures = '') {
  const game = kitGame(at, (word || 'none') + (figures && '-figures'), (engine, own) => {
    const file = path.join(own, 'game/game.blood'), text = fs.readFileSync(file, 'utf8'), head = 'impl kit.Game for Play {\n';
    assert.equal(text.split(head).length, 2);
    if (word || figures) fs.writeFileSync(file, text.replace(head, head + (word && `    fn ${word}() -> bool { true }\n`) + figures));
  });
  const { bytes, problems } = await build(game);
  assert.deepEqual(problems, []);
  return bytes;
}
// The word, a name that only its shader has, and how many bytes (not packed) saying yes brings at least: about two thirds of what it was when
// this was written, and more than the shader's text alone, or program code that is in every game wouldn't show. If every game carries the part, yes brings nothing any more, and this turns red: then somewhere a way into it
// stands without the question `G.word()`, or the question is asked while the game runs. How to do it: `paint_game` in kit/plain/plain.blood.
const PARTS = [['meshes_change', '', 6500], ['decals', 'fn mask(', 8500], ['cones', 'fn shaft(', 6500], ['soft_shadows', 'const LAMP_DISK', 1500], ['pools', 'struct Patch', 5000], ['rooms', 'fn wall_ray(', 1400], ['monitors', 'p: Display', 12000], ['wall_mirrors', 'fn env_uv(', 15500], ['refracts', 'fn behind(', 11600], ['depth_of_field', 'struct FocusPoint', 4000], ['filters', 'fn on_lens(', 28000], ['harms', 'fn harmed_by(', 42000], ['highlights', 'fn silhouette(', 6500]];
const none = built('');
for (const [word, name, least] of PARTS) {
  test(`a game that doesn't say \`${word}\` has nothing of it`, async (t) => {
    const without = await none, by = await built(word), more = by.length - without.length;
    t.diagnostic(`${word}: ${more} bytes more with it (at least ${least})`);
    if (name) assert.ok(by.includes(name) && !without.includes(name), `the shader with \`${name}\` belongs only into a game that says \`${word}\``);
    assert.ok(more >= least, `saying \`${word}\` brings only ${more} bytes, so all games carry it`);
  });
}
// This one is only for figures, so both games have one. What it brings is program code alone, no shader.
test('a game with figures that doesn\'t say `severs` has nothing of it', async (t) => {
  const figures = '    fn figures() -> Vec<str> { ["nobody.glb"] }\n', without = await built('', figures), by = await built('severs', figures), more = by.length - without.length;
  t.diagnostic(`severs: ${more} bytes more with it (at least 4000)`);
  assert.ok(more >= 4000, `saying \`severs\` brings only ${more} bytes, so all games with figures carry it`);
});
