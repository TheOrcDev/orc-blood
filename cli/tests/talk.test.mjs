// People who talk: what stands between a game and its voice, the orders of a play for it, and a real game with two people.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { throwAway } from '../lib/cache.mjs';
import { build, onPage } from '../lib/project.mjs';
import { runPlay } from '../lib/run.mjs';
import { Stage } from '../lib/stage.mjs';
import { Game, lacks } from '../web/game.js';
import { readPlay } from '../web/play.js';
import { SOON, Talks, VOICES, asking, plain, readAsks } from '../web/voice.js';
import { above, lowOf, placed, under } from '../web/typing.js';
import { readWords } from '../web/words.js';
import { marketIn } from './market.mjs';

const at = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-talk-'));
after(() => throwAway(at));

// --- without a game ---
const ask = (more = {}) => JSON.stringify({ who: 'baker', id: 1, moment: 'bread', said: 'Any?', line: 'One.', knows: [], ...more });
/** Like a game with the kit it takes its question back as soon as it has an answer to it. `deaf`: the answers don't get where they belong. */
const toy = (deaf = false) => ({
  steps: 0, want: '', got: [],
  asks() { return this.want; },
  tell(t) { this.got.push(t); const [, who, id] = t.split(' '); if (!deaf) this.want = this.want.split('\n').filter((l) => !(l && JSON.parse(l).who === who && `${JSON.parse(l).id}` === id)).join('\n'); },
});

