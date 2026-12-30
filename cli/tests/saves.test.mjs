// What a game keeps between two visits: the page's keeper with a store and a game that are stand-ins, and then the real page
// with the kit's own way of saving, written into the test game by hand.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { after, test } from 'node:test';
import { launch } from '../lib/browser.mjs';
import { build } from '../lib/project.mjs';
import { Game, GameError, MOST_SAVE, lacks } from '../web/game.js';
import { Keeper } from '../web/saves.js';
import { game } from './kit.mjs';
import { APART, interrupt } from './windows.mjs';

const KEY = 'orc save square', ASIDE = `${KEY} refused`, TRYING = `${KEY} trying`, STRIKES = `${KEY} strikes`;

// --- the keeper alone ---
/** A store in memory. `room`: so many letters fit. */
const shelf = (all = {}, room = Infinity) => ({
  all,
  getItem: (k) => all[k] ?? null,
  setItem(k, v) { const size = Object.entries({ ...all, [k]: v }).reduce((n, [a, b]) => n + a.length + b.length, 0); if (size > room) throw new DOMException('full', 'QuotaExceededError'); all[k] = v; },
  removeItem(k) { delete all[k]; },
});
/** A game that takes what begins with "good". */
const toy = (more = {}) => ({ i: { dead: null }, steps: 0, text: '', freed: 0, got: [], load(t) { this.got.push(t); return t.startsWith('good'); }, save() { return { text: this.text }; }, free() { this.freed += 1; }, ...more });
const visit = (store, one = toy()) => { const said = [], fresh = toy(), k = new Keeper('square', { store, say: (t) => said.push(t) }); return { k, said, fresh, one, on: k.begin(one, () => fresh) }; };

