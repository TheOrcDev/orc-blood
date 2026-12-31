#!/usr/bin/env node
// What tools/name-gift.mjs takes and what it refuses, with made-up answers of GitHub and a small repo of its own. Usage: node tools/name-gift-test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { cell, commit, gift, LIST, REPO, withLine } from './name-gift.mjs';

const root = path.join(import.meta.dirname, '..'), at = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-gift-')); after(() => fs.rmSync(at, { recursive: true }));
const HASH = 'a'.repeat(40), YES = 'One entry.\r\n\r\n- [x] I made this\r\n- [x] Name me in ORC BLOOD\'s repo as well\r\n';
const file = (words) => { const b = Buffer.from(words); return { type: 'file', encoding: 'base64', size: b.length, content: b.toString('base64').replace(/.{60}/g, '$&\n') }; };
/** GitHub's answers for one good gift, with whatever a case changes in it. */
function hub({ pr = {}, user = {}, entry = {}, files, listed, later } = {}) {
  const words = JSON.stringify({ name: 'Mossy boulder', kind: 'model', maker: 'Some-One', licence: 'CC0-1.0', ...entry }), sum = crypto.createHash('sha256').update(words).digest('hex');
  const changed = files ?? [{ filename: 'things/mossy-boulder/entry.json', status: 'added' }, { filename: 'things/mossy-boulder/boulder.glb', status: 'added' }];
  const says = {
    [`repos/${REPO}/pulls/12`]: { merged: true, merge_commit_sha: HASH, changed_files: changed.length, body: YES, base: { ref: 'main', repo: { full_name: REPO } }, user: { login: 'some-one', id: 4711, type: 'User', ...user }, ...pr },
    [`repos/${REPO}/pulls/12/files?per_page=100`]: changed,
    [`repos/${REPO}/contents/listed.json?ref=main`]: file(JSON.stringify(listed ?? { things: { 'mossy-boulder': { commit: HASH, files: { 'entry.json': sum } } } })),
    [`repos/${REPO}/contents/things/mossy-boulder/entry.json?ref=${HASH}`]: file(later ?? words),
  };
  return (what) => { assert.ok(Object.hasOwn(says, what), `nobody should ask for ${what}`); return says[what]; };
}
const no = (change, why, number = 12) => assert.throws(() => gift(number, hub(change)), why);

test('a gift with a yes becomes one line and the hidden address of the account', () => {
  assert.deepEqual(gift('12', hub()), { id: 'mossy-boulder', login: 'some-one', mail: '4711+some-one@users.noreply.github.com', line: `| [Mossy boulder](https://github.com/${REPO}/tree/main/things/mossy-boulder) | model | [some-one](https://github.com/some-one) | CC0-1.0 |` });
});

