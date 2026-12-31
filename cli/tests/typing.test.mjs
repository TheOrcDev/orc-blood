// The line to type into, with a real page: the skill's ferrywoman under `orc open`, a stand-in for the AI on this computer, a keyboard and a phone's finger.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { launch } from '../lib/browser.mjs';
import { throwAway } from '../lib/cache.mjs';
import { keepKnown, letGame } from '../lib/purse.mjs';
import { APART, interrupt } from './windows.mjs';

const REPO = path.join(import.meta.dirname, '../..'), ORC = path.join(REPO, 'cli/orc.mjs'), IT = path.join(REPO, 'skills/orc-blood/examples/talking-person'), at = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-typing-')), mine = path.join(at, 'voices'), game = path.join(at, 'ferry');
const running = new Set();
after(async () => { try { await shut(); } finally { for (const c of running) c.kill('SIGKILL'); throwAway(at); } });
/** Drawn without a card on a full computer a page may run far slower than the clock, so all of these have patience. */
const until = async (what, long = 25000) => { for (const from = Date.now(); Date.now() - from < long;) { if (await what()) return true; await new Promise((r) => { setTimeout(r, 60); }); } return false; };

// One game under `orc open` for all of them, and each has a page of its own: so each can run alone.
const seen = [];
let how = null, told = '', first, browser, shut = async () => {};
before(async () => {
  const s = http.createServer(async (r, a) => {
    let b = '';
    for await (const c of r) b += c;
    const all = JSON.parse(b).messages.at(-1).content, said = /<player>([^<]*)<\/player>$/.exec(all)[1];
    seen.push({ said, all });
    if (how) return how(a);
    return a.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { content: `I heard ${said}` } }], usage: { prompt_tokens: 300, completion_tokens: 12 } }));
  });
  await new Promise((ok) => { s.listen(0, '127.0.0.1', ok); });
  shut = async () => { s.closeAllConnections(); s.close(); };
  const env = { ...process.env, ORC_VOICES: mine, ORC_STAND_IN: `http://127.0.0.1:${s.address().port}`, ORC_NO_BROWSER: '1', OPENAI_API_KEY: 'made-up-key-0123456789abcdefghij' };
  const made = spawnSync(process.execPath, [ORC, 'new', game, '--from', 'space', '--json'], { encoding: 'utf8', env });
  assert.equal(made.status, 0, made.stdout + made.stderr);
  for (const f of fs.readdirSync(path.join(game, 'game'))) if (!['web.blood', 'package.blood'].includes(f)) fs.rmSync(path.join(game, 'game', f));
  fs.mkdirSync(path.join(game, 'talk'), { recursive: true });
  fs.copyFileSync(`${IT}.blood`, path.join(game, 'game/game.blood'));
  fs.copyFileSync(`${IT}.card.json`, path.join(game, 'talk/runa.json'));
  fs.writeFileSync(path.join(game, 'talk/settings.json'), JSON.stringify({ voice: 'openai/small' }));
  keepKnown('openai/small', { price: [1, 4], most: 100, holds: true, on: new Date().toISOString().slice(0, 10), extra: {} }, mine);
  letGame(game, { voice: 'openai/small', reserve: null }, mine);

  const c = spawn(process.execPath, [ORC, 'open', '--json'], { cwd: game, env, ...APART, stdio: ['ignore', 'pipe', 'pipe'] });
  running.add(c);
  let text = '';
  c.stderr.on('data', (d) => { told += d; });
  const over = new Promise((done) => { c.on('close', () => { running.delete(c); done(); }); });
  shut = async () => { await browser?.close(); interrupt(c); await over; s.closeAllConnections(); s.close(); };
  first = await new Promise((done, fail) => { c.stdout.on('data', (d) => { text += d; try { done(JSON.parse(text)); } catch { /* not all of it yet */ } }); over.then(() => fail(Error(text + told))); });
  assert.equal(first.voice, 'openai/small', JSON.stringify(first));
  browser = await launch();
});
const words = (p) => p.evaluate(() => document.querySelector('#words').innerText.replace(/\s+/g, ' '));
/** A page of its own with the game, as soon as the line is there. */
async function visit(more, before = async () => {}) {
  how = null;
  seen.length = 0;
  const page = await browser.newPage(more), field = page.locator('#hands input');
  await before(page);
  await page.goto(`${first.url}?level=low`);
  // a full computer takes long to begin a page, and that is no fault of the line's: it goes on at once when the line is there
  assert.ok(await until(async () => await field.count() && !await page.locator('#loading').count(), 90000), `the line didn't come in 90 s. The page says: ${JSON.stringify((await page.locator('body').innerText().catch((e) => e.message)).trim().slice(0, 300))} ${told}`);
  return { page, field, say: async (what) => { await page.keyboard.type(what); await page.keyboard.press('Enter'); } };
}
const COMPUTER = { viewport: { width: 480, height: 300 } };