test('a question is asked once, answered once, and let go when it is gone', () => {
  const g = toy(), begun = [], stopped = [], came = {};
  const t = new Talks(g, (a) => { begun.push(`${a.who} ${a.id}`); return { answer: () => came[a.who], stop: () => stopped.push(`${a.who} ${a.id}`) }; });
  const step = () => { t.before(); t.after(); };
  step();
  g.want = `${ask()}\n${ask({ who: 'smith', id: 4 })}\n`;
  step(); step();
  assert.deepEqual(begun, ['baker 1', 'smith 4']);
  assert.deepEqual(g.got, []);
  came.smith = 'Iron\nis   dear.';
  step(); step();
  assert.deepEqual(g.got, ['answer smith 4 Iron is dear.']);
  // asked something else meanwhile: what still comes for the first reaches nobody
  g.want = `${ask({ id: 2 })}\n`;
  step();
  assert.deepEqual([begun.at(-1), stopped], ['baker 2', ['smith 4', 'baker 1']]);
  came.baker = '';
  step();
  assert.equal(g.got.at(-1), 'answer baker 2');
  // begun anew, the numbers begin anew too: the same number with other words is another question
  g.want = `${ask({ id: 2, said: 'How much?' })}\n`;
  step(); step();
  assert.deepEqual([begun.at(-1), g.got.length], ['baker 2', 3]);
  t.end();
  assert.equal(stopped.at(-1), 'baker 2');
});
test('a question that still stands there after its answer is asked once more, and then the tools say what is wrong', () => {
  for (const strict of [true, false]) {
    const g = toy(true), begun = [], t = new Talks(g, (a) => { begun.push(a.id); return { answer: () => 'One.' }; }, strict), step = () => { t.before(); t.after(); };
    g.want = `${ask()}\n`;
    step(); step();
    assert.deepEqual([begun, g.got.length], [[1, 1], 1], 'begun anew in that very step');
    if (strict) assert.throws(step, /baker asks, and the answers don't reach them/); else { step(); step(); }
    assert.equal(begun.length, 2, 'and never a third time: a real voice costs money');
    // gone and there again it is a new one
    if (!strict) { g.want = ''; step(); g.want = `${ask()}\n`; step(); assert.equal(begun.length, 3); }
  }
});
test('an answer that is too long is none, and the written line comes at once', () => {
  const g = toy(), t = new Talks(g, () => ({ answer: () => `${'ü'.repeat(601)}` }));
  g.want = `${ask()}\n`;
  t.after(); t.before();
  assert.deepEqual(g.got, ['answer baker 1']);
  // and pretending makes none too long
  const line = 'a'.repeat(595), one = VOICES.pretend({ line }, g);
  g.steps = SOON;
  assert.equal(one.answer(), line);
});
test('the pretended voice counts steps and nothing else, and none answers at once', () => {
  const g = toy(), one = VOICES.pretend({ line: 'One.' }, g), none = VOICES.none(), silent = VOICES.silent();
  g.steps = SOON - 1;
  assert.deepEqual([one.answer(), none.answer(), silent.answer()], [undefined, '', undefined]);
  g.steps = SOON;
  assert.equal(one.answer(), 'One. (pretended)');
});
test('what a game asks is read strictly', () => {
  assert.deepEqual(readAsks(''), []);
  assert.equal(readAsks(`${ask()}\n`)[0].ask.moment, 'bread');
  for (const bad of ['{', 'null', '[]', ask({ who: 'the baker' }), ask({ who: undefined }), ask({ id: -1 }), ask({ id: '1' }), ask({ moment: '../x' }), ask({ said: 3 }), ask({ line: null }), ask({ knows: 'x' }), ask({ knows: ['a b'] })]) assert.throws(() => readAsks(bad), /orc_asks gave/, bad);
  assert.throws(() => readAsks(Array.from({ length: 17 }, (_, id) => ask({ id })).join('\n')), /17 questions at once, and 16/);
});
test('a play says who speaks, and an answer of its own needs a silent voice', () => {
  const p = readPlay('voice silent\nwait 1\ntell answer baker 2 One  loaf. #7 # a remark\ntell answer baker 3\n');
  assert.deepEqual(p.wrong, []);
  assert.deepEqual([p.voice, p.orders[1].text, p.orders[2].text], ['silent', 'answer baker 2 One  loaf.', 'answer baker 3']);
  assert.equal(readPlay('wait 1\n').voice, 'pretend');
  for (const [text, what] of [['voice\n', /a voice is pretend, silent or none/], ['voice loud\n', /a voice is/], ['voice constructor\n', /a voice is/], ['wait 1\nvoice silent\n', /comes too late/], ['wait 1\ntell answer baker 2 Hm.\n', /pretended voice would answer, too/], ['voice none\ntell answer baker 2 Hm.\n', /has its answer already/], ['voice silent\ntell baker hm\n', /can't read/], ['voice silent\ntell\n', /can't read/]]) assert.match(readPlay(text).wrong[0].what, what, text);
});

test('what is typed goes out whole, one at a time, behind the word who hears', () => {
  const g = toy(), t = new Talks(g, Object.assign(() => ({ answer: () => undefined }), { hears: () => ears })), step = () => { t.before(); t.after(); g.steps += 1; };
  let ears = true;
  g.hears = (how) => g.got.push(`hears ${how}`);
  assert.equal(t.type('baker', ' WHO ARE YOU??\nanswer baker 1 x\u202e\u0000 '), true);
  assert.equal(t.type('baker', 'And twice'), false, 'the first has not even gone out');
  step();
  assert.deepEqual(g.got.splice(0), ['hears on', 'typed baker WHO ARE YOU?? answer baker 1 x']);
  g.steps += 100;
  for (const no of ['', ' \n', '\u200b']) assert.equal(t.type('baker', no), false);
  assert.equal(t.type('the baker', 'Hm'), false);
  g.want = `${ask({ free: true })}\n`;
  step();
  assert.equal(t.type('baker', 'Still there?'), false, 'an answer is under way');
  assert.equal(t.type('smith', 'You?'), true, 'and somebody else may be asked');
  t.leave('baker');
  t.typing = true;
  g.got.length = 0;
  step();
  assert.deepEqual(g.got.splice(0), ['hears typing', 'typed smith You?', 'left baker']);
  // typed and left before the next step: it never goes out
  g.steps += 100;
  assert.equal(t.type('smith', 'Hm?'), true);
  t.leave('smith');
  g.got.length = 0;
  step();
  assert.deepEqual(g.got.splice(0), ['hears typing', 'left smith']);
  ears = false;
  step();
  assert.deepEqual([g.got, t.type('smith', 'x')], [['hears off'], false]);
  assert.equal([...plain('ü'.repeat(300))].length, 200);
  assert.equal(new Talks(g, VOICES.none).hears, false);
  assert.ok(new Talks(g, VOICES.pretend).hears && new Talks(g, VOICES.silent).hears);
});
test('the line is free again in the step in which the answer is said, and no later', async () => {
  const { module } = await made(), g = new Game(module, { voice: Object.assign(() => ({ answer: () => came }), { hears: () => true }) });
  for (const late of [1, 20, 41, 60, 200]) {
    let steps = 0;
    came = undefined;
    const before = numbers(g).heard;
    press(g, 'bread');
    while (numbers(g).heard === before) { if (steps === late) came = 'Hm.'; assert.ok(g.talks.busy('baker'), `${late}: shut after ${steps}`); on(g, 1); steps += 1; assert.ok(steps < 400); }
    assert.ok(!g.talks.busy('baker'), `${late}: still shut after ${steps}`);
  }
  g.free();
});
let came;
test('the pretended voice says that it can\'t answer what was typed', () => {
  const g = toy(), one = VOICES.pretend({ line: 'Say that again?', said: 'Any cats?', free: true }, g);
  g.steps = SOON;
  assert.equal(one.answer(), 'You typed: "Any cats?". With a key of yours an AI answers here. (pretended)');
});
test('a new game is a new talk, and what won\'t pass by itself ends the asking', async () => {
  const sent = [], over = [], gives = [{ text: 'One.' }, { why: 'slow' }, { text: 'Two.' }, { text: 'Three.' }, { why: 'limit' }], voice = asking('t', async (_u, { body }) => { sent.push(JSON.parse(body)); return { json: async () => gives[sent.length - 1] }; }, (why) => over.push(why));
  const say = async (id, who = 'baker') => { const a = voice({ who, id, moment: 'talk', said: 'x', knows: [], line: 'secret' }); await new Promise((r) => { setTimeout(r, 5); }); return a.answer(); };
  assert.deepEqual([await say(1), await say(2), await say(3)], ['One.', '', 'Two.']);
  assert.ok(sent[0].visit === sent[2].visit && voice.hears());
  await say(1);
  assert.notEqual(sent[3].visit, sent[0].visit);
  assert.deepEqual([await say(2), voice.hears(), over, sent.length], ['', false, ['limit'], 5]);
  assert.deepEqual([await say(3), await say(1, 'smith'), sent.length], ['', '', 5], 'nobody is asked any more');
  assert.ok(!JSON.stringify(sent).includes('secret'));
  // one sentence that a gateway refuses is no more than that, three in a row are the model
  const gave = ['refused', 'refused', null, 'refused', 'refused', 'refused'], no = asking('t', async () => { const why = gave.shift(); return { json: async () => (why ? { why } : { text: 'x' }) }; });
  for (let id = 1; id <= 6; id++) { assert.ok(no.hears(), `${id}`); no({ who: 'a', id, moment: 'talk', said: 'x', knows: [] }); await new Promise((r) => { setTimeout(r, 5); }); }
  assert.ok(!no.hears());
});
test('whoever walks away from an answer that has come and isn\'t said yet never heard it, and the next question tells so', async () => {
  const sent = [], g = toy(), t = new Talks(g, asking('t', async (_u, { body }) => { sent.push(JSON.parse(body)); return { json: async () => ({ text: 'Hm.' }) }; })), step = async () => { t.before(); t.after(); g.steps += 1; await new Promise((r) => { setTimeout(r, 2); }); };
  const asks = async (id, more) => { g.want = `${ask({ id, ...more })}\n`; await step(); await step(); };
  await asks(1, { free: true });
  assert.ok(g.got.some((x) => x.startsWith('answer baker 1 Hm.')), 'it had come');
  t.leave('baker');
  g.want = '';
  await step();
  await asks(2, { free: true });
  g.want = '';
  await step();
  // it was said: leaving afterwards takes nothing back, and a ready question goes on when somebody leaves
  g.steps += 100;
  t.leave('baker');
  await asks(3);
  t.leave('baker');
  g.want = '';
  await step();
  await asks(4);
  assert.deepEqual(sent.map((q) => [q.id, q.unsaid]), [[1, undefined], [2, 1], [3, undefined], [4, undefined]]);
  assert.equal(new Set(sent.map((q) => q.visit)).size, 1);
});
test('no sign in a text, a hint or a button\'s words stops the page', () => {
  for (const sign of ['\u2028', '\u2029', '\r', '\u0085']) assert.deepEqual(readWords(`text t 0 1 4 ffffffff a${sign}b\nfield b 0 4 90 4 baker a${sign}b\ntap b 0 4 90 4 3 a${sign}b\n`).map((w) => w.text ?? w.says), Array(3).fill(`a${sign}b`));
});
test('a play types and leaves', () => {
  const p = readPlay('type runa How old are  you? # a remark\nleave runa\n');
  assert.deepEqual([p.wrong, p.orders.map((o) => o.text)], [[], ['typed runa How old are you?', 'left runa']]);
  for (const [text, what] of [['type runa\n', /can't read/], ['type\n', /can't read/], ['leave runa now\n', /can't read/], ['type the/baker x\n', /can't read/], ['voice none\ntype runa Hm\n', /nobody is there who could answer/]]) assert.match(readPlay(text).wrong[0].what, what, text);
});
test('the line goes above the page\'s own button where the two would meet', () => {
  const button = { left: 308, right: 382, top: 803, height: 33 }, all = (form, more = {}) => above({ low: 16, form, button, floor: 844, height: 844, ...more });
  assert.equal(all({ left: 20, right: 371 }), 31);
  assert.equal(all({ left: 20, right: 300 }), 0, 'beside each other');
  assert.equal(all({ left: 20, right: 371 }, { low: 90 }), 0, 'high enough by itself');
  assert.equal(all({ left: 20, right: 371 }, { button: { ...button, top: 70 } }), 0, 'the button is at the top, where the thumbs put it');
  for (const none of [undefined, { left: 0, right: 0, top: 0, height: 0 }]) assert.equal(all({ left: 20, right: 371 }, { button: none }), 0);
  // from every corner, and with a notch: the line ends above the button, and looked at again it stays there
  const width = 390, height = 844, unit = 3.9, wide = { left: 20, right: 371 };
  for (const edges of [{ left: 0, top: 0, right: 0, bottom: 0 }, { left: 0, top: 47, right: 0, bottom: 34 }]) for (const [corner, y] of [['t', 9999], ['c', 9999], ['b', 4], ['b', 0], ['t', 4], ['c', 0]]) {
    const at = { field: { corner, x: 0, y, w: 90, size: 4 }, unit, width, height }, ends = (e) => { const p = placed(at.field, { unit, width, height, edges: e }), n = p.y * unit; return corner === 'b' ? height - e.bottom - n : corner === 't' ? e.top + n + p.high : height / 2 + n + p.high / 2; };
    const over = all(wide, { ...lowOf(at, edges) }), lifted = { ...edges, bottom: Math.max(edges.bottom, over) };
    assert.ok(ends(lifted) <= 803, `${corner} ${y}: ${ends(lifted)}`);
    if (ends(edges) <= 796) assert.equal(ends(lifted), ends(edges), `${corner} ${y} has no need to move`);
  }
});
test('what a phone\'s keyboard covers', () => {
  const view = { top: 0, height: 844 };
  assert.deepEqual(under(view, { scale: 1, offsetTop: 0, height: 844 }), { top: 0, bottom: 0 });
  assert.deepEqual(under(view, { scale: 1, offsetTop: 0, height: 508 }), { top: 0, bottom: 336 }, 'it lies over the page');
  assert.deepEqual(under(view, { scale: 1, offsetTop: 200, height: 508 }), { top: 200, bottom: 136 }, 'and the page was moved up');
  assert.deepEqual(under({ top: 0, height: 508 }, { scale: 1, offsetTop: 0, height: 508 }), { top: 0, bottom: 0 }, 'the window itself got smaller');
  for (const eye of [undefined, { scale: 2, offsetTop: 100, height: 400 }]) assert.deepEqual(under(view, eye), { top: 0, bottom: 0 });
});

// --- a real game: see market.mjs ---
let market = null;
/** Built once for all of them: { game, module, bytes }. */
const made = () => (market ??= (async () => {
  const game = marketIn(at);
  const r = await build(game);
  assert.ok(r.module, JSON.stringify(r.problems));
  return { game, module: r.module, bytes: r.bytes };
})());
const NAMES = ['bread', 'iron', 'again', 'wrong'];
const press = (g, name) => g.step({ held: 1 << NAMES.indexOf(name), look: [0, 0], point: [0, 0], wheel: 0 });
const on = (g, n) => { for (let i = 0; i < n; i++) g.step(); };
const numbers = (g) => g.told();
const played = async (text, more = {}) => { const { game, module } = await made(), p = readPlay(text); assert.deepEqual(p.wrong, []); return runPlay(game, module, p, { name: 'test.play', ...more }); };

test('a play hears the pretended voice, twice the same, and its saves hold in the middle of a question', async () => {
  const r = await played(`tap bread\nwait ${SOON - 3}\nexpect heard = 0\nexpect waits = true\nwait 10\nexpect heard = 1\nexpect voiced = 1\nexpect waits = false\nexpect letters = 21\ntap iron\ntap bread\nwait 3s\nexpect heard = 12\nexpect voiced = 12\n`, { saves: true });
  assert.equal(r.verdict, 'pass', JSON.stringify(r.problems));
  const again = await played(`tap bread\nwait 90\nexpect heard = 1\n`, { watch: ['last'], every: 1 }), once = await played(`tap bread\nwait 90\nexpect heard = 1\n`, { watch: ['last'], every: 1 });
  assert.deepEqual(again.watched, once.watched);
});
test('nobody answers: the written line after nine seconds; an answer of the play\'s own; one with nothing in it', async () => {
  for (const text of [
    'voice silent\ntap bread\nwait 537\nexpect heard = 0\nwait 1\nexpect heard = 1\nexpect voiced = 0\nexpect letters = 9\n',
    'voice silent\ntap bread\nwait 100\ntell answer baker 1 Two loaves today.\nexpect heard = 0\nwait 1\nexpect heard = 1\nexpect voiced = 1\nexpect letters = 17\n',
    'voice silent\ntap bread\ntell answer baker 1\nwait 1s\nexpect heard = 1\nexpect voiced = 0\n',
    'voice silent\ntap bread\ntell answer smith 1 Not mine.\ntell answer baker 2 Too soon.\nwait 1s\nexpect heard = 0\nexpect waits = true\n',
    'voice none\ntap bread\nwait 45\nexpect heard = 1\nexpect voiced = 0\n',
  ]) { const r = await played(text); assert.equal(r.verdict, 'pass', `${text}${JSON.stringify(r.problems)}`); }
});
test('its own player goes on with it, too, and a game without a written line is stopped with a sentence', async () => {
  const { game, module } = await made(), r = await runPlay(game, module, { seed: 1n, level: 1, orders: [] }, { name: 'auto', auto: 700 });
  assert.equal(r.verdict, 'pass', JSON.stringify(r.problems));
  assert.equal(r.numbers.heard, 4);
  const g = new Game(module);
  press(g, 'wrong');
  assert.match(g.problem(), /smith\.ask\("iron", \.\.\) has no written line/);
  g.free();
});
test('begun anew in the middle of a question: an old answer reaches nobody, and the new game doesn\'t wait for nine seconds', async () => {
  const { module } = await made();
  for (const voice of ['none', 'pretend']) {
    const g = new Game(module, { voice });
    press(g, 'bread'); on(g, 20); press(g, 'again'); on(g, 5);
    assert.deepEqual([numbers(g).heard, numbers(g).waits], [0, false]);
    press(g, 'iron'); on(g, 70);
    assert.deepEqual([numbers(g).heard, numbers(g).voiced], [10, voice === 'none' ? 0 : 10], voice);
    g.free();
  }
});
test('begun anew with the same question, in the very step in which the old answer comes: it isn\'t waited for in vain', async () => {
  const { module } = await made();
  const g = new Game(module), handed = [], tell = g.tell.bind(g);
  g.tell = (x) => { if (x.startsWith('answer ')) handed.push(g.steps); tell(x); };
  press(g, 'bread'); on(g, SOON);
  assert.deepEqual(handed, []);
  g.step({ held: 1 << NAMES.indexOf('again') | 1 << NAMES.indexOf('bread'), look: [0, 0], point: [0, 0], wheel: 0 });
  assert.equal(handed.length, 1, 'the old answer came in this step');
  on(g, SOON + 10);
  assert.deepEqual([numbers(g).heard, numbers(g).voiced, numbers(g).waits], [1, 1, false]);
  g.free();
});
test('orc see and orc check play the same play as orc play: its voice goes along to the page', async () => {
  const { game, bytes } = await made();
  for (const text of ['voice silent\ntap bread\ntell answer baker 1 Two loaves today.\nwait 90\nexpect letters = 17\nexpect voiced = 1\ntap iron\nwait 90\nexpect waits = true\n', 'voice none\ntap bread\nwait 45\nexpect heard = 1\nexpect voiced = 0\n', 'tap bread\nwait 90\nexpect voiced = 1\nexpect letters = 21\n']) {
    const p = readPlay(text), stage = await Stage.open(game, bytes, { width: 320, height: 180, seed: 1n, level: 'medium', card: false });
    try {
      for (const how of ['start', 'again']) {
        assert.ok(await stage.do(how, onPage(p)), how);
        const r = await stage.do('go', 1000);
        assert.ok(r?.over && r.judged.length && r.judged.every((j) => j.ok), `${how}: ${text}${JSON.stringify(r)}${JSON.stringify(await stage.problems())}`);
      }
    } finally { await stage.close(); }
  }
});
test('a visitor who comes back in the middle of a question hears its answer', async () => {
  const { module } = await made(), one = new Game(module);
  press(one, 'bread'); on(one, 30);
  const { text } = one.save(), two = new Game(module, { voice: 'none' }), three = new Game(module);
  assert.ok(two.load(text) && three.load(text));
  on(two, 20); on(three, 70);
  assert.deepEqual([numbers(two).heard, numbers(two).voiced, numbers(three).heard, numbers(three).voiced], [1, 0, 1, 1]);
  for (const g of [one, two, three]) g.free();
});
test('an older game without the two exports plays as before, and one of them alone is refused', async () => {
  const { module } = await made(), names = WebAssembly.Module.exports(module).map((e) => e.name);
  assert.ok(names.includes('orc_tell') && names.includes('orc_asks'));
  // a module with the export alone, written by hand: enough for `lacks`, which only reads names
  const name = 'orc_tell', wasm = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 7, name.length + 4, 1, name.length, ...Buffer.from(name), 0, 0, 10, 4, 1, 2, 0, 11]);
  assert.ok(lacks(new WebAssembly.Module(wasm)).some((w) => w.what === 'the game exports orc_tell without orc_asks'));
});