test('a good save is given once, and written again only when it changed, once a second or at once', () => {
  const store = shelf({ [KEY]: 'good 1' }), { k, on, one, said } = visit(store);
  assert.ok(on === one && one.got.join() === 'good 1' && !said.length);
  assert.deepEqual(store.all, { [KEY]: 'good 1' });
  one.text = 'good 2';
  k.keep(one, 5000);
  assert.equal(store.all[KEY], 'good 1', 'not before its first step');
  one.steps = 1;
  k.keep(one, 5000);
  assert.equal(store.all[KEY], 'good 2');
  one.text = 'good 3';
  k.keep(one, 5999);
  assert.equal(store.all[KEY], 'good 2');
  k.keep(one, 5999, true);
  assert.equal(store.all[KEY], 'good 3');
  one.text = '';
  k.keep(one, 9000);
  assert.equal(store.all[KEY], 'good 3', 'nothing to keep is no reason to forget');
  store.setItem = () => assert.fail('the same again is not written');
  one.text = 'good 3';
  k.keep(one, 12000);
});
test('a save that is refused or stops the game is kept aside, and a new game begins that hears nothing of it', () => {
  for (const [load, why, freed] of [[() => false, /broken, or newer/, 1], [function trap() { this.i.dead = true; throw new GameError('the game stopped inside orc_load: a trap'); }, /inside orc_load/, 0]]) {
    const store = shelf({ [KEY]: 'bad' }), one = toy({ load }), { on, fresh, said } = visit(store, one);
    assert.ok(on === fresh && !fresh.got.length);
    assert.equal(one.freed, freed);
    assert.deepEqual(store.all, { [ASIDE]: 'bad' });
    assert.ok(said.length === 1 && why.test(said[0]) && said[0].includes(ASIDE), said.join());
  }
});
test('far too much is taken away and not copied, and a nearly full store has room for what is put aside', () => {
  const long = 'x'.repeat(MOST_SAVE + 1), a = shelf({ [KEY]: long });
  visit(a);
  assert.deepEqual(a.all, {});
  const wide = shelf({ [KEY]: '字'.repeat(70000) });
  visit(wide);
  assert.deepEqual(wide.all, {}, 'the limit is in bytes');
  // room for one of them and not for two
  const b = shelf({ [KEY]: 'bad'.repeat(100) }, KEY.length + 300 + 20);
  visit(b);
  assert.deepEqual(Object.keys(b.all), [ASIDE]);
});
test('a game that stops soon after its save: once is chance, twice in a row puts it aside', () => {
  const store = shelf({ [KEY]: 'good' });
  for (const strikes of ['1', '2']) {
    const { k, one } = visit(store);
    assert.equal(one.got.length, 1);
    k.stopped(599);
    assert.equal(store.all[STRIKES], strikes);
  }
  const { on, one, k } = visit(store);
  assert.ok(on === one && !one.got.length);
  assert.deepEqual(store.all, { [ASIDE]: 'good' });
  // ten good seconds without it: it was the save
  one.steps = 600;
  one.text = 'good new';
  k.keep(one, 1);
  k.stopped(700);
  assert.deepEqual(store.all, { [ASIDE]: 'good', [KEY]: 'good new' });
});
test('ten good seconds clear a strike, and what stops later blames nobody', () => {
  const store = shelf({ [KEY]: 'good', [STRIKES]: '1' }), { k, one } = visit(store);
  one.steps = 600;
  k.keep(one, 1);
  k.stopped(600);
  assert.deepEqual(store.all, { [KEY]: 'good' });
});
test('a game that stops without the save too: it wasn\'t the save, and it comes back', () => {
  const store = shelf({ [KEY]: 'good', [STRIKES]: '2' }), { k, one } = visit(store);
  one.steps = 5;
  one.text = 'a beginning';
  k.keep(one, 1);
  k.stopped(5);
  assert.deepEqual(store.all, { [KEY]: 'good' });
});
test('a page that was ended inside the game leaves its mark, and twice puts the save aside', () => {
  const store = shelf({ [KEY]: 'good' });
  let marked = null;
  visit(store, toy({ load() { marked = store.all[TRYING]; return true; } })).k.enter();
  assert.equal(marked, '1', 'while the save is read');
  assert.equal(store.all[TRYING], '1');
  const { k, one } = visit(store);
  assert.ok(one.got.length === 1 && store.all[STRIKES] === '1' && !(TRYING in store.all));
  k.enter();
  visit(store);
  assert.deepEqual(store.all, { [ASIDE]: 'good' });
  // a healthy one leaves none, and neither does one without a save
  const well = shelf({ [KEY]: 'good' }), v = visit(well);
  v.k.enter();
  v.k.leave();
  assert.deepEqual(well.all, { [KEY]: 'good' });
  const none = shelf();
  visit(none).k.enter();
  assert.deepEqual(none.all, {});
});
test('strikes that somebody else wrote count for nothing', () => {
  for (const odd of ['3', '-1', '1.5', 'x', '', '99999999999', '02']) assert.equal(visit(shelf({ [KEY]: 'good', [STRIKES]: odd })).one.got.length, 1, odd);
});
test('no store, one that throws at everything and one that is full: the game plays, and the console is told once', () => {
  const boom = () => { throw new DOMException('no', 'SecurityError'); };
  for (const store of [null, { getItem: boom, setItem: boom, removeItem: boom }, shelf({}, 10)]) {
    const { k, one, on, said } = visit(store);
    assert.ok(on === one && !one.got.length);
    Object.assign(one, { steps: 1, text: 'good 1' });
    for (const at of [2000, 4000]) k.keep(one, at);
    k.stopped(1);
    assert.ok(said.length === 1 && /no room/.test(said[0]), said.join());
  }
});
test('a save that the game can\'t write leaves the older one', () => {
  const store = shelf({ [KEY]: 'good 1' }), { k, one, said } = visit(store, toy({ save: () => ({ wrong: 'the number best is infinite or none at all' }) }));
  one.steps = 1;
  for (const at of [2000, 4000]) k.keep(one, at);
  assert.equal(store.all[KEY], 'good 1');
  assert.ok(said.length === 1 && /best/.test(said[0]));
});

test('it says whether all of the progress is really in the store', () => {
  const store = shelf({}, KEY.length + 8), { k, one } = visit(store);
  assert.equal(k.keep(one, 1000, true), false, 'before the first step there is nothing');
  Object.assign(one, { steps: 1, text: 'good 1' });
  assert.equal(k.keep(one, 2000, true), true);
  assert.equal(k.keep(one, 2100, true), true, 'nothing new since');
  one.text = 'good but too long';
  assert.equal(k.keep(one, 3000, true), false, 'no room for the new one');
  assert.equal(k.keep(one, 4000, true), false, 'and still none');
  one.save = () => ({ wrong: 'the number best is infinite or none at all' });
  assert.equal(k.keep(one, 5000, true), false);
});
test('bad text and too many bytes are refused in both directions', () => {
  const g = Object.create(Game.prototype);
  g.about = { saves: 'square' };
  let n = 1, freed = 0;
  g.i = { alloc: () => 1, call: (name) => name === 'blood_free' ? ++freed : n, bytes: () => Uint8Array.of(255) };
  assert.match(g.save().wrong, /UTF-8/);
  n = MOST_SAVE + 1;
  assert.ok(g.save().wrong);
  assert.equal(freed, 2);
  assert.equal(g.load('字'.repeat(70000)), false);
  assert.equal(g.load('\ud800'), false);
});