test('no yes, no line', () => {
  for (const body of [null, '', YES.replace('[x] Name', '[ ] Name'), 'I say: Name me in ORC BLOOD\'s repo', YES + YES, `${YES}- [ ] Name me in ORC BLOOD's repo\n`]) no({ pr: { body } }, /isn't ticked/);
});

test('only what is merged there, by a person, one new thing at a time', () => {
  for (const pr of [{ merged: false }, { base: { ref: 'other', repo: { full_name: REPO } } }, { base: { ref: 'main', repo: { full_name: 'some-one/blood-resources' } } }, { merge_commit_sha: 'main' }]) no({ pr }, /isn't merged/);
  for (const user of [{ type: 'Bot' }, { login: 'a b' }, { login: '--upload-pack=x' }, { login: 'x\n' }, { login: 'x'.repeat(40) }, { id: '1' }, { id: -1 }, { id: undefined }]) no({ user }, /person's account/);
  no({ pr: { changed_files: 200 } }, /over 100/);
  const added = (f) => ({ filename: f, status: 'added' });
  no({ files: [added('README.md')] }, /exactly one/); no({ files: [added('things/a-b-c/entry.json'), added('things/d-e-f/entry.json')] }, /exactly one/);
  no({ files: [{ filename: 'things/mossy-boulder/entry.json', status: 'modified' }] }, /exactly one/); no({ files: [added('things/../entry.json')] }, /exactly one/);
  for (const n of ['', '0', '1; ls', '../1', '12345678']) no({}, /no number/, n);
});

test('only what was read there, and as it was read', () => {
  no({ listed: { things: {} } }, /isn't in listed/); no({ listed: { things: { 'mossy-boulder': {} } } }, /isn't in listed/); no({ listed: [] }, /isn't in listed/);
  no({ later: '{"name":"Something else"}' }, /isn't the one that was read/);
});

test('nobody signs for somebody else, and kinds and licences are the known ones', () => {
  no({ entry: { maker: 'TheOrcDev' } }, /maker isn't/); no({ entry: { maker: undefined } }, /maker isn't/);
  no({ entry: { kind: 'model | x' } }, /its kind/); no({ entry: { licence: 'MIT' } }, /its licence/);
});

test('a name is words and nothing else', () => {
  assert.equal(cell('  Tom\'s  old oak, no-2 '), 'Tom\'s old oak, no-2');
  assert.equal(cell('Früher Ast 木'), 'Früher Ast 木');
  assert.equal(cell('[a](https://b.c)'), '\\[a\\]\\(https\\:\\/\\/b\\.c\\)');
  assert.equal(cell('a | b <img src=x> `c` $(d) \\'), 'a \\| b \\<img src\\=x\\> \\`c\\` \\$\\(d\\) \\\\');
  assert.equal(cell('@somebody &amp;'), '\\@somebody \\&amp\\;');
  for (const bad of ['a\nb', 'a\u200bb', 'a\u202eb', 'a\u2028b', 'a\u0007b', `a${'\u0301'.repeat(3)}`]) assert.throws(() => cell(bad), /nobody sees/);
  for (const bad of ['', '   ', 'x'.repeat(41), undefined, 7, ['a']]) assert.throws(() => cell(bad), /1 to 40 signs/);
});

const list = fs.readFileSync(path.join(root, LIST), 'utf8');
const some = (id, name = id) => ({ id, login: 'some-one', mail: '4711+some-one@users.noreply.github.com', line: `| [${name}](https://github.com/${REPO}/tree/main/things/${id}) | model | [some-one](https://github.com/some-one) | CC0-1.0 |` });

test('lines stand in the order of their ids, and twice changes nothing', () => {
  const both = withLine(withLine(list, some('oak-b')), some('ash-a'));
  assert.ok(both.indexOf('things/ash-a)') < both.indexOf('things/oak-b)')); assert.equal(both, withLine(withLine(list, some('ash-a')), some('oak-b')));
  assert.equal(withLine(both, some('oak-b')), both); assert.equal(both.split('\n').length, list.split('\n').length + 2);
  assert.throws(() => withLine(both, some('oak-b', 'Other')), /stands in .* already/);
  assert.throws(() => withLine('# no table\n', some('oak-b')), /isn't there/); assert.throws(() => withLine(`${list}| x | y |\n`, some('oak-b')), /can't be read/);
  assert.match(withLine(`${list}\nMore words.\n`, some('oak-b')), /CC0-1\.0 \|\n\nMore words\.\n$/);
});

test('the commit has the person as author, us as committer, one file in it, and the guard lets it through', () => {
  const repo = path.join(at, 'repo'), git = (...a) => { const r = spawnSync('git', ['-C', repo, ...a], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  fs.mkdirSync(path.join(repo, 'docs'), { recursive: true }); fs.writeFileSync(path.join(repo, LIST), list); spawnSync('git', ['init', '-q', '-b', 'next', repo]);
  for (const [k, v] of [['user.name', 'Us'], ['user.email', '1+us@users.noreply.github.com'], ['commit.gpgsign', 'false'], ['core.hooksPath', '/dev/null']]) git('config', k, v);
  git('add', '-A'); git('commit', '-qm', 'First');
  const found = gift(12, hub({ entry: { name: '$(touch x); `y` | z' } }));
  assert.throws(() => commit(repo, found, 12), /this is next/); git('checkout', '-qb', 'names');
  fs.appendFileSync(path.join(repo, LIST), 'x'); assert.throws(() => commit(repo, found, 12), /isn't committed/); git('checkout', '-q', LIST);
  const made = commit(repo, found, 12);
  assert.equal(git('log', '-1', '--format=%H|%an|%ae|%cn|%ce'), `${made}|some-one|4711+some-one@users.noreply.github.com|Us|1+us@users.noreply.github.com`);
  assert.equal(git('show', '--name-only', '--format=%B', 'HEAD'), `Name who gave mossy-boulder\n\nPull request 12 in blood-resources.\n\n\n${LIST}`);
  assert.equal(git('status', '--porcelain'), ''); assert.equal(commit(repo, found, 12), null); assert.equal(git('rev-list', '--count', 'HEAD'), '2');
  const guard = spawnSync(process.execPath, [path.join(root, 'tools/guard.mjs')], { cwd: repo, encoding: 'utf8', env: { ...process.env, ORC_BLOOD_PRIVATE_WORDS: 'zorbquest\n' } }); assert.equal(guard.status, 0, guard.stdout + guard.stderr);
  // A hook that says no leaves everything as it was.
  fs.writeFileSync(path.join(at, 'pre-commit'), '#!/bin/sh\nexit 1\n', { mode: 0o755 }); git('config', 'core.hooksPath', at);
  assert.throws(() => commit(repo, some('oak-b'), 13), /Nothing is pushed/); assert.equal(git('status', '--porcelain'), ''); assert.equal(git('rev-parse', 'HEAD'), made);
});
