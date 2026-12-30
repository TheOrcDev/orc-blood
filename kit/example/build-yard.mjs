// Build the test yard with the same game entry and packages as a new game. Leave its generated figure in build/.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { assemble } from '../../cli/lib/new.mjs';

const root = path.resolve(import.meta.dirname, '../..');
fs.mkdirSync(path.join(root, 'build'), { recursive: true });
const folder = fs.mkdtempSync(path.join(root, 'build/yard-'));
const from = path.join(folder, 'yard'), game = path.join(folder, 'game');
fs.cpSync(path.join(import.meta.dirname, 'yard'), from, { recursive: true });
for (const file of ['package.blood', 'web.blood']) fs.copyFileSync(path.join(import.meta.dirname, 'game', file), path.join(from, 'game', file));
assemble(from, game, 'The practice yard');
fs.writeFileSync(path.join(game, 'CREDITS.md'), `# Credits of the practice yard

## Who made this game
The ORC BLOOD contributors, under MIT or Apache-2.0.

## What is by others
Nothing.

## What it began from
- assets/sentry.glb: made for the yard with orc make, MIT or Apache-2.0
`);
fs.mkdirSync(path.join(game, 'assets'), { recursive: true });
const orc = (...args) => execFileSync(process.execPath, [path.join(root, 'cli/orc.mjs'), ...args], { cwd: game, stdio: 'inherit' });
console.log('Yard in', game);
orc('make', 'sentry', '--draft');
for (const name of ['blow', 'crowd']) orc('play', name);
orc('check');