// --- the real page ---
const until = async (what, long = 20000) => { for (const from = Date.now(); Date.now() - from < long;) { if (await what()) return true; await new Promise((r) => { setTimeout(r, 50); }); } return false; };
const running = new Set();
after(() => { for (const c of running) c.kill('SIGKILL'); });
async function serve(g) {
  const c = spawn(process.execPath, [path.join(import.meta.dirname, '../orc.mjs'), 'open', '--json'], { cwd: g.at, ...APART, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, ORC_NO_BROWSER: '1' } });
  running.add(c);
  let out = '';
  const over = new Promise((done) => { c.on('close', () => { running.delete(c); done(); }); });
  const { url } = await new Promise((done, fail) => { c.stdout.on('data', (d) => { out += d; try { done(JSON.parse(out)); } catch { /* not all of it yet */ } }); over.then(() => fail(Error(out))); });
  return { url, end: () => { interrupt(c); return over; } };
}
/** Goes right: `mark` grows with each step. The save is `mark=N` and one of the words that make it misbehave. */
const EXPORTS = `
@export("orc_save")
pub fn c_save(h: u64, mut out: [u8]) -> u32 {
    let g = std.hot.box_take<Game>(h)
    let text = if g.mark > 0 { "mark=\${g.mark}" } else { "" }
    std.hot.box_put(h, move g)
    copy_out(mut out, text)
}
@export("orc_load")
pub fn c_load(h: u64, bytes: [u8]) -> u32 {
    let g = std.hot.box_take<Game>(h)
    let taken: u32 = 0
    if (try std.text.from_utf8_slice(bytes)) is .Ok(text) {
        if text == "trap" { g.mark = g.wants[7].len().to_u32() }
        if text == "half" { g.mark = 77 }
        if text == "late" { g.late = true ; taken = 1 }
        if text == "hang" { g.hang = true ; taken = 1 }
        if text.starts_with("mark=") {
            let parsed: Option<u64> = try std.num.parse_u64(text[5..text.len()].clone())
            if parsed is .Some(n) { g.mark = n.to_u32() ; taken = 1 }
        }
    }
    std.hot.box_put(h, move g)
    taken
}
`;
const saver = (more = () => {}) => game((o) => {
  const { swap } = o;
  swap('game/game.blood', '{"name": "Test square",', '{"name": "Test square", "saves": "square",');
  swap('game/game.blood', '    pub got: u32 = 0\n', '    pub got: u32 = 0\n    pub mark: u32 = 0\n    pub late: bool = false\n    pub hang: bool = false\n');
  swap('game/game.blood', 'if held & RIGHT != 0 { g.x += 0.0625 }', 'if held & RIGHT != 0 { g.mark += 1 }\n    if g.late { g.over = g.wants[7].len().to_u32() }\n    while g.hang { g.steps = (g.steps + 1) % 1000 }');
  swap('game/web.blood', 'place ${g.x}', 'mark ${g.mark}');
  swap('game/web.blood', '\n    6\n}', `\n    6\n}\n${EXPORTS}`);
  more(o);
});
const stored = (page) => page.evaluate(() => Object.fromEntries(Object.entries(localStorage)));
const mark = (page) => page.evaluate(() => (document.querySelector('#loading') ? NaN : Number(/mark (\d+)/.exec(document.querySelector('#words').innerText)?.[1] ?? NaN))).catch(() => NaN);
const press = async (page, until_) => { await page.keyboard.down('ArrowRight'); assert.ok(await until(async () => await mark(page) >= until_), 'it goes on'); await page.keyboard.up('ArrowRight'); await new Promise((r) => { setTimeout(r, 100); }); return mark(page); };

