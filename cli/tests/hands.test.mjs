// The phone's keys and stick. The live page is tried in open.test.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readAbout } from '../web/game.js';
import { layout, needsStick } from '../web/thumbs.js';

const about = (more) => readAbout({ text: () => JSON.stringify({ name: 'A', mouse: 'look', actions: [], ...more }) });
const ACTIONS = [{ name: 'jump', keys: ['Space'] }, { name: 'fire', keys: ['Mouse0'] }, { name: 'east', keys: ['KeyD'] }, { name: 'ahead', keys: [] }];

test('a phone needs keys or a stick, and every key must name a different action', () => {
  assert.deepEqual([about({ actions: ACTIONS, thumbs: [1, 0] }).thumbs, about({ actions: ACTIONS, thumbs: [] }).thumbs, about({}).thumbs], [[1, 0], [], undefined]);
  for (const thumbs of [[4], [0, 0], [-1], ['jump'], 'jump', true, null, [0.5]]) assert.throws(() => about({ actions: ACTIONS, thumbs }), /keys on a phone's screen/, JSON.stringify(thumbs));
  assert.throws(() => about({ actions: [{ name: 'jump', keys: ['Space'] }], thumbs: [] }), /there would be neither/);
});

test('the keys on a phone\'s screen lie apart, on it, and clear of the stick', () => {
  for (const [w, h] of [[844, 390], [667, 375], [390, 844], [320, 568], [1180, 820], [640, 300]]) for (let many = 0; many <= 6; many++) {
    const { keys, stick, isLeft } = layout(many, w, h), what = `${many} on ${w} x ${h}`;
    assert.equal(keys.length, many);
    for (const [i, k] of keys.entries()) {
      assert.ok(k.x - k.r >= w / 2 - 1 && k.x + k.r <= w && k.y - k.r >= 0 && k.y + k.r <= h, `${what}: key ${i} is on its half of the screen`);
      for (const o of keys.slice(0, i)) assert.ok(Math.hypot(k.x - o.x, k.y - o.y) >= k.r + o.r - 1, `${what}: ${i} beside another`);
    }
    assert.ok(isLeft(stick.x, stick.y) && stick.x - stick.r >= 0 && stick.x + stick.r <= w / 2 && stick.y + stick.r <= h, `${what}: the stick`);
  }
});

test('no stick where every direction has a key of its own', () => {
  const pads = [0, 14, 15].map((pad) => ({ pad }));
  assert.equal(needsStick(pads, [0]), true, 'left and right need it');
  assert.equal(needsStick(pads, [2, 0, 1]), false, 'both have a key');
  assert.equal(needsStick(pads, [0, 1]), true, 'right has none');
  assert.equal(needsStick([{ pad: 0 }, {}], []), false, 'no direction at all');
  assert.equal(needsStick([{ pad: 0 }, { pad: 12 }], [0]), true, 'a direction that the player chose on a pad counts, too');
});
