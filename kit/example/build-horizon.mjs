// The game gets the same entry and packages as a starter. All output stays under build/.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { assemble } from '../../cli/lib/new.mjs';
import { build, newGame } from '../../cli/lib/project.mjs';

const root = path.resolve(import.meta.dirname, '../..');
fs.mkdirSync(path.join(root, 'build'), { recursive: true });
const work = fs.mkdtempSync(path.join(root, 'build/horizon-'));
const from = path.join(work, 'horizon'), game = path.join(work, 'game');
fs.cpSync(path.join(import.meta.dirname, 'horizon'), from, { recursive: true });
fs.copyFileSync(path.join(import.meta.dirname, 'game/web.blood'), path.join(from, 'game/web.blood'));
assemble(from, game, 'Willow river');
fs.mkdirSync(path.join(game, 'assets'), { recursive: true });
fs.writeFileSync(path.join(game, 'CREDITS.md'), `# Credits of Willow river

## Who made this game
The ORC BLOOD contributors, under MIT or Apache-2.0.

## What is by others
Nothing.

## What it began from
The kit's horizon example. The land, woods and settlements are made in the game.
`);
console.log('Willow river in', game);
const orc = (...args) => execFileSync(process.execPath, [path.join(root, 'cli/orc.mjs'), ...args], { cwd: game, stdio: 'inherit' });
orc('play', 'river');
orc('see', 'river', '--at', '1s', '--size', '1920x1080');
if (process.argv.includes('--quick')) console.log('Not checked: the kept hour.play assertions and orc check (--quick).');
else {
  orc('play', 'hour');
  orc('check');
}
// Time the rules alone. A step starts a batch, or continues it, if either count is positive.
// A busy machine can delay a step: report the worst too, without making timing a replay assertion.
if (process.argv.includes('--measure')) {
  const { module, problems } = await build(game);
  if (!module) throw new Error(JSON.stringify(problems));
  const run = newGame(module, { seed: 37n, level: 1 });
  const north = { held: 1, look: [0, 0], point: [0, 0], wheel: 0 };
  const elapsed = [], cpu = [];
  try {
    let before = run.numbers();
    for (let step = 1; step <= 216000; step++) {
      const work = process.threadCpuUsage?.();
      const start = performance.now();
      run.step(north);
      const ms = performance.now() - start;
      const used = work && process.threadCpuUsage(work);
      const after = run.numbers();
      if (after.state !== 'playing' || after.air !== 0 || run.problem()) throw new Error(`Interrupted at step ${step}: ${run.problem()} ${JSON.stringify(after)}`);
      if (before.pending || after.pending) {
        elapsed.push(ms);
        if (used) cpu.push((used.user + used.system) / 1000);
      }
      before = after;
    }
    if (elapsed.length !== 990 || before.shifts !== 18) throw new Error(`Expected 18 shifts with 55 tiles each; got ${before.shifts} shifts and ${elapsed.length} tiles.`);
    console.log(`${elapsed.length} steps making a tile. No pictures drawn.`);
    for (const [label, times] of [['Elapsed', elapsed], ['Thread CPU', cpu]]) {
      if (!times.length) { console.log(`${label}: not available in this Node.`); continue; }
      times.sort((a, b) => a - b);
      const at = (part) => times[Math.floor((times.length - 1) * part)].toFixed(3);
      console.log(`${label}: median ${at(0.5)} ms, p95 ${at(0.95)} ms, worst ${at(1)} ms.`);
    }
  } finally { run.free(); }
}
if (process.argv.includes('--film')) orc('see', 'river', '--film', '--sound', '--for', '10s', '--size', '1920x1080');
