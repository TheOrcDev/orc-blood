// Use the same entry and engine as a new game, leaving generated files in build/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { assemble } from '../../cli/lib/new.mjs';
import { build, newGame } from '../../cli/lib/project.mjs';

const root = path.resolve(import.meta.dirname, '../..');
fs.mkdirSync(path.join(root, 'build'), { recursive: true });
const folder = fs.mkdtempSync(path.join(root, 'build/land-'));
const from = path.join(folder, 'land'), game = path.join(folder, 'game');
fs.cpSync(path.join(import.meta.dirname, 'land'), from, { recursive: true });
fs.copyFileSync(path.join(import.meta.dirname, 'game/web.blood'), path.join(from, 'game/web.blood'));
assemble(from, game, 'The post road');
fs.mkdirSync(path.join(game, 'assets'), { recursive: true });
fs.writeFileSync(path.join(game, 'CREDITS.md'), `# Credits of The post road

## Who made this game
The ORC BLOOD contributors, under MIT or Apache-2.0.

## What is by others
Nothing.

## What it began from
The kit's land example. All shapes and colours are made in the game.
`);
console.log('The post road in', game);
const orc = (...args) => execFileSync(process.execPath, [path.join(root, 'cli/orc.mjs'), ...args], { cwd: game, stdio: 'inherit' });
orc('play', 'walk', 'streaming');
orc('check');

// A kept play stores all its input. Here we want to measure the game alone, without a picture.
if (process.argv.includes('--long')) {
  const { module, problems } = await build(game);
  assert.deepEqual(problems, []);
  const run = newGame(module, { seed: 37n, level: 1 });
  const ahead = { held: 1, look: [0, 0], point: [0, 0], wheel: 0 };
  let bytes, rows = 0;
  try {
    // 48 m per row. Each crossing replaces five tiles. At 3 m/s, 100 steps can't skip a row.
    while (rows < 2000 && run.steps < 2500000) {
      for (let i = 0; i < 100; i++) run.step(ahead);
      const n = run.numbers();
      assert.equal(run.problem(), '');
      assert.equal(n.state, 'playing');
      assert.equal(n.air, 0);
      if (n.tiles !== 25) continue;
      const next = -Math.floor(n['hero.z'] / 48);
      if (next === rows) continue;
      assert.equal(next, rows + 1);
      rows = next;
      if (rows === 20) bytes = run.memory();
      if (rows > 20) assert.equal(run.memory(), bytes, `WebAssembly memory grew after ${rows * 5} replacement tiles`);
    }
    assert.equal(rows, 2000, 'The walker stopped short of 10,000 replacement tiles');
    console.log(`ok   ${run.steps} steps, ${rows * 5} replacement tiles, ${bytes} bytes of WebAssembly memory after warm-up`);
  } finally { run.free(); }
}