test('a real page: kept, there again after a reload, and written at once when it is hidden or left; ?seed= and ?tool pass it by', async () => {
  const g = saver(), browser = await launch(), o = await serve(g);
  try {
    const context = await browser.newContext({ viewport: { width: 320, height: 180 } }), page = await context.newPage(), wrong = [];
    page.on('pageerror', (e) => wrong.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') wrong.push(m.text()); });
    await page.goto(o.url);
    assert.ok(await until(async () => await mark(page) === 0));
    assert.deepEqual(await stored(page), {}, 'nothing to keep, nothing written');
    const first = await press(page, 3);
    assert.ok(await until(async () => (await stored(page))[KEY] === `mark=${first}`), JSON.stringify(await stored(page)));
    await page.reload();
    assert.ok(await until(async () => await mark(page) === first), 'it is there again');
    // no second goes by between the change and the end of the visit
    const hidden = await page.evaluate(async (key) => {
      dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight' }));
      const words = () => Number(/mark (\d+)/.exec(document.querySelector('#words').innerText)[1]), from = words();
      while (words() < from + 3) await new Promise((r) => { requestAnimationFrame(r); });
      dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight' }));
      for (let i = 0; i < 3; i++) await new Promise((r) => { requestAnimationFrame(r); });
      const real = Storage.prototype.setItem, writes = [];
      Storage.prototype.setItem = function set(k, v) { if (k === key) writes.push(v); real.call(this, k, v); };
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
      Storage.prototype.setItem = real;
      return { is: localStorage.getItem(key), mark: words(), writes: writes.length };
    }, KEY);
    assert.equal(hidden.is, `mark=${hidden.mark}`);
    await page.reload();
    assert.ok(await until(async () => await mark(page) === hidden.mark));
    const last = await press(page, hidden.mark + 3);
    await page.goto('about:blank');
    for (const [query, is] of [['?seed=7', 0], ['', last]]) {
      await page.goto(o.url + query);
      assert.ok(await until(async () => await mark(page) === is), `${query || 'without a seed'}: ${await mark(page)} and not ${is}`);
    }
    await page.goto(`${o.url}?seed=7`);
    assert.ok(await until(async () => await mark(page) === 0));
    await press(page, 3);
    await page.goto(`${o.url}?tool`);
    const tool = await page.evaluate(async () => { const orc = await window.orc; await orc.draw(); return document.querySelector('#words').innerText; });
    assert.match(tool, /mark 0/);
    assert.deepEqual(await stored(page), { [KEY]: `mark=${last}` }, 'neither of them writes');
    assert.deepEqual(wrong, []);
  } finally { await browser.close(); await o.end(); g.end(); }
});

test('a real page: whatever lies in the store, a game begins', async () => {
  const g = saver(), browser = await launch(), o = await serve(g);
  try {
    const context = await browser.newContext({ viewport: { width: 320, height: 180 } }), page = await context.newPage();
    const lies = async (what) => { await page.goto(`${o.url}?seed=1`); await page.evaluate(([k, v]) => { localStorage.clear(); localStorage.setItem(k, v); }, [KEY, what]); }, comes = async (what) => { await lies(what); await page.goto(o.url); };
    for (const bad of ['trap', 'half', '', 'x', '\u0000', 'mark', '{"mark":5}', 'orc-save 1 1\nend 0\n']) {
      await comes(bad);
      assert.ok(await until(async () => await mark(page) === 0), JSON.stringify(bad));
      assert.ok(await page.locator('#stop').isHidden());
      assert.equal((await stored(page))[ASIDE], bad);
      await press(page, 2);
    }
    // some browsers let another page of the address write as much as this
    await comes('x'.repeat(4.5e6));
    assert.ok(await until(async () => await mark(page) === 0));
    assert.deepEqual(await stored(page), {});
    // it is taken and stops the game a moment later: the third visit is without it
    await comes('late');
    for (const visits of [1, 2]) {
      assert.ok(await until(async () => /stopped/.test(await page.locator('#stop').innerText())), `visit ${visits}`);
      await page.goto(o.url);
    }
    assert.ok(await until(async () => await mark(page) === 0));
    assert.equal((await stored(page))[ASIDE], 'late');
    // a file that doesn't come is the line's fault: the save stays, however often
    await context.route('**/colours.txt', (r) => r.abort());
    await comes('late');
    for (const visits of [1, 2, 3]) {
      assert.ok(await until(async () => /stopped/.test(await page.locator('#stop').innerText())), `visit ${visits}`);
      assert.deepEqual(await stored(page), { [KEY]: 'late' });
      await page.goto(o.url);
    }
    await context.unroute('**/colours.txt');
    // it never comes back: the page has to be ended from outside, as a browser does it
    await lies('hang');
    await page.close();
    for (let visits = 0; visits < 2; visits++) {
      const own = await context.newPage(), line = await context.newCDPSession(own), gone = new Promise((done) => { own.once('crash', done); });
      own.goto(o.url).catch(() => {});
      const silent = () => Promise.race([own.evaluate(() => false).catch(() => false), new Promise((r) => { setTimeout(r, 5000, true); })]);
      assert.ok(await until(silent, 40000), 'it answers nobody any more');
      line.send('Page.crash').catch(() => {});
      await gone;
      await own.close();
    }
    const last = await context.newPage();
    await last.goto(o.url);
    assert.ok(await until(async () => await mark(last) === 0), JSON.stringify(await stored(last).catch(String)));
    assert.equal((await stored(last))[ASIDE], 'hang');
  } finally { await browser.close(); await o.end(); g.end(); }
});

test('a real page: a store that refuses everything stops nothing, and a game that doesn\'t save leaves it alone', async () => {
  const [g, plain] = [saver(), game()], browser = await launch(), [o, p] = [await serve(g), await serve(plain)];
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
    await page.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('no', 'SecurityError'); } }); });
    await page.goto(o.url);
    assert.ok(await until(async () => await mark(page) === 0));
    await press(page, 3);
    await new Promise((r) => { setTimeout(r, 1200); });
    assert.ok(await page.locator('#stop').isHidden());
    const other = await browser.newPage({ viewport: { width: 320, height: 180 } });
    await other.addInitScript(() => { window.touched = []; for (const f of ['getItem', 'setItem', 'removeItem']) { const real = Storage.prototype[f]; Storage.prototype[f] = function own(...a) { window.touched.push(a[0]); return real.apply(this, a); }; } });
    await other.goto(p.url);
    assert.ok(await until(() => other.evaluate(() => !document.querySelector('#loading'))));
    await new Promise((r) => { setTimeout(r, 1200); });
    await other.evaluate(() => { dispatchEvent(new Event('pagehide')); });
    assert.deepEqual(await other.evaluate(() => window.touched.filter((k) => k.startsWith('orc save'))), []);
  } finally { await browser.close(); await o.end(); await p.end(); g.end(); plain.end(); }
});

