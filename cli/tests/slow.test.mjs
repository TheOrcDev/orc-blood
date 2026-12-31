// What is said about slow tests at the end of a round.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import report, { SLOW, fromBlood, slowest, withoutSlowest } from '../../tools/slow-tests.mjs';

const told = async (events) => { let out = ''; for await (const line of report((async function* all() { yield* events; })())) out += line; return out; };
const ended = (name, ms, more = {}, type = 'test:pass') => ({ type, data: { name, nesting: 0, file: '/x/cli/tests/a.test.mjs', details: { duration_ms: ms }, ...more } });

test('the slowest first, five of them, and a warning only for those that everybody waits for', () => {
  const all = [1, 7, 3, 9, 2, 5, 4].map((seconds) => ({ name: `t${seconds}`, seconds }));
  assert.deepEqual(slowest(all).slice(1).map((l) => l.trim().split(/\s+/).at(-1)), ['t9', 't7', 't5', 't4', 't3']);
  assert.ok(!slowest(all).some((l) => l.includes('WARNING')));
  const late = slowest([...all, ...Array.from({ length: 6 }, (_, i) => ({ name: `late${i}`, seconds: SLOW + i }))]);
  assert.equal(late.filter((l) => /late\d/.test(l)).length, 6, 'all the late ones, also when they are more than five');
  assert.match(late.at(-1), /^WARNING {2}6 of them take 20 s or more/);
  assert.match(slowest([{ name: 'one', seconds: SLOW }]).at(-1), /One of them takes/);
  assert.deepEqual(slowest([{ name: 'quick', seconds: 0.9 }]), [], 'a quick round needs no words');
});
test('what Blood says of its own', () => {
  const said = 'ok listed=0 picked=15 executed=15 passed=15 failed=0 skipped=0 refused=0\nslowest tests 3:\n  21500 ms  kit.a long one of 3 s\n  1.5 s  kit.b\n  1 ms  sun.a sun straight up, straight down or nowhere still gives numbers\n';
  assert.deepEqual(fromBlood(said), [{ name: 'kit.a long one of 3 s', seconds: 21.5 }, { name: 'kit.b', seconds: 1.5 }, { name: 'sun.a sun straight up, straight down or nowhere still gives numbers', seconds: 0.001 }]);
  assert.deepEqual(fromBlood('  5 ms  this is no list\n'), []);
});
test('only the list itself is taken out of what Blood says', () => {
  const list = 'slowest tests 2:\n  1.5 s  kit.b\n  1 ms  sun.c\n';
  assert.equal(withoutSlowest(`ok passed=2\n${list}FAILED kit.b\n  at kit/b.blood:3\n`), 'ok passed=2\nFAILED kit.b\n  at kit/b.blood:3\n');
  assert.equal(withoutSlowest(`${list}ok\n${list.trimEnd()}`), 'ok\n');
  assert.equal(withoutSlowest('ok\n  5 ms  this is no list\n'), 'ok\n  5 ms  this is no list\n');
});
test('the reporter counts whole tests, failed ones too, and neither files nor parts of a test', async () => {
  const out = await told([ended('long', 30000), ended('broken', 25000, {}, 'test:fail'), ended('part', 29000, { nesting: 1 }), ended('/x/cli/tests/a.test.mjs', 90000), ended('suite', 80000, { details: { duration_ms: 80000, type: 'suite' } }), { type: 'test:start', data: {} }]);
  assert.match(out, /30\.0 s {2}long \(a\.test\.mjs\)\n +25\.0 s {2}broken/);
  assert.doesNotMatch(out, /part|suite|90\.0/);
  assert.equal(await told([ended('quick', 10)]), '');
});
