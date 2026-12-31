#!/usr/bin/env node
// Runs only those tests of `orc` that open a file you changed. For the way there: before a release the whole round runs as ever.
// Usage: node tools/test-touched.mjs [BASE] [--list]       what differs from BASE (origin/next), and what isn't committed yet. --list only says which
//        node tools/test-touched.mjs --record [TEST...]     writes tools/touched.json anew: every test in a copy of its own, two at a time (Linux, with
//                                                           inotifywait and git; about 25 minutes). With names only those: after a new test, its own
// touched.json holds what each test really opened, also through `orc` and Blood. Packages are tested by tools/test-packages.mjs: Blood knows itself
// what a change reaches. Exit code: 0 all right, 1 a test failed, 2 nothing was tested.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.join(import.meta.dirname, '..'), LIST = path.join(root, 'tools/touched.json'), TESTS = 'cli/tests/';
const testFile = (name) => `${TESTS}${name}.test.mjs`;

/**
 * `changed`: paths. `list`: { files, tests: { NAME: { files: [number], folders } } }. `there`: the names of all tests there are.
 * `imports`: NAME to what it imports today, for a test may have got a new one since the list was written.
 * Gives { NAME: why }.
 */
export function reached({ changed, list, there, imports = {} }) {
  const number = new Map(list.files.map((f, i) => [f, i])), why = {};
  for (const name of there) {
    const its = list.tests[name];
    if (!its) { why[name] = 'isn’t in the list yet'; continue; }
    const opened = new Set(its.files), folders = new Set(its.folders), now = new Set(imports[name]);
    const found = changed.find((f) => {
      if (f === testFile(name) || now.has(f)) return true;
      if (number.has(f)) return opened.has(number.get(f));
      return folders.has(folderOf(f, list.files));
    });
    if (found) why[name] = found;
  }
  return why;
}

/** Where a new file is found: whoever looks through its folder may find it. In a new folder, through the one above. */
function folderOf(f, known) {
  let d = path.posix.dirname(f);
  while (d !== '.' && !known.some((o) => o.startsWith(`${d}/`))) d = path.posix.dirname(d);
  return d;
}

/** The tests of an older list by the numbers of today's `files`. A file that is new since then counts as opened by whoever looks through its folder. */
export function carried(old, files) {
  const number = new Map(files.map((f, i) => [f, i])), before = new Set(old.files), all = {};
  const added = files.filter((f) => !before.has(f)).map((f) => [number.get(f), folderOf(f, old.files)]);
  for (const [name, t] of Object.entries(old.tests)) {
    const folders = new Set(t.folders), its = [...t.files.map((i) => number.get(old.files[i])).filter((i) => i !== undefined), ...added.filter(([, d]) => folders.has(d)).map(([i]) => i)];
    all[name] = { files: its.sort((a, b) => a - b), folders: t.folders };
  }
  return all;
}

