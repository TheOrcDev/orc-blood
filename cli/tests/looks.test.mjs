// An agent asks for a look by the name that it knows, and lands on the right call at once: in the guide, in the skill and in orc help.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { looksFor, readLooks } from '../lib/looks.mjs';

const repo = path.join(import.meta.dirname, '../..'), read = (f) => fs.readFileSync(path.join(repo, f), 'utf8');
const orc = (...args) => spawnSync(process.execPath, [path.join(repo, 'cli/orc.mjs'), ...args], { encoding: 'utf8' });
const first = (asked) => looksFor(asked)[0]?.here ?? '';

test('the usual names of a look lead to its call', () => {
  for (const [call, names] of [
    ['p.wet', ['wet asphalt', 'puddle', 'puddles', 'Wet Street', 'neon reflections']],
    ['p.beams', ['volumetric', 'volumetric lighting', 'god ray', 'god rays', 'shaft', 'light shafts', 'sunbeams']],
    ['p.haze', ['ridge', 'ridges', 'haze', 'aerial perspective', 'mountains']],
    ['p.mist', ['mist', 'ground fog']],
    ['at.edge', ['worn', 'patina', 'scratches', 'edge wear', 'grime']],
    ['p.sea', ['shallow', 'shallow water', 'foam', 'beach', 'coast']],
    ['p.lamp_on', ['flashlight', 'torch', 'spotlight']],
    ['p.wind', ['gust', 'gusts', 'swaying grass']],
    ['kit.trail', ['footprints', 'decals', 'tire tracks']],
    ['p.reflect', ['environment map', 'cubemap']],
    ['ONE thing', ['realistic', 'make it look more realistic', 'better lighting']],
  ]) for (const name of names) assert.ok(first(name).includes(call), `${name}: ${first(name)}`);
  assert.deepEqual([looksFor('nope'), looksFor(''), looksFor('light')].map((r) => r.length <= 4), [true, true, true]);
  assert.deepEqual([looksFor('nope'), looksFor('')], [[], []]);
});

test('no name stands in two rows, and every part that a row sends to is there', () => {
  const rows = readLooks(), names = rows.flatMap((r) => r.names);
  assert.ok(rows.length >= 20);
  assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), []);
  for (const { names: [name], here, read: where } of rows) {
    assert.ok(here, name);
    let file = '';
    for (const [, f, part] of where.matchAll(/`([^`]+)`|"([^"]+)"/g)) {
      if (f) { if (f.includes('/')) file = read(f.replace('engine/', '')); else assert.ok(file.includes(f), `${name}: ${f}`); }
      else assert.ok(new RegExp(`(^#+ (\\d+\\. )?|^(- )?\\*\\*)${part}`, 'm').test(file), `${name}: there is no part "${part}"`);
    }
  }
});

test('the skill has the same table, for an agent that has no game yet', () => {
  assert.deepEqual(readLooks(read('skills/orc-blood/references/looks.md')), readLooks());
});

test('orc help answers with a look, in words and as JSON, and a command by itself stays the command', () => {
  const said = orc('help', 'god', 'rays');
  assert.equal(said.status, 0);
  assert.match(said.stdout, /Here: p\.beams[^\n]*\n {2}Read: engine\/kit\/README\.md, "Light beams"/);
  assert.match(JSON.parse(orc('help', 'puddles', '--json').stdout).looks[0].here, /p\.wet/);
  assert.match(orc('help', 'see').stdout, /^orc see /);
  assert.match(orc('help', 'make', 'it', 'more', 'realistic').stdout, /no switch/);
  const none = orc('help', 'nope');
  assert.equal(none.status, 2);
  assert.match(none.stdout, /help puddles/);
});
