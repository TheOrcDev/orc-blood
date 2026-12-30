// Run from the top of the repo. Keep the sources here and build the game under build/.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { assemble, ENTRY } from '../../cli/lib/new.mjs';

const game = 'build/motion';
const models = [
  ['crane', 1536, 26000],
  ['snake', 1024, 19000],
  ['warrior', 1280, 34000],
  ['cat', 2048, 30000],
];
assemble('carve/example', game, 'In motion');
fs.copyFileSync(ENTRY, game + '/game/web.blood');
for (const [name, size, triangles] of models) {
  execFileSync(process.execPath, ['../../cli/orc.mjs', 'make', name, '--size', String(size), '--triangles', String(triangles)], { cwd: game, stdio: 'inherit' });
}
const credits = models.map(([name]) => `- assets/${name}.glb: made here with orc make, MIT or Apache-2.0`);
fs.writeFileSync(game + '/CREDITS.md', ['# In motion', '', ...credits, ''].join('\n'));