/** All that a file imports by a relative path, and what that imports. */
export function importsOf(file, at = root) {
  const all = new Set(), look = (f) => {
    if (all.has(f)) return;
    all.add(f);
    let text; try { text = fs.readFileSync(path.join(at, f), 'utf8'); } catch { return; }
    if (/\.m?js$/.test(f)) for (const [, to] of text.matchAll(/(?:\bfrom|\bimport\(?)\s*['"](\.[^'"]+)['"]/g)) look(path.posix.join(path.posix.dirname(f), to));
  };
  look(file);
  return all;
}

const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
const stop = (what) => { console.error(`test-touched: ${what}`); process.exit(2); };
const names = () => fs.readdirSync(path.join(root, TESTS)).filter((f) => f.endsWith('.test.mjs')).map((f) => f.slice(0, -'.test.mjs'.length)).sort();

async function record(some) {
  if (spawnSync('inotifywait', ['--help']).error) stop('there is no inotifywait here. It is in the package inotify-tools');
  if (git('status', '--porcelain').some((l) => !l.endsWith(' tools/touched.json'))) stop('commit first: the copies are made of the last commit');
  const files = git('ls-files'), number = new Map(files.map((f, i) => [f, i])), queue = [...some], bad = [];
  let old; try { old = JSON.parse(fs.readFileSync(LIST, 'utf8')); } catch { old = { files: [], tests: {} }; }
  const got = Object.fromEntries(Object.entries(carried(old, files)).filter(([name]) => names().includes(name)));
  const row = (v) => JSON.stringify(v), write = () => fs.writeFileSync(LIST, `{\n"files": [\n${files.map(row).join(',\n')}\n],\n"tests": {\n${Object.keys(got).sort().map((n) => `${row(n)}: ${row(got[n])}`).join(',\n')}\n}\n}\n`);
  const one = async (name) => {
    // hidden, for whoever searches through all of /tmp just then opens files, too, and most searches leave hidden folders out
    const at = fs.mkdtempSync(path.join(os.tmpdir(), '.orc-touched-')), copy = path.join(at, 'orc'), log = path.join(at, 'opened');
    try {
      execFileSync('git', ['clone', '-q', '--shared', root, copy]);
      // In a folder this new Git reads every file again when `orc` asks it for changes. So they get an older date, and Git takes note of it.
      for (const f of files) fs.lutimesSync(path.join(copy, f), 1e9, 1e9);
      execFileSync('git', ['update-index', '-q', '--refresh'], { cwd: copy });
      const watch = spawn('inotifywait', ['-m', '-r', '-e', 'open', '--format', '%w%f', '--exclude', '/\\.git/', '-o', log, copy], { stdio: ['ignore', 'ignore', 'pipe'] });
      let said = '';
      await new Promise((done, fail) => { watch.stderr.on('data', (d) => { said += d; if (said.includes('established')) done(); }); watch.on('close', () => fail(Error(`inotifywait: ${said}`))); });
      const from = performance.now(), out = [];
      const code = await new Promise((done) => { const c = spawn(process.execPath, ['--test', testFile(name)], { cwd: copy, stdio: ['ignore', 'pipe', 'pipe'] }); for (const s of [c.stdout, c.stderr]) s.on('data', (d) => out.push(d)); c.on('close', done); });
      await new Promise((done) => { setTimeout(done, 500); });
      watch.removeAllListeners('close');
      watch.kill();
      const text = Buffer.concat(out).toString(), skipped = Number(/^. skipped (\d+)$/m.exec(text)?.[1] ?? 0);
      if (code || /overflow/i.test(said)) { bad.push(`${name}: ${code ? `it fails\n${text.slice(-1500)}` : 'more was opened at once than could be noted'}`); return; }
      const opened = new Set(), folders = new Set();
      for (const l of new Set(fs.readFileSync(log, 'utf8').split('\n'))) { const f = path.relative(copy, l); if (number.has(f)) opened.add(number.get(f)); else if (f && l.endsWith('/')) folders.add(f); }
      const mine = [...folders].filter((d) => files.some((f) => f.startsWith(`${d}/`)));
      got[name] = { files: [...opened].sort((a, b) => a - b), folders: mine.sort() };
      write();
      console.log(`${name}: ${opened.size} of ${files.length} files, ${((performance.now() - from) / 1000).toFixed(1)} s${skipped ? `, ${skipped} skipped: what they open is missing here` : ''}`);
    } finally { fs.rmSync(at, { recursive: true, force: true }); }
  };
  await Promise.all([0, 1].map(async () => { while (queue.length) await one(queue.shift()); }));
  if (bad.length) stop(`of these the list stays as it was\n${bad.join('\n')}`);
}

function run(base, only) {
  let list; try { list = JSON.parse(fs.readFileSync(LIST, 'utf8')); } catch { stop('there is no list. Write it with --record'); }
  let from; try { [from] = git('merge-base', base, 'HEAD'); } catch { stop(`git doesn’t know ${base}. Name what your change is to be compared with`); }
  const changed = [...new Set([...git('diff', '--name-only', '--no-renames', from), ...git('ls-files', '--others', '--exclude-standard')])].filter((f) => f !== 'tools/touched.json');
  if (!changed.length) stop(`nothing differs from ${base}`);
  const there = names(), why = reached({ changed, list, there, imports: Object.fromEntries(there.map((n) => [n, importsOf(testFile(n))])) }), mine = Object.keys(why);
  console.log(`${changed.length} changed files, ${mine.length} of ${there.length} tests:`);
  for (const n of mine) console.log(`  ${n}  (${why[n]})`);
  const packages = changed.some((f) => /\.(blood|wgsl)$/.test(f));
  if (packages) console.log('  and the packages: Blood runs of them what the change reaches');
  if (only || (!mine.length && !packages)) return 0;
  const codes = [];
  if (packages) codes.push(spawnSync(process.execPath, [path.join(root, 'tools/test-packages.mjs')], { stdio: 'inherit' }).status);
  if (mine.length) codes.push(spawnSync(process.execPath, [path.join(root, 'tools/test-cli.mjs'), ...mine.map((n) => path.join(root, testFile(n)))], { stdio: 'inherit' }).status);
  return codes.every((c) => c === 0) ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2), plain = args.filter((a) => !a.startsWith('--')), odd = args.find((a) => a.startsWith('--') && !['--list', '--record'].includes(a));
  if (odd) stop(`there is no ${odd}`);
  if (args.includes('--record')) {
    const none = plain.find((n) => !names().includes(n));
    if (none) stop(`there is no test ${none}`);
    await record(plain.length ? plain : names());
  } else process.exitCode = run(plain[0] ?? 'origin/next', args.includes('--list'));
}
