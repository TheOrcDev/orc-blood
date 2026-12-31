// For the tests: the kit's example as a game of its own, with this checkout's engine beside it, as `orc new` would lay it down.
import fs from 'node:fs';
import path from 'node:path';
import { BLOOD } from '../lib/tools.mjs';

const REPO = path.join(import.meta.dirname, '../..');
/** Makes the folder `name` in `at`. `change` gets the engine's folder and the game's, before anything is built. */
export function kitGame(at, name, change = () => {}) {
  const game = path.join(at, name), engine = path.join(game, 'engine');
  const take = (from, to) => { fs.mkdirSync(to, { recursive: true }); for (const f of fs.readdirSync(from)) if (f.endsWith('.blood') && !f.endsWith('_tests.blood')) fs.copyFileSync(path.join(from, f), path.join(to, f)); };
  for (const p of fs.readdirSync(path.join(REPO, 'packages'))) if (fs.existsSync(path.join(REPO, 'packages', p, 'package.blood'))) take(path.join(REPO, 'packages', p), path.join(engine, p));
  take(path.join(REPO, 'kit'), path.join(engine, 'kit'));
  take(path.join(REPO, 'kit/plain'), path.join(engine, 'plain'));
  take(path.join(REPO, 'figure'), path.join(engine, 'figure'));
  take(path.join(REPO, 'kit/example/game'), path.join(game, 'game'));
  fs.copyFileSync(path.join(REPO, 'package.lock'), path.join(game, 'package.lock'));
  fs.writeFileSync(path.join(game, 'workspace.blood'), `Workspace {\n    toolchain: "${BLOOD}"\n    members: ["game", "engine/*"]\n}\n`);
  change(engine, game);
  return game;
}
