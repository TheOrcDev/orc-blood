// Give the box walkers the same entry and engine as a new game.
import fs from 'node:fs';
import path from 'node:path';
import { assemble } from '../../cli/lib/new.mjs';

const here = import.meta.dirname;
const build = path.resolve(here, '../../build');
fs.mkdirSync(build, { recursive: true });
const stage = fs.mkdtempSync(path.join(build, 'gait-'));
const from = path.join(stage, 'gait');
const game = process.argv[2] ? path.resolve(process.argv[2]) : path.join(stage, 'walkers');
fs.mkdirSync(game); // Never write into somebody's existing game.
fs.cpSync(path.join(here, 'gait'), from, { recursive: true });
fs.copyFileSync(path.join(here, 'game/web.blood'), path.join(from, 'game/web.blood'));
assemble(from, game, 'The long stride');
console.log(game);
