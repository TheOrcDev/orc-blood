// When orc takes a game's last build, and when it builds. Needs what `orc doctor --install` brings, but no browser.
// The tools are links in a folder of its own, so that nothing here writes into the real one.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { WINDOWS, importable, link } from './windows.mjs';

// Asked in another process: once tools.mjs is loaded here, its ORC_HOME stays.
const tools = execFileSync(process.execPath, ['--input-type=module', '-e', `console.log((await import(${importable(path.join(import.meta.dirname, '../lib/tools.mjs'))})).HOME)`], { encoding: 'utf8' }).trim();
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'orc-build-home-')));
after(() => fs.rmSync(home, { recursive: true, force: true }));
for (const f of fs.readdirSync(tools)) if (/^(blood-\d|llvm-|packages$)/.test(f)) link(path.join(tools, f), path.join(home, f));
process.env.ORC_HOME = home;
process.env.ORC_CACHE_GB = 'off';
const { game } = await import('./kit.mjs'), { build, noteOf, sum } = await import('../lib/project.mjs'), { folderOf } = await import('../lib/tools.mjs');
assert.ok(folderOf('blood').startsWith(home), 'these tests must never reach the real folder');

const OTHER = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);      // a module, but no game
const its = game(), wasm = its.file('.orc/game.wasm'), web = its.read('game/web.blood').toString(), note = () => fs.readFileSync(noteOf(its.at), 'utf8');
after(() => its.end());
const good = await build(its.at);
assert.deepEqual(good.problems, []);
/** Whether the next build is made by Blood. Either way the same game must come out. */
async function builds(more) {
  const was = fs.statSync(wasm, { bigint: true, throwIfNoEntry: false })?.ino, r = await build(its.at, more);
  assert.deepEqual(r.problems, []);
  assert.ok(r.bytes.equals(good.bytes) && fs.readFileSync(wasm).equals(good.bytes), 'the same game');
  return fs.statSync(wasm, { bigint: true }).ino !== was;
}

test('the last build is taken only as orc itself left it', async () => {
  assert.equal(await builds(), false, 'nothing changed');
  assert.deepEqual(JSON.parse(note()).wasm, sum(good.bytes));
  const { inputs } = JSON.parse(note());
  // another program there, also with notes beside it such as an earlier orc might have written
  fs.writeFileSync(wasm, OTHER);
  for (const f of ['.orc/game.wasm.from', '.orc/note']) fs.writeFileSync(its.file(f), `${inputs} ${sum(OTHER)}`);
  assert.equal(await builds(), true, 'another program');
  const cut = Buffer.from(good.bytes);
  cut[cut.length - 1] ^= 1;
  fs.writeFileSync(wasm, cut);
  assert.equal(await builds(), true, 'one byte');
  fs.rmSync(wasm);
  assert.equal(await builds(), true, 'none');
  assert.equal(await builds({ anew: true }), true, 'when it is asked for, as orc publish does');
  assert.equal(await builds(), false);
});

test('a note that is none leads to a build', async () => {
  const right = note(), at = noteOf(its.at), other = game();
  try {
    for (const text of ['', 'null', '{}', '{"inputs":1,"wasm":2}', right.slice(0, 50), right + ' '.repeat(300)]) {
      fs.writeFileSync(at, text);
      assert.equal(await builds(), true, JSON.stringify(text.slice(0, 60)));
      assert.equal(note(), right);
    }
    // the note of one folder says nothing of another, even with the same files in it
    assert.notEqual(noteOf(other.at), at);
    fs.mkdirSync(other.file('.orc'), { recursive: true });
    fs.copyFileSync(wasm, other.file('.orc/game.wasm'));
    const was = fs.statSync(other.file('.orc/game.wasm'), { bigint: true }).ino;
    assert.deepEqual((await build(other.at)).problems, []);
    assert.notEqual(fs.statSync(other.file('.orc/game.wasm'), { bigint: true }).ino, was);
  } finally { other.end(); }
});