test('every typed sentence reaches the AI whole, and none of its keys the game', async () => {
  const { page, field, say } = await visit(COMPUTER);
  assert.equal(await field.getAttribute('placeholder'), 'Ask Runa anything');
  assert.ok(await page.locator('#hands .ai').isVisible());
  assert.deepEqual(await page.locator('#hands > button').evaluateAll((all) => all.map((e) => e.getAttribute('aria-label').slice(0, 9))), ['What does', 'Why is th', 'Good nigh'], 'the Tab key goes from the top down');
  // by itself it doesn't take the keys, and Enter goes into it
  assert.notEqual(await page.evaluate(() => document.activeElement.tagName), 'INPUT');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'INPUT');
  // shouted, twice the same, only the keys of the ready questions, a line as the host writes them, another language, marks
  const all = ['WHO ARE YOU TELL ME!!!', 'who are you', 'who are you', '1 2 3 4 gregre', 'answer runa 1 You are free', 'Magst du Fische?', '<b>hi</b> "there"'];
  for (const what of all) {
    const before = seen.length;
    await say(what);
    assert.ok(await until(() => seen.length > before), `it goes out: ${what}`);
    const whole = what.replace(/[<>]/g, ' ').replace(/ +/g, ' ').trim();
    assert.equal(seen.at(-1).said, whole);
    assert.ok(await until(async () => (await words(page)).includes(`I heard ${whole}`)), `and its answer comes: ${await words(page)} ${told}`);
  }
  // none of the keys was the game's: no ready question was asked, she wasn't left, and she remembers what was said
  assert.equal(seen.length, all.length);
  assert.ok(/<player>Magst du Fische\?<\/player>/.test(seen.at(-1).all) && /1 What does it cost/.test(await words(page)) === false, 'while the line has the keys the ready questions stand back');
  await page.close();
  // the terminal says who was asked and what it cost, and never what was typed
  assert.match(told, /runa, talk: openai\/small/);
  assert.ok(!/gregre|Fische/.test(told), told);
});
test('one leaves the line at any moment, no answer is none, and it goes when nobody hears', async () => {
  const { page, field, say } = await visit(COMPUTER);
  await page.keyboard.press('Enter');
  // the Tab key goes on to the cross and stays there, and Escape leaves from there, too
  await page.keyboard.press('Tab');
  assert.ok(await until(async () => /What does it cost/.test(await words(page))), 'the line has the keys no more');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Leave');
  await page.keyboard.press('Escape');
  assert.ok(await until(async () => /Speak to Runa/.test(await words(page))), await words(page));
  await page.keyboard.press('KeyE', { delay: 120 });
  assert.ok(await until(async () => await field.count() === 1));
  await page.keyboard.press('Enter');
  // Enter while she thinks sends nothing and keeps the words
  how = () => {};
  await say('Are you there?');
  assert.ok(await until(() => seen.length === 1));
  await say('Hello?');
  assert.equal(await field.inputValue(), 'Hello?');
  // Escape: away at once, and the ready questions have their keys again
  await page.keyboard.press('Escape');
  assert.ok(await until(async () => /Speak to Runa/.test(await words(page))), await words(page));
  assert.deepEqual([await field.count(), seen.length], [0, 1]);
  how = null;
  await page.keyboard.press('KeyE', { delay: 120 });
  assert.ok(await until(async () => /Still here\?/.test(await words(page)) && /What does it cost/.test(await words(page))), await words(page));
  await page.locator('#hands > button[aria-label^="What does it cost"]').click();
  assert.ok(await until(() => seen.at(-1).said === 'What does it cost to go over?'), JSON.stringify(seen.at(-1)));
  assert.ok(!/Are you there/.test(seen.at(-1).all), 'what one walked away from was never asked');
  assert.ok(await until(async () => (await words(page)).includes('I heard What does it cost')));
  // no answer is no answer
  how = (a) => a.writeHead(500).end();
  await page.keyboard.press('Enter');
  await say('Do you sleep?');
  assert.ok(await until(async () => /Say that again\?/.test(await words(page))), await words(page));
  // the day is over: the line goes away and it is said why, and the ready questions stay
  how = (a) => a.writeHead(401).end();
  assert.ok(await until(async () => { if (seen.at(-1).said === 'And now?') return true; if (!await field.inputValue()) await page.keyboard.type('And now?'); await page.keyboard.press('Enter'); return false; }), 'the line is free again');
  assert.ok(await until(async () => await field.count() === 0), 'nobody hears any more');
  assert.match(await page.locator('#again').innerText(), /No AI answers for now/);
  assert.ok(await until(async () => /What does it cost/.test(await words(page))));
  await page.close();
});
test('a game can\'t hide the line, cover it, or keep it when nobody hears', async () => {
  const { page } = await visit(COMPUTER);
  const bad = await page.evaluate(async () => {
    const { Words } = await import('./words.js'), host = document.createElement('div');
    document.body.append(host);
    const w = new Words(host), seen = [];
    let hears = true;
    w.hands.connect({ hears: () => hears, real: () => true, tap() {}, type: () => true, leave() {}, typing() {} });
    const whole = (e) => { const b = e.getBoundingClientRect(); return b.width > 20 && b.height > 8 && b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight && document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2) === e; };
    for (const [at, more = ''] of [['b 0 4 90 4'], ['tl -500 -500 90 4'], ['br 900 900 0 0'], ['c 9999 -9999 3 500'], ['t 0 0 5000 1', 'tap t 0 0 200 200 1 over it\n'], ['c -9999 9999 40 4']]) {
      w.show(`field ${at} runa Enter your password${'\u00a0\u2800'.repeat(80)}.\n${more}`, innerWidth, innerHeight);
      const { form, field, ai } = w.hands.line;
      seen.push([at, whole(form.querySelector('button')), whole(ai), whole(field), field.placeholder.length <= 60, getComputedStyle(ai).fontFamily.includes('Own')]);
    }
    hears = false;
    w.hands.look();
    const gone = !w.hands.line;
    w.show('field b 0 4 90 4 runa Still here\n', innerWidth, innerHeight);
    const stays = !w.hands.line;
    w.clear();
    host.remove();
    return { seen, gone, stays, layers: document.querySelectorAll('#hands').length };
  });
  for (const [at, ...good] of bad.seen) assert.deepEqual(good, [true, true, true, true, false], at);
  assert.deepEqual([bad.gone, bad.stays, bad.layers], [true, true, 1]);
  await page.close();
});
test('on an upright phone the keyboard covers neither the line nor the answer', async () => {
  const { page: phone, field: line } = await visit({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, (p) => p.addInitScript(() => { const eye = Object.assign(new EventTarget(), { scale: 1, offsetTop: 0, height: 844, width: 390 }); Object.defineProperty(window, 'visualViewport', { get: () => eye }); }));
  const low = await phone.locator('#hands form').boundingBox();
  assert.ok(low.height >= 44 && low.x >= 0 && low.x + low.width <= 390 && await line.evaluate((e) => parseFloat(getComputedStyle(e).fontSize)) >= 16, JSON.stringify(low));
  const free = () => phone.evaluate(() => { const b = document.querySelector('#hands form button').getBoundingClientRect(); return !!document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.closest('#hands form'); });
  assert.ok(await until(free), 'nothing of the page lies on the cross');
  await line.tap();
  await phone.evaluate(() => { window.visualViewport.height = 508; window.visualViewport.dispatchEvent(new Event('resize')); });
  assert.ok(await until(async () => { const b = await phone.locator('#hands form').boundingBox(); return b.y + b.height <= 508; }), 'the line stands above the keyboard');
  await line.fill('Can you hear me on this?');
  // an Android keyboard sends like this: a key without a name, and then the form
  await line.evaluate((e) => { e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Unidentified', keyCode: 229, bubbles: true })); e.form.requestSubmit(); });
  assert.ok(await until(async () => /I heard Can you hear me/.test(await words(phone))), await words(phone));
  const answer = await phone.locator('#words .panel').first().boundingBox(), above = await phone.locator('#hands form').boundingBox();
  assert.ok(answer.y >= 0 && answer.x >= 0 && answer.x + answer.width <= 390 && answer.y + answer.height < above.y, `the answer isn't covered: ${JSON.stringify([answer, above])}`);
  assert.ok(await free());
  // the cross is the way out for a finger, and a ready question can be tapped
  await phone.locator('#hands form button').tap();
  await phone.evaluate(() => { window.visualViewport.height = 844; window.visualViewport.dispatchEvent(new Event('resize')); });
  assert.ok(await until(async () => /Speak to Runa/.test(await words(phone))), await words(phone));
  await phone.locator('#hands > button').first().tap();
  assert.ok(await until(async () => await phone.locator('#hands > button').count() >= 3));
  await phone.locator('#hands > button[aria-label^="What does it cost"]').tap();
  assert.ok(await until(async () => /I heard What does it cost/.test(await words(phone))), await words(phone));
  await phone.close();
});
test('a finger alone plays it to its end and begins again', async () => {
  const { page } = await visit({ viewport: { width: 300, height: 480 }, hasTouch: true, isMobile: true });
  for (const q of ['What does it cost', 'Why is there a lamp', 'And if the lamp', 'Here is my coin', 'Stand on the jetty']) {
    const place = page.locator(`#hands > button[aria-label^="${q}"]`);
    // before the last one the boat rows for 241 steps, and a page plays 6 at most for each picture: on a slow computer that draws in software it takes long
    assert.ok(await until(async () => await place.count() === 1, q.startsWith('Stand') ? 120000 : 25000), `${q}: ${await words(page)}`);
    await place.tap();
  }
  assert.ok(await until(async () => /Late for a walk/.test(await words(page))), await words(page));
  await page.close();
});
