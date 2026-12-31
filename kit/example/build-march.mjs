// Run from the checkout. All generated files stay in a fresh directory under build/.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { assemble } from '../../cli/lib/new.mjs';

const root = path.resolve(import.meta.dirname, '../..');
fs.mkdirSync(path.join(root, 'build'), { recursive: true });
const folder = fs.mkdtempSync(path.join(root, 'build/march-'));
const from = path.join(folder, 'march'), game = path.join(folder, 'game');
fs.cpSync(path.join(import.meta.dirname, 'march/game'), path.join(from, 'game'), { recursive: true });
fs.copyFileSync(path.join(import.meta.dirname, 'game/web.blood'), path.join(from, 'game/web.blood'));
assemble(from, game, 'The red watch');
fs.writeFileSync(path.join(game, 'CREDITS.md'), `# Credits of The red watch

## Who made this game
The ORC BLOOD contributors, under MIT or Apache-2.0.

## What is by others
Nothing.

## What it began from
- assets/company.glb: made with march/guard.mjs on the rig from figure/files/make.mjs, ORC BLOOD contributors, MIT or Apache-2.0
- assets/shield.glb: made with march/guard.mjs on the rig from figure/files/make.mjs, ORC BLOOD contributors, MIT or Apache-2.0
- assets/guard.glb: made with march/guard.mjs on the rig from figure/files/make.mjs, ORC BLOOD contributors, MIT or Apache-2.0
`);
fs.mkdirSync(path.join(game, 'assets'), { recursive: true });
execFileSync(process.execPath, [path.join(import.meta.dirname, 'march/guard.mjs'), path.join(game, 'assets/guard.glb')]);
execFileSync(process.execPath, [path.join(import.meta.dirname, 'march/guard.mjs'), path.join(game, 'assets/company.glb'), 'company']);
execFileSync(process.execPath, [path.join(import.meta.dirname, 'march/guard.mjs'), path.join(game, 'assets/shield.glb'), 'shield']);
console.log(game);
