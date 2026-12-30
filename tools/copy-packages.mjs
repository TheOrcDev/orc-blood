#!/usr/bin/env node
// Brings engine packages here from the game they are made in. Until the switch that game is their home: they are
// changed there and only copied here, so nobody edits packages/ by hand (tools/check-copied.mjs).
// Usage: node tools/copy-packages.mjs CHECKOUT [NAME...]    from CHECKOUT/engine/NAME; without names all that are here
//        node tools/copy-packages.mjs --ahead NAME WHY WHO    a change here that can't wait for the package's home, already staged (git add). WHO: who agreed, and when
//        node tools/copy-packages.mjs --taken NAME CHECKOUT [NAME...]    its home has that change now, too, maybe written in another way
// It takes what is committed there and nothing else, stages the copy, and commits nothing: look, test, commit.
// It looks at everything first. When something isn't right, nothing here is changed.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { form, inForm, line } from './check-copied.mjs';

function main(given) {
  const root = path.join(import.meta.dirname, '..'), stop = (why) => { console.error(`copy-packages: ${why}`); process.exit(1); };
  const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd();
  const file = (name) => path.join(root, 'packages', name), plain = (name) => /^[a-z][a-z0-9_]*$/.test(name ?? '');
  const read = (name) => {
    if (!fs.existsSync(file(name))) return new Map();
    if (git(root, 'diff', '--name-only', '--', `packages/${name}`)) stop(`packages/${name} has changes that aren't staged. Look at them first`);
    return inForm(fs.readFileSync(file(name), 'utf8'), name === 'copied.json') ?? stop(`packages/${name} isn't written as this script writes it. Look at it first`);
  };
  const write = (name, all) => {
    if (all.size) fs.writeFileSync(file(name), form(all)); else if (fs.existsSync(file(name))) fs.rmSync(file(name)); else return;
    git(root, 'add', '-A', '--', `packages/${name}`);
  };
  const copied = read('copied.json'), ahead = read('ahead.json');

  if (given[0] === '--ahead') {
    const [, name, why, agreed, ...more] = given, here = `packages/${name}`;
    if (more.length) stop('--ahead takes a name, why, and who agreed. Put each into quotes');
    if (!plain(name) || !copied.has(name)) stop(`there is no copied package ${name}`);
    if (!line(why, 20)) stop('say why it can\'t wait, in a sentence on one line');
    if (!line(agreed, 8)) stop('say who agreed, and when, on one line');
    if (git(root, 'diff', '--name-only', '--', here) || git(root, 'ls-files', '--others', '--exclude-standard', '--', here)) stop(`${here} has changes that aren't staged: git add ${here}`);
    if (git(root, 'ls-files', '-s', '-z', '--', here).split('\0').some((l) => l && !/^100(644|755) /.test(l))) stop(`${here} holds a link or another repo`);
    const is = git(root, 'write-tree', `--prefix=${here}/`);
    if (is === copied.get(name)) stop(`${here} is what was copied`);
    write('ahead.json', ahead.set(name, { from: copied.get(name), is, why, agreed }));
    console.log(`${name}: ahead of its home, ${is.slice(0, 12)}`);
    return;
  }
  const taken = given[0] === '--taken' ? given.splice(0, 2)[1] ?? '' : null, [from, ...some] = given;
  if (given.some((a) => a.startsWith('--'))) stop('--ahead or --taken comes first, and only one of them');
  if (!from || !fs.existsSync(path.join(from, 'engine'))) stop('say where the engine is: node tools/copy-packages.mjs CHECKOUT [NAME...]');
  const names = some.length ? [...new Set(some)] : [...copied.keys()];
  if (taken !== null && !(ahead.has(taken) && names.includes(taken))) stop(`${taken || 'no name'} behind --taken: it has to be in packages/ahead.json, and among what is copied now`);
  // first a look at all of them
  const plan = names.map((name) => {
    const there = `engine/${name}`, here = `packages/${name}`;
    if (!plain(name) || !fs.existsSync(path.join(from, there, 'package.blood'))) stop(`there is no package ${name} in ${there}`);
    if (git(from, 'status', '--porcelain', '--', there)) stop(`${there} has changes that aren't committed. Commit them there first`);
    if (git(root, 'status', '--porcelain', '--', here)) stop(`${here} has changes here. Look at them first: git status ${here}`);
    if (!copied.has(name) && fs.existsSync(path.join(root, here))) stop(`${here} is there already and isn't a copy`);
    const tree = git(from, 'rev-parse', `HEAD:${there}`);
    if (ahead.has(name) && taken !== name && tree !== ahead.get(name).is) stop(`${here} is ahead of its home: ${ahead.get(name).why} A copy would undo that. If its home has it now in its own way: --taken ${name}`);
    const files = git(from, 'ls-tree', '-r', '-z', tree).split('\0').filter(Boolean).map((l) => { const [, mode, blob, f] = /^(\d+) \w+ (\w+)\t([\s\S]*)$/.exec(l); if (mode !== '100644' && mode !== '100755') stop(`${there}/${f} is a link or another repo`); return { mode, blob, f }; });
    return { name, here, tree, files };
  });
  try {
    for (const { name, here, tree, files } of plan) {
      fs.rmSync(path.join(root, here), { recursive: true, force: true });
      for (const { mode, blob, f } of files) {
        const to = path.join(root, here, f);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.writeFileSync(to, execFileSync('git', ['-C', from, 'cat-file', 'blob', blob], { maxBuffer: 1 << 28 }), { mode: mode === '100755' ? 0o755 : 0o644 });
      }
      git(root, 'add', '-A', '--', here);
      const got = git(root, 'write-tree', `--prefix=${here}/`);
      if (got !== tree) throw Error(`the copy of ${name} isn't what it was there (${got}, not ${tree})`);
      copied.set(name, tree);
      ahead.delete(name);
      console.log(`${name}: ${tree.slice(0, 12)}`);
    }
    write('copied.json', copied);
    write('ahead.json', ahead);
  } catch (e) { stop(`it stopped halfway: ${e.message.split('\n')[0]}. To have it as before: git restore --staged --worktree --source=HEAD -- ${plan.map((p) => p.here).join(' ')}`); }
}
main(process.argv.slice(2));
