// Share the kit example's entry points. Leave the sources alone.
import fs from 'node:fs';
import path from 'node:path';
import { assemble } from '../../cli/lib/new.mjs';

const build = path.resolve(import.meta.dirname, '../../build');
fs.mkdirSync(build, { recursive: true });
const game = fs.mkdtempSync(path.join(build, 'garden-'));
assemble(path.join(import.meta.dirname, 'carried'), game, 'The travelling garden');
fs.copyFileSync(path.join(import.meta.dirname, 'game/web.blood'), path.join(game, 'game/web.blood'));
console.log(game);
