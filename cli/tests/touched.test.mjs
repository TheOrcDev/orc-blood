// The short list of tests: a change has to bring every test that opens what was changed.
import assert from 'node:assert/strict';
import test from 'node:test';
import { carried, importsOf, reached } from '../../tools/test-touched.mjs';

const list = {
  files: ['cli/lib/a.mjs', 'cli/lib/b.mjs', 'docs/one.md', 'kit/x.blood', 'cli/tests/first.test.mjs', 'cli/tests/second.test.mjs'],
  tests: { first: { files: [0, 4], folders: ['cli/lib'] }, second: { files: [1, 3, 5], folders: ['kit'] } },
};
const who = (changed, more = {}) => Object.keys(reached({ changed, list, there: ['first', 'second'], ...more }));

test('a change brings the tests that open the file, and no other', () => {
  assert.deepEqual(who(['cli/lib/a.mjs']), ['first']);
  assert.deepEqual(who(['kit/x.blood', 'docs/one.md']), ['second']);
  assert.deepEqual(who(['docs/one.md']), []);
  assert.deepEqual(who(['cli/tests/second.test.mjs']), ['second']);
});

test('a new file brings whoever looks through its folder, also in a new folder', () => {
  assert.deepEqual(who(['kit/new.blood']), ['second']);
  assert.deepEqual(who(['kit/deep/er/new.blood']), ['second']);
  assert.deepEqual(who(['docs/new.md']), []);
});

test('what the list doesn’t know yet is run: a new test, and a new import', () => {
  assert.deepEqual(who(['docs/one.md'], { there: ['first', 'second', 'third'] }), ['third']);
  assert.deepEqual(who(['docs/one.md'], { imports: { first: new Set(['docs/one.md']) } }), ['first']);
  const mine = importsOf('cli/tests/weight.test.mjs');
  assert(mine.has('cli/lib/weight.mjs') && mine.has('cli/web/host.js'));
});

test('a list that is recorded in pieces: the older tests hear of the files that came since then', () => {
  const files = ['cli/lib/a.mjs', 'kit/deep/new.blood', 'kit/new.blood', 'kit/x.blood', 'cli/tests/first.test.mjs', 'cli/tests/second.test.mjs'];
  const now = { files, tests: carried(list, files) }, then = (f) => Object.keys(reached({ changed: [f], list: now, there: ['first', 'second'] }));
  assert.deepEqual(['kit/new.blood', 'kit/deep/new.blood', 'kit/x.blood', 'cli/lib/a.mjs'].map(then), [['second'], ['second'], ['second'], ['first']]);
});
