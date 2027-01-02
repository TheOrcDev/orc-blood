// Build the example with the kit's usual host exports, outside the sources.
import fs from 'node:fs';
import path from 'node:path';
import { assemble } from '../../cli/lib/new.mjs';

const build = path.resolve(import.meta.dirname, '../../build');
fs.mkdirSync(build, { recursive: true });
const folder = fs.mkdtempSync(path.join(build, 'slant-'));
const from = path.join(folder, 'slant'), game = path.join(folder, 'game');
fs.cpSync(path.join(import.meta.dirname, 'slant'), from, { recursive: true });
fs.copyFileSync(path.join(import.meta.dirname, 'game/web.blood'), path.join(from, 'game/web.blood'));
assemble(from, game, 'Storm in a teacup');
console.log(game);
