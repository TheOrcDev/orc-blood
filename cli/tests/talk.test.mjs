// People who talk: what stands between a game and its voice, the orders of a play for it, and a real game with two people.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { throwAway } from '../lib/cache.mjs';
import { assemble } from '../lib/new.mjs';
import { build } from '../lib/project.mjs';
import { runPlay } from '../lib/run.mjs';
import { Game, lacks } from '../web/game.js';
import { readPlay } from '../web/play.js';
import { SOON, Talks, VOICES, readAsks } from '../web/voice.js';

const REPO = path.join(import.meta.dirname, '../..'), at = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-talk-'));
after(() => throwAway(at));

// --- without a game ---
const ask = (more = {}) => JSON.stringify({ who: 'baker', id: 1, moment: 'bread', said: 'Any?', line: 'One.', knows: [], ...more });
const toy = () => ({ steps: 0, want: '', got: [], asks() { return this.want; }, tell(t) { this.got.push(t); } });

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
  assert.deepEqual([begun.at(-1), stopped], ['baker 2', ['baker 1', 'smith 4']]);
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
  for (const [text, what] of [['voice\n', /a voice is pretend, silent or none/], ['voice loud\n', /a voice is/], ['voice constructor\n', /a voice is/], ['wait 1\nvoice silent\n', /comes too late/], ['wait 1\ntell answer baker 2 Hm.\n', /pretended voice would answer, too/], ['voice silent\ntell baker hm\n', /can't read/], ['voice silent\ntell\n', /can't read/]]) assert.match(readPlay(text).wrong[0].what, what, text);
});

// --- a real game: two people at a market, one key each, and a key that begins anew ---
const GAME = `namespace game
pub struct Play { baker: kit.Talk, smith: kit.Talk, heard: u32 = 0, voiced: u32 = 0, last: u32 = 0, clock: u32 = 0, shown: str = "" }
impl kit.Game for Play {
    fn about() -> kit.About { kit.about("Market").saves("market", 1).action("bread", ["KeyB"]).action("iron", ["KeyI"]).action("again", ["KeyR"]).action("wrong", ["KeyX"]) }
    fn meshes(_level: u32) -> Vec<kit.Mesh> { [] }
    fn start(_seed: u64, _level: u32) -> Self { Play { baker: kit.talk("baker"), smith: kit.talk("smith") } }
    fn step(mut g: Self, i: kit.Input, mut _s: kit.Sound) {
        if i.pressed(2) { g = Play.start(1, 0) }
        g.clock += 1
        if i.pressed(0) { g.baker.ask("bread", "Any bread left?", "One loaf.") }
        if i.pressed(1) { g.smith.ask("iron", "Can you mend it?", "By noon.") }
        if i.pressed(3) { g.smith.ask("iron", "Can you mend it?", "") }
        g.baker.step()
        g.smith.step()
        if g.baker.says() is .Some(line) { g.heard += 1 ; g.shown = line ; g.last = g.clock ; if g.baker.voiced() { g.voiced += 1 } }
        if g.smith.says() is .Some(line) { g.heard += 10 ; g.shown = line ; g.last = g.clock ; if g.smith.voiced() { g.voiced += 10 } }
    }
    fn told(mut g: Self, text: str) { g.baker.told(text) ; g.smith.told(text) }
    fn asks(g: Self) -> str { "\${g.baker.question()}\${g.smith.question()}" }
    fn save(g: Self, mut s: kit.Save) { g.baker.save("baker", mut s) ; g.smith.save("smith", mut s) ; s.count("heard", g.heard.to_i64()) }
    fn load(mut g: Self, s: kit.Saved) -> bool { g.baker.load("baker", s) ; g.smith.load("smith", s) ; g.heard = (s.count("heard", 0, 9999) ?? 0).to_u32() ; true }
    fn draw(g: Self, mut p: kit.Picture) { if !g.shown.is_empty() { p.words.text(.Bottom, 0.0, 6.0, 5.0, kit.rgb(0xFFFFFF), g.shown) } }
    fn numbers(g: Self, mut n: kit.Numbers) { n.count("heard", g.heard.to_i64()) ; n.count("voiced", g.voiced.to_i64()) ; n.count("last", g.last.to_i64()) ; n.count("letters", g.shown.char_count().to_i64()) ; n.flag("waits", g.baker.waiting() || g.smith.waiting()) }
    fn state(_g: Self) -> kit.State { .Playing }
    fn auto(g: Self) -> Option<kit.Moves> { .Some(kit.Moves { held: if g.clock % 200 == 10 { kit.holding([0]) } else { 0 } }) }
}
`;
let market = null;
/** Built once for all of them: { game, module }. */
const made = () => (market ??= (async () => {
  const from = path.join(at, 'from'), game = path.join(at, 'game');
  fs.mkdirSync(path.join(from, 'game'), { recursive: true });
  for (const f of ['package.blood', 'web.blood']) fs.copyFileSync(path.join(REPO, 'kit/example/game', f), path.join(from, 'game', f));
  fs.writeFileSync(path.join(from, 'game/game.blood'), GAME);
  assemble(from, game, 'market');
  const r = await build(game);
  assert.ok(r.module, JSON.stringify(r.problems));
  return { game, module: r.module };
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