test('links are never taken for the game', { skip: WINDOWS && 'files can\'t be linked there without a special right' }, async () => {
  const apart = path.join(home, 'apart');
  fs.mkdirSync(apart);
  // the finished file
  fs.renameSync(wasm, path.join(apart, 'game.wasm'));
  fs.symlinkSync(path.join(apart, 'game.wasm'), wasm);
  assert.equal(await builds(), true);
  assert.ok(fs.lstatSync(wasm).isFile());
  // the note
  fs.renameSync(noteOf(its.at), path.join(apart, 'note'));
  fs.symlinkSync(path.join(apart, 'note'), noteOf(its.at));
  assert.equal(await builds(), true);
  // what the game is made of
  for (const f of ['workspace.blood', 'package.lock', 'game/web.blood']) {
    if (!fs.existsSync(its.file(f))) continue;
    fs.renameSync(its.file(f), path.join(apart, 'file'));
    fs.symlinkSync(path.join(apart, 'file'), its.file(f));
    try {
      // Blood itself refuses some of them. Where it doesn't, it has to build each time.
      for (let i = 0; i < 2; i++) {
        const was = fs.statSync(wasm, { bigint: true }).ino, r = await build(its.at);
        if (r.problems.length) assert.match(JSON.stringify(r.problems), /symbolic link/, f);
        else assert.notEqual(fs.statSync(wasm, { bigint: true }).ino, was, f);
      }
    } finally { fs.rmSync(its.file(f)); fs.renameSync(path.join(apart, 'file'), its.file(f)); }
  }
  // the folder itself: nothing is written behind it
  await builds();
  fs.renameSync(its.file('.orc'), path.join(apart, 'orc'));
  fs.symlinkSync(path.join(apart, 'orc'), its.file('.orc'));
  const before = fs.readdirSync(path.join(apart, 'orc')).sort();
  try {
    await assert.rejects(build(its.at), /\.orc is a link/);
    assert.deepEqual(fs.readdirSync(path.join(apart, 'orc')).sort(), before);
  } finally { fs.rmSync(its.file('.orc')); fs.renameSync(path.join(apart, 'orc'), its.file('.orc')); }
});

test('a build that fails is not remembered', async () => {
  await builds();
  const right = note();
  try {
    fs.writeFileSync(its.file('game/web.blood'), `${web}\nthis is no Blood\n`);
    assert.ok((await build(its.at)).problems.length);
    assert.equal(note(), right);
    // it builds, and lacks what every game has
    fs.writeFileSync(its.file('game/web.blood'), web.replace('@export("orc_numbers")', '@export("orc_nombers")'));
    for (let i = 0; i < 2; i++) assert.match(JSON.stringify((await build(its.at)).problems), /orc_numbers/);
    assert.equal(note(), right);
  } finally { fs.writeFileSync(its.file('game/web.blood'), web); }
  assert.equal(await builds(), true);
});

test('other tools or settings build anew, and broken tools are told at once', { skip: WINDOWS && 'the tools are links' }, async () => {
  await builds();
  process.env.BLOOD_JOBS = process.env.BLOOD_JOBS === '1' ? '2' : '1';
  assert.equal(await builds(), true, 'a setting');
  assert.equal(await builds(), false);
  // the same llvm, with one word more in its stamp, and then one that is another version
  const at = folderOf('llvm'), real = fs.realpathSync(at), stamp = JSON.parse(fs.readFileSync(path.join(real, '.orc.json'), 'utf8'));
  fs.rmSync(at);
  fs.mkdirSync(at);
  try {
    for (const f of fs.readdirSync(real)) if (f !== '.orc.json') fs.symlinkSync(path.join(real, f), path.join(at, f));
    fs.writeFileSync(path.join(at, '.orc.json'), JSON.stringify({ ...stamp, note: 'again' }));
    assert.equal(await builds(), true, 'another stamp');
    fs.writeFileSync(path.join(at, '.orc.json'), JSON.stringify({ ...stamp, sha: '0' }));
    await assert.rejects(build(its.at), /is another version/);
  } finally { fs.rmSync(at, { recursive: true }); fs.symlinkSync(real, at); }
});

test('without a place for notes it builds as ever', async () => {
  const notes = path.join(home, 'builds');
  fs.renameSync(notes, `${notes}-aside`);
  fs.writeFileSync(notes, 'a file where the folder should be');
  try { assert.equal(await builds(), true); assert.equal(await builds(), true); } finally { fs.rmSync(notes); fs.renameSync(`${notes}-aside`, notes); }
});
