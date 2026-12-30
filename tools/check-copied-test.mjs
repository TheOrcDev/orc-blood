#!/usr/bin/env node
// The copy script and the check against hand edits, in two throwaway repos. Usage: node tools/check-copied-test.mjs
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'copied-test-')), game = path.join(base, 'game'), ours = path.join(base, 'ours');
const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'a', GIT_COMMITTER_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@example.com', GIT_COMMITTER_EMAIL: 'a@example.com' };
for (const k of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE']) delete env[k];
const run = (dir, cmd, ...a) => spawnSync(cmd, a, { cwd: dir, env, encoding: 'utf8' }), git = (dir, ...a) => { const r = run(dir, 'git', ...a); if (r.status) throw Error(r.stderr); return r.stdout.trim(); };
const put = (dir, name, text) => { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); };
const all = (dir, m) => { git(dir, 'add', '-A'); git(dir, 'commit', '-qm', m); };
let bad = 0, many = 0;
const want = (name, r, code, text = '') => { many += 1; const said = r.stdout + r.stderr, ok = r.status === code && said.includes(text); if (!ok) bad += 1; console.log(ok ? `ok   ${name}` : `FAIL ${name}: exit ${r.status}, wanted ${code} with "${text}"\n${said}`); };
try {
  for (const d of [game, ours]) { fs.mkdirSync(d); git(d, 'init', '-q', '-b', 'main'); }
  put(game, 'engine/a/package.blood', 'a'); put(game, 'engine/a/deep/x.blood', 'x'); put(game, 'engine/b/package.blood', 'b'); all(game, 'one');
  for (const f of ['copy-packages.mjs', 'check-copied.mjs']) put(ours, `tools/${f}`, fs.readFileSync(path.join(import.meta.dirname, f)));
  all(ours, 'one');
  const copy = (...a) => run(ours, 'node', 'tools/copy-packages.mjs', game, ...a), check = (...a) => run(ours, 'node', 'tools/check-copied.mjs', ...a);
  // One change, looked at before the commit and after it, and then taken back.
  const change = (name, make, text) => { make(); git(ours, 'add', '-A'); want(`${name}, before the commit`, check('--staged'), 1, text); git(ours, 'commit', '-qm', 'x'); want(`${name}, after it`, check(), 1, text); git(ours, 'reset', '-q', '--hard', 'HEAD~'); };
  want('nothing here yet', check(), 0, '0 packages');
  want('a package that isn\'t there', copy('c'), 1, 'no package c');
  want('copying one', copy('a'), 0, 'a: '); want('it is what it was, before the commit', check('--staged'), 0, '1 packages'); all(ours, 'a'); want('and after it', check(), 0, '1 packages');
  change('a line by hand', () => put(ours, 'packages/a/deep/x.blood', 'y'), 'packages/a isn\'t what was copied');
  change('a file more', () => put(ours, 'packages/a/z.blood', 'z'), 'packages/a isn\'t what was copied');
  change('a file less', () => fs.rmSync(path.join(ours, 'packages/a/deep/x.blood')), 'packages/a isn\'t what was copied');
  change('a file that may be run', () => { fs.chmodSync(path.join(ours, 'packages/a/package.blood'), 0o755); git(ours, 'update-index', '--chmod=+x', 'packages/a/package.blood'); }, 'packages/a isn\'t what was copied');
  change('a file beside the packages', () => put(ours, 'packages/hack.blood', 'h'), 'packages/hack.blood lies beside');
  change('the whole package gone', () => fs.rmSync(path.join(ours, 'packages/a'), { recursive: true }), 'packages/a isn\'t what was copied');
  change('a package of our own among them', () => put(ours, 'packages/new/package.blood', 'n'), 'packages/new isn\'t in');
  put(game, 'engine/a/deep/x.blood', 'x2'); want('changes there that aren\'t committed', copy(), 1, 'aren\'t committed'); fs.rmSync(path.join(game, 'engine/a/deep/x.blood')); put(game, 'engine/a/new.blood', 'n'); all(game, 'two');
  put(ours, 'packages/a/deep/x.blood', 'mine'); want('changes here', copy(), 1, 'has changes here'); git(ours, 'checkout', '-q', '.');
  want('copying again', copy(), 0, 'a: '); want('it is the new one', check('--staged'), 0, '1 packages');
  want('and has exactly its files', { status: 0, stdout: fs.readdirSync(path.join(ours, 'packages/a')).sort().join(' '), stderr: '' }, 0, 'new.blood package.blood');
  all(ours, 'two');
  want('a second package', copy('b'), 0, 'b: '); all(ours, 'b');
  // a change that can't wait for the package's home
  const early = (...a) => run(ours, 'node', 'tools/copy-packages.mjs', '--ahead', ...a), WHY = 'A decoder that nothing reaches is left out.', WHO = 'the owner, 1 May', list = path.join(ours, 'packages/ahead.json');
  const form = (all) => `${JSON.stringify(all, null, 2)}\n`, entry = (more) => put(ours, 'packages/ahead.json', form({ a: { ...JSON.parse(fs.readFileSync(list)).a, ...more } })), HAND = "packages/a isn't what was copied";
  want('ahead without a change', early('a', WHY, WHO), 1, 'is what was copied');
  put(ours, 'packages/a/new.blood', 'better'); want('ahead with a change that isn\'t staged', early('a', WHY, WHO), 1, 'aren\'t staged'); git(ours, 'add', '-A');
  want('ahead without a reason', early('a', 'faster', WHO), 1, 'say why'); want('ahead without anybody who agreed', early('a', WHY), 1, 'who agreed'); want('ahead of a package that isn\'t there', early('c', WHY, WHO), 1, 'no copied package');
  want('staged but not told', check('--staged'), 1, HAND);
  want('ahead', early('a', WHY, WHO), 0, 'ahead of its home'); want('it is told before the commit', check('--staged'), 0, `1 packages as they were copied; a is ahead of its home: ${WHY} (${WHO})`); all(ours, 'ahead'); want('and after it', check(), 0, WHY);
  want('and when it is pushed', spawnSync('node', ['tools/check-copied.mjs', '--push'], { cwd: ours, env, encoding: 'utf8', input: `refs/heads/main ${git(ours, 'rev-parse', 'HEAD')} refs/heads/main 0\n` }), 0, WHY);
  change('one byte more than was told', () => put(ours, 'packages/a/new.blood', 'better!'), HAND);
  change('a file more than was told', () => put(ours, 'packages/a/more.blood', 'm'), HAND);
  change('a file of it that may be run', () => git(ours, 'update-index', '--chmod=+x', 'packages/a/package.blood') || fs.chmodSync(path.join(ours, 'packages/a/package.blood'), 0o755), HAND);
  change('another package, which has no entry', () => put(ours, 'packages/b/package.blood', 'mine'), "packages/b isn't what was copied");
  change('its entry gone', () => fs.rmSync(list), HAND);
  for (const [name, more] of [['no reason', { why: '' }], ['nobody who agreed', { agreed: '' }], ['a field more', { all: true }], ['a reason that is no text', { why: 5 }], ['a reason of blanks', { why: ' '.repeat(30) }], ['blanks for who agreed', { agreed: ' '.repeat(12) }], ['a reason on two lines', { why: `${WHY}\nFAIL nothing` }], ['a sign that can\'t be seen', { agreed: 'the owner\u202e, 1 May' }], ['only the start of a number', { is: 'abcdef123456' }]]) change(`an entry with ${name}`, () => entry(more), 'has to say of a');
  for (const [name, more] of [['another state', { is: '0'.repeat(40) }], ['another copy', { from: '0'.repeat(40) }]]) change(`an entry for ${name}`, () => entry(more), HAND);
  change('an entry for a package that isn\'t there', () => put(ours, 'packages/ahead.json', form({ ...JSON.parse(fs.readFileSync(list)), c: JSON.parse(fs.readFileSync(list)).a })), 'names c');
  const good = fs.readFileSync(list, 'utf8'), UNLIKE = "ahead.json isn't written as";
  for (const [name, text] of [['half a bracket', '{'], ['a row', '[]'], ['null', 'null'], ['a word', '"a"'], ['nothing', ''], ['a blank', ' \n'], ['no names', '{}\n'], ['much that is no list', 'x'.repeat(3e6)], ['a name twice', good.replace('{\n', `{\n  "a": ${JSON.stringify(JSON.parse(good).a)},\n`)], ['its names in one line', JSON.stringify(JSON.parse(good))]]) change(`a list that holds ${name}`, () => put(ours, 'packages/ahead.json', text), UNLIKE);
  for (const name of ['copied.json', 'ahead.json']) {
    change(`${name} as a link`, () => { const f = path.join(ours, 'packages', name), text = fs.readFileSync(f); fs.rmSync(f); put(ours, 'kept.json', text); fs.symlinkSync('../kept.json', f); }, `${name} is no plain file`);
    change(`${name} that may be run`, () => { fs.chmodSync(path.join(ours, 'packages', name), 0o755); git(ours, 'update-index', '--chmod=+x', `packages/${name}`); }, `${name} is no plain file`);
  }
  // another repo in the place of the list: `git add -A` would take it out again, so it is put into the index by itself
  fs.rmSync(list); git(ours, 'rm', '-q', '--cached', 'packages/ahead.json'); git(ours, 'update-index', '--add', '--cacheinfo', `160000,${git(ours, 'rev-parse', 'HEAD')},packages/ahead.json`); want('another repo as the list', check('--staged'), 1, 'ahead.json is no plain file'); git(ours, 'reset', '-q', '--hard');
  // names that every object of JavaScript knows
  for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) change(`a package called ${name}`, () => put(ours, `packages/${name}/evil.blood`, 'e'), `packages/${name} isn't in`);
  for (const name of ['toString', '__proto__', '../a', 'A']) want(`ahead of ${name}`, early(name, WHY, WHO), 1, 'no copied package');
  // what was in a commit stays in the history
  const push = (...ends) => spawnSync('node', ['tools/check-copied.mjs', '--push'], { cwd: ours, env, encoding: 'utf8', input: ends.map((e) => `refs/heads/x ${e} refs/heads/x 0\n`).join('') }), tip = git(ours, 'rev-parse', 'HEAD');
  put(ours, 'packages/b/package.blood', 'mine'); all(ours, 'bad'); const middle = git(ours, 'rev-parse', 'HEAD'); put(ours, 'packages/b/package.blood', 'b'); all(ours, 'and back'); want('it is fine at the end', check(), 0); want('but not on the way there', push(git(ours, 'rev-parse', 'HEAD')), 1, `${middle.slice(0, 8)} packages/b isn't what was copied`);
  git(ours, 'reset', '-q', '--hard', tip); want('two ends, and only the first is ahead', push(tip, git(ours, 'rev-parse', 'HEAD~')), 0, WHY); want('a branch that is taken away', push('0'.repeat(40)), 0); want('an end that Git doesn\'t know', push('1'.repeat(40)), 1);
  // the list alone is staged with it, and nothing that lies around in another package
  put(ours, 'packages/a/new.blood', 'best'); git(ours, 'add', 'packages/a'); put(ours, 'packages/b/package.blood', 'under way'); want('ahead anew, while another package is being worked on', early('a', WHY, WHO), 0, 'ahead of its home'); want('that one isn\'t staged by it', { status: 0, stdout: git(ours, 'diff', '--name-only'), stderr: '' }, 0, 'packages/b/package.blood'); git(ours, 'reset', '-q', '--hard');
  fs.rmSync(path.join(ours, 'packages/a/new.blood')); fs.symlinkSync('package.blood', path.join(ours, 'packages/a/new.blood')); git(ours, 'add', '-A'); want('ahead with a link in it', early('a', WHY, WHO), 1, 'holds a link');
  entry({ is: git(ours, 'write-tree', '--prefix=packages/a/') }); git(ours, 'add', '-A'); want('and with its entry by hand', check('--staged'), 1, 'holds a link'); git(ours, 'reset', '-q', '--hard');
  change('the change taken back, its entry not', () => put(ours, 'packages/a/new.blood', 'n'), 'is what was copied again');
  put(game, 'engine/a/other.blood', 'o'); all(game, 'three');
  want('the next copy doesn\'t undo it', copy('a'), 1, 'is ahead of its home'); want('nor does a copy of all', copy(), 1, 'is ahead of its home'); want('and nothing was touched', { status: git(ours, 'status', '--porcelain') ? 1 : 0, stdout: git(ours, 'status', '--porcelain'), stderr: '' }, 0);
  const takes = (...a) => run(ours, 'node', 'tools/copy-packages.mjs', ...a);
  for (const [name, a] of [['taken, a name that isn\'t ahead', ['--taken', 'b', game]], ['taken, a name that isn\'t there', ['--taken', 'aa', game]], ['taken, but not copied now', ['--taken', 'a', game, 'b']]]) want(name, takes(...a), 1, 'behind --taken');
  want('taken, and nothing behind it', takes('--taken'), 1, 'say where the engine is');
  want('both at once', takes('--taken', 'a', '--ahead', 'a', WHY, WHO), 1, 'only one of them'); want('both at once, the other way', takes('--ahead', 'a', WHY, WHO, '--taken'), 1, 'takes a name, why, and who');
  // one of several can't be copied: then none is
  put(game, 'engine/b/more.blood', 'm'); fs.symlinkSync('x.blood', path.join(game, 'engine/a/link.blood')); all(game, 'a link'); want('a link at its home', takes('--taken', 'a', game, 'b', 'a'), 1, 'is a link or another repo'); want('and the other one wasn\'t begun', { status: git(ours, 'status', '--porcelain') ? 1 : 0, stdout: '', stderr: '' }, 0);
  git(game, 'rm', '-q', 'engine/a/link.blood', 'engine/b/more.blood'); git(game, 'commit', '-qm', 'without it');
  want('a copy of another one goes on', copy('b'), 0, 'b: ');
  want('its home has it in its own way', run(ours, 'node', 'tools/copy-packages.mjs', '--taken', 'a', game, 'a'), 0, 'a: '); want('then it is a copy like the others', check('--staged'), 0, '2 packages as they were copied\n'); want('and nothing is told any more', { status: fs.existsSync(list) ? 1 : 0, stdout: '', stderr: '' }, 0);
  git(ours, 'reset', '-q', '--hard'); fs.rmSync(path.join(game, 'engine/a/other.blood')); put(game, 'engine/a/new.blood', 'better'); all(game, 'taken'); want('its home has the very same', copy('a'), 0, 'a: '); want('and that is a copy, too', check('--staged'), 0, '2 packages as they were copied\n');
} finally { fs.rmSync(base, { recursive: true, force: true }); }
console.log(bad ? `${bad} of ${many} wrong` : `all ${many} right`);
process.exit(bad ? 1 : 0);