test('one export without the other, a save without exports and an odd name are each told', async () => {
  const half = saver(({ swap }) => swap('game/web.blood', '@export("orc_load")\n', '')), none = game(({ swap }) => swap('game/game.blood', '{"name": "Test square",', '{"name": "Test square", "saves": "square",'));
  const odd = saver(({ swap }) => swap('game/game.blood', '"saves": "square"', '"saves": "My Square"'));
  try {
    const module_ = async (g) => { const { bytes, problems } = await build(g.at); assert.ok(bytes, JSON.stringify(problems)); return new WebAssembly.Module(bytes); };
    assert.match(lacks(await module_(half))[0].what, /orc_save without orc_load/);
    const n = await module_(none), m = await module_(odd);
    assert.throws(() => new Game(n), (e) => /does not export orc_save/.test(e.message) && /web\.blood/.test(e.fix));
    assert.throws(() => new Game(m), (e) => /My Square/.test(e.message) && /small letters/.test(e.fix));
  } finally { for (const g of [half, none, odd]) g.end(); }
});

import { proveSave, written } from '../lib/prove-save.mjs';

const saved = 'orc-save 1 1\nlevel 2\ncoins 1\nend 2\n';
test('the game takes its own save and survives damaged ones in fresh instances', async () => {
  const tried = [], freed = [];
  const fresh = () => ({
    i: {}, load(text) { tried.push(text); return text === saved; }, save: () => ({ text: saved }),
    settle() {}, step() {}, problem() { return ''; }, free() { freed.push(this); },
  });
  assert.equal(await proveSave(saved, fresh), undefined);
  assert.equal(tried[0], saved);
  assert.ok(tried.includes(saved.slice(0, -1)) && tried.some((t) => t.includes('level -1')) && tried.some((t) => t.includes('coins word')));
  assert.equal(new Set(freed).size, tried.length);
  assert.equal(await proveSave('', () => assert.fail()), undefined);
  assert.throws(() => written({ save: () => ({ wrong: 'best is infinite' }) }), /best is infinite/);
  await assert.rejects(proveSave(saved, () => ({ ...fresh(), load: () => false })), /refused its own save/);
  assert.match(await proveSave(saved, () => ({ ...fresh(), save: () => ({ text: 'different' }) })), /different save/);
  await assert.rejects(proveSave(saved, () => ({
    ...fresh(), load(text) { this.bad = text.includes('level -1'); return true; },
    step() { if (this.bad) throw new GameError('trap'); },
  })), /level set to -1.*trap/);
});

test('orc play tries the save after a clean replay and tells a load that traps', async () => {
  for (const bad of [false, true]) {
    const g = saver(({ swap, write }) => {
      if (bad) swap('game/web.blood', 'text == "trap"', 'text == "mark=6"');
      write('plays/save.play', 'hold right 6\nexpect steps = 6\n');
    });
    try {
      const { json } = await g.orc('play', 'save', '--json');
      assert.equal(json.verdict, bad ? 'fail' : 'pass', JSON.stringify(json));
      if (bad) assert.match(json.problems[0].what, /orc_load/);
    } finally { g.end(); }
  }
});
