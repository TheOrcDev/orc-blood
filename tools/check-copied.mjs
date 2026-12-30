#!/usr/bin/env node
// Whether every package in packages/ is what tools/copy-packages.mjs brought. Git gives a folder with the same files
// the same number in every repo, and packages/copied.json holds that number from where the package came.
// Usage: node tools/check-copied.mjs [--staged | --push]     of HEAD; of the next commit; or of every commit that Git says
//                                                            on standard input it is about to push (.githooks)
// Whoever changes a package and its number by hand gets past this. A review sees it: only the script writes both.
// A change that can't wait for the package's home is told openly in packages/ahead.json: which package, from which copy on, what it is
// now to the last byte, why, and who agreed (copy-packages.mjs --ahead writes it). Every round names it here, and the next copy doesn't undo
// it by accident. Nothing else gets through by it: not one byte more in that package, and nothing in another.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/** What lies beside the packages: the number of each copy, and those that are ahead of their home. */
export const LISTS = ['copied.json', 'ahead.json'];
export const form = (all) => `${JSON.stringify(Object.fromEntries([...all].sort(([a], [b]) => (a < b ? -1 : 1))), null, 2)}\n`;
/** Such a list as a Map, or null unless it is written to the letter as here: then no name can stand in it twice, or be hidden otherwise. `empty`: it may name nothing. */
export function inForm(text, empty = false) {
  try { const all = JSON.parse(text); if (!all || typeof all !== 'object' || Array.isArray(all)) return null; if (!Object.keys(all).length) return empty ? new Map() : null; const list = new Map(Object.entries(all)); return form(list) === text ? list : null; } catch { return null; }
}
/** One line of text that says something, and nothing that can't be seen. */
export const line = (text, least) => typeof text === 'string' && text.trim().length >= least && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(text);
/** Whether an entry of ahead.json says all it has to, and nothing else. */
export const says = (a) => !!a && typeof a === 'object' && Object.keys(a).join() === 'from,is,why,agreed' && [a.from, a.is].every((x) => /^[0-9a-f]{40,64}$/.test(x)) && line(a.why, 20) && line(a.agreed, 8);

function main() {
  // It throws when Git can't answer, and then nothing is said to be right.
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
  process.chdir(git('rev-parse', '--show-toplevel').trim());
  let bad = 0, many = 0, behind = 0;
  const ahead = new Map();      // of all that was looked at, for the last line
  const say = (text) => { bad += 1; console.error(`FAIL ${text}`); };
  const lines = (...a) => git('ls-tree', '-z', ...a).split('\0').filter(Boolean).map((l) => { const [, mode, type, id, name] = /^(\d+) (\w+) (\w+)\t([\s\S]*)$/.exec(l); return { mode, type, id, name }; });
  // `at`: a commit, or '' for what is staged.
  function check(at) {
    const tree = at || git('write-tree').trim(), where = at === '' || at === 'HEAD' ? '' : `${at.slice(0, 8)} `, got = new Map(), lists = new Map(), told = new Map();
    for (const { mode, type, id, name: whole } of lines(tree, 'packages/')) {
      const name = whole.slice('packages/'.length);
      if (type === 'tree') got.set(name, id);
      else if (!LISTS.includes(name)) say(`${where}packages/${name} lies beside the packages. Only tools/copy-packages.mjs writes here`);
      else if (type !== 'blob' || mode !== '100644') say(`${where}packages/${name} is no plain file`);
      else lists.set(name, git('cat-file', 'blob', id));
    }
    const [copied, early] = LISTS.map((name) => {
      if (!lists.has(name)) return new Map();
      const all = inForm(lists.get(name), name === 'copied.json');
      if (!all) say(`${where}packages/${name} isn't written as tools/copy-packages.mjs writes it`);
      return all ?? new Map();
    });
    for (const name of got.keys()) if (!copied.has(name)) say(`${where}packages/${name} isn't in packages/copied.json. Packages come here with tools/copy-packages.mjs; a new one of ours belongs in another folder, such as kit/`);
    for (const [name, a] of early) {
      if (!copied.has(name)) say(`${where}packages/ahead.json names ${name}, and there is no such copy`);
      else if (got.get(name) === copied.get(name)) say(`${where}packages/${name} is what was copied again. Take its entry out of packages/ahead.json`);
      else if (!says(a)) say(`${where}packages/ahead.json has to say of ${name}: from, is, why and agreed (who, and when), each in one line of text, and nothing else`);
      else if (a.from !== copied.get(name) || a.is !== got.get(name)) continue;
      else if (lines('-r', tree, `packages/${name}/`).some((f) => f.type !== 'blob' || !/^100(644|755)$/.test(f.mode))) say(`${where}packages/${name} holds a link or another repo`);
      else told.set(name, `${a.why} (${a.agreed})`);
    }
    for (const [name, want] of copied) if (got.get(name) !== want && !told.has(name)) say(`${where}packages/${name} isn't what was copied. It is changed in the game it comes from, not here. Take your change back (git checkout origin/main -- packages/${name}) and ask the engine's thread for it`);
    many = copied.size;
    behind = told.size;
    for (const [name, why] of told) ahead.set(`${name} is ahead of its home: ${why}`, true);
  }
  if (process.argv.includes('--push')) {
    // every commit that isn't at the other end yet: what was in one stays in the history, also when the next one took it back
    const seen = new Set();
    for (const l of fs.readFileSync(0, 'utf8').split('\n').filter(Boolean)) {
      const end = l.split(' ')[1];
      if (!/^[0-9a-f]{40,64}$/.test(end ?? '') || /^0+$/.test(end)) continue;      // a branch that is taken away
      const type = git('cat-file', '-t', `${end}^{}`).trim();
      if (type !== 'commit') continue;
      const tip = git('rev-parse', `${end}^{commit}`).trim();
      for (const c of [...git('rev-list', '--reverse', tip, '--not', '--remotes').split('\n').filter(Boolean), tip]) if (!seen.has(c)) { seen.add(c); check(c); }
    }
  } else check(process.argv.includes('--staged') ? '' : 'HEAD');
  if (bad) process.exit(1);
  console.log(`check-copied: ${many - behind} packages as they were copied${[...ahead.keys()].map((a) => `; ${a}`).join('')}`);
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
