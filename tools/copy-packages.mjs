#!/usr/bin/env node
// Brings engine packages here from the game they are made in. Until the switch that game is their home: they are
// changed there and only copied here, so nobody edits packages/ by hand (tools/check-copied.mjs).
// Usage: node tools/copy-packages.mjs CHECKOUT [NAME...]    from CHECKOUT/engine/NAME; without names all that are here
//        node tools/copy-packages.mjs --ahead NAME WHY WHO    a change here that can't wait for the package's home, already staged (git add). WHO: who agreed, and when
//        node tools/copy-packages.mjs --taken NAME CHECKOUT [NAME...]    its home has that change now, too, maybe written in another way
// It takes what is committed there and nothing else, stages the copy, and commits nothing: look, test, commit.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..'), list = path.join(root, 'packages/copied.json'), early = path.join(root, 'packages/ahead.json'), given = process.argv.slice(2), taken = given[0] === '--taken' ? given.splice(0, 2)[1] : null, [from, ...names] = given;
const stop = (why) => { console.error(`copy-packages: ${why}`); process.exit(1); };
const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd();
const written = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {});
const write = (file, all) => { if (Object.keys(all).length) fs.writeFileSync(file, `${JSON.stringify(Object.fromEntries(Object.entries(all).sort(([a], [b]) => (a < b ? -1 : 1))), null, 2)}\n`); else fs.rmSync(file, { force: true }); git(root, 'add', '-A', '--', 'packages'); };
if (from === '--ahead') {
  const [name, why = '', agreed = ''] = names, copied = written(list)[name], here = `packages/${name}`;
  if (!copied) stop(`there is no copied package ${name}`);
  if (why.length < 20) stop('say why it can\'t wait, in a sentence');
  if (agreed.length < 8) stop('say who agreed, and when');
  if (git(root, 'diff', '--name-only', '--', here) || git(root, 'ls-files', '--others', '--exclude-standard', '--', here)) stop(`${here} has changes that aren't staged: git add ${here}`);
  const is = git(root, 'write-tree', `--prefix=${here}/`);
  if (is === copied) stop(`${here} is what was copied`);
  write(early, { ...written(early), [name]: { from: copied, is, why, agreed } });
  console.log(`${name}: ahead of its home, ${is.slice(0, 12)}`);
  process.exit(0);
}
if (!from || !fs.existsSync(path.join(from, 'engine'))) stop('say where the engine is: node tools/copy-packages.mjs CHECKOUT [NAME...]');
const copied = written(list), ahead = written(early);
for (const name of names.length ? names : Object.keys(copied)) {
  const there = `engine/${name}`, here = `packages/${name}`;
  if (!/^[a-z][a-z0-9_]*$/.test(name) || !fs.existsSync(path.join(from, there, 'package.blood'))) stop(`there is no package ${name} in ${there}`);
  if (git(from, 'status', '--porcelain', '--', there)) stop(`${there} has changes that aren't committed. Commit them there first`);
  if (git(root, 'status', '--porcelain', '--', here)) stop(`${here} has changes here. Look at them first: git status ${here}`);
  if (ahead[name] && taken !== name && git(from, 'rev-parse', `HEAD:${there}`) !== ahead[name].is) stop(`${here} is ahead of its home: ${ahead[name].why} A copy would undo that. If its home has it now in its own way: --taken ${name}`);
  if (!copied[name] && fs.existsSync(path.join(root, here))) stop(`${here} is there already and isn't a copy`);
  fs.rmSync(path.join(root, here), { recursive: true, force: true });
  for (const line of git(from, 'ls-tree', '-r', '-z', `HEAD:${there}`).split('\0').filter(Boolean)) {
    const [, mode, blob, file] = /^(\d+) \w+ (\w+)\t([\s\S]*)$/.exec(line), to = path.join(root, here, file);
    if (mode !== '100644' && mode !== '100755') stop(`${there}/${file} is a link or another repo`);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, execFileSync('git', ['-C', from, 'cat-file', 'blob', blob], { maxBuffer: 1 << 28 }), { mode: mode === '100755' ? 0o755 : 0o644 });
  }
  git(root, 'add', '-A', '--', here);
  copied[name] = git(from, 'rev-parse', `HEAD:${there}`);
  const got = git(root, 'write-tree', `--prefix=${here}/`);
  if (got !== copied[name]) stop(`the copy of ${name} isn't what it was there (${got}, not ${copied[name]})`);
  delete ahead[name];
  console.log(`${name}: ${copied[name].slice(0, 12)}`);
}
write(early, ahead);
write(list, copied);
