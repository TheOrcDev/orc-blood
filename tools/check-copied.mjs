#!/usr/bin/env node
// Whether every package in packages/ is what tools/copy-packages.mjs brought. Git gives a folder with the same files
// the same number in every repo, and packages/copied.json holds that number from where the package came.
// Usage: node tools/check-copied.mjs [--staged | --push]     of HEAD; of the next commit; or of every end that Git says
//                                                            on standard input it is about to push (.githooks)
// Whoever changes a package and its number by hand gets past this. A review sees it: only the script writes both.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const maybe = (...a) => { try { return git(...a); } catch { return ''; } };
process.chdir(git('rev-parse', '--show-toplevel'));
let bad = 0, many = 0;
const say = (text) => { bad += 1; console.error(`FAIL ${text}`); };
// `at`: a commit, or '' for what is staged.
function check(at) {
  const tree = at || git('write-tree'), list = maybe('show', `${tree}:packages/copied.json`), copied = list ? JSON.parse(list) : {}, where = at === '' || at === 'HEAD' ? '' : `${at.slice(0, 8)} `, got = new Map();
  for (const l of maybe('ls-tree', '-z', tree, 'packages/').split('\0').filter(Boolean)) {
    const [, type, id, name] = /^\d+ (\w+) (\w+)\tpackages\/([\s\S]*)$/.exec(l);
    if (type === 'tree') got.set(name, id); else if (name !== 'copied.json') say(`${where}packages/${name} lies beside the packages. Only tools/copy-packages.mjs writes here`);
  }
  for (const name of got.keys()) if (!copied[name]) say(`${where}packages/${name} isn't in packages/copied.json. Packages come here with tools/copy-packages.mjs; a new one of ours belongs in another folder, such as kit/`);
  for (const [name, want] of Object.entries(copied)) if (got.get(name) !== want) say(`${where}packages/${name} isn't what was copied. It is changed in the game it comes from, not here. Take your change back (git checkout origin/main -- packages/${name}) and ask the engine's thread for it`);
  many = Object.keys(copied).length;
}
if (process.argv.includes('--push')) {
  for (const l of fs.readFileSync(0, 'utf8').split('\n').filter(Boolean)) { const c = maybe('rev-parse', '-q', '--verify', `${l.split(' ')[1]}^{commit}`); if (c) check(c); }
} else check(process.argv.includes('--staged') ? '' : 'HEAD');
if (bad) process.exit(1);
console.log(`check-copied: ${many} packages as they were copied`);
