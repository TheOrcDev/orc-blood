// orc talk try: says what it may cost before it asks anybody, spends nothing without a yes, and refuses a model that minds no limit.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { throwAway } from '../lib/cache.mjs';
import { voiceOf } from '../lib/gateways.mjs';
import { Purse, keepKeys, knownVoices } from '../lib/purse.mjs';
import { forecast, priceOf, readPrice, tryVoice } from '../lib/try-voice.mjs';
import { voiceIn } from '../lib/voices.mjs';

const KEY = 'made-up-key-0123456789abcdefghij', at = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-try-')), ORC = path.join(import.meta.dirname, '../orc.mjs');
after(() => throwAway(at));
let many = 0;
const folder = () => { const f = path.join(at, `f${many += 1}`); fs.mkdirSync(f); return f; };
const LISTS = {
  neon: { neon: { models: { m: { cost: { input: 1.4, output: 4.4 }, limit: { output: 1000 } }, free: { cost: { input: 0, output: 0 } }, constructor: undefined } } },
  openrouter: { data: [{ id: 'z/m', pricing: { prompt: '0.0000014', completion: '0.0000044' }, top_provider: { max_completion_tokens: 1000 } }] },
  vercel: { data: [{ id: 'z/m', pricing: { input: '0.0000014', output: '0.0000044' }, max_tokens: 1000 }] },
};
async function standIn(t, how) {
  const seen = [], s = http.createServer(async (r, a) => {
    let b = '';
    for await (const c of r) b += c;
    const list = /^\/prices\/(\w+)$/.exec(r.url);
    if (list) { seen.push({ list: list[1], head: r.headers }); a.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(LISTS[list[1]])); return; }
    const body = JSON.parse(b), x = how(body);
    seen.push({ body });
    if (!x) return;      // it never answers
    a.writeHead(x[0], { 'content-type': 'application/json' }).end(JSON.stringify(x[1] ?? {}));
  });
  await new Promise((ok) => { s.listen(0, '127.0.0.1', ok); });
  t.after(() => { s.closeAllConnections(); s.close(); });
  return { seen, calls: () => seen.filter((x) => x.body).length, address: `http://127.0.0.1:${s.address().port}` };
}
const chat = (text, out) => [200, { choices: [{ message: { content: text } }], usage: { prompt_tokens: 100, completion_tokens: out } }];
/** A model that keeps to its limit. `thinks`: so many tokens go into thinking first, if it may think. */
const model = ({ thinks = 0, refuses = [] } = {}) => (b) => {
  if (refuses.includes(b.reasoning_effort ?? 'nothing')) return [400];
  const need = (b.reasoning_effort === 'none' ? 0 : thinks) + 12, hard = /round table/.test(b.messages[1].content);
  return hard || need > b.max_tokens ? chat('', b.max_tokens) : chat('Morning. She runs again since yesterday.', need);
};
const NEON = { NEON_AI_GATEWAY_TOKEN: KEY, NEON_AI_GATEWAY_BASE_URL: 'https://ab.neon.tech' }, PRICE = { price: [1.4, 4.4], out: 1000, from: 'a list' };

test('the price comes from the gateway\'s own list, without a key, or it isn\'t believed', async (t) => {
  const g = await standIn(t, model());
  for (const name of ['neon/m', 'openrouter/z/m', 'vercel/z/m']) assert.deepEqual((({ price, out }) => [price, out])(await priceOf(voiceOf(name), g.address)), [[1.4, 4.4], 1000], name);
  assert.ok(g.seen.every((s) => !s.head.authorization && !s.head.cookie));
  for (const [name, why] of [['neon/nobody', /no model called nobody/], ['neon/constructor', /no model/], ['neon/free', /no price/], ['openai/m', /no price list/], ['anthropic/m', /no price list/]]) assert.match((await priceOf(voiceOf(name), g.address)).why, why, name);
  assert.match((await priceOf(voiceOf('neon/m'), 'http://127.0.0.1:1')).why, /can't be read/);
  assert.match((await priceOf(voiceOf('neon/m'), 'http://example.com')).why, /isn't on this computer/);
  assert.deepEqual(readPrice('1.40, 4.40'), [1.4, 4.4]);
  for (const bad of ['', '1', '0,4', '0.0000000001,0.0000000001', '0.0009,1', '1,2,3', '-1,2', 'a,b', '1,Infinity', '1,99999']) assert.equal(readPrice(bad), null, bad);
});
test('it finds the setting with the least thinking and the room an answer needs', async (t) => {
  for (const [how, extra, most, calls] of [
    [{}, { reasoning_effort: 'none' }, 160, 4],
    [{ refuses: ['none'] }, { reasoning_effort: 'low' }, 160, 5],
    [{ refuses: ['none', 'low'] }, {}, 160, 6],
    [{ refuses: ['none'], thinks: 300 }, { reasoning_effort: 'low' }, 700, 6],
  ]) {
    const g = await standIn(t, model(how)), booked = [], over = [], r = await tryVoice(voiceOf('neon/m', g.address), NEON, PRICE, { take: (d) => { booked.push(d); return true; }, more: (d) => { over.push(d); return true; } });
    assert.ok(r.ok, r.why);
    assert.deepEqual([r.what.extra, r.what.most, r.what.holds, g.calls(), r.answers.length], [extra, most, true, calls, 3], JSON.stringify(how));
    // each call was booked before it was made, for more than it cost
    assert.deepEqual([booked.length, over.length], [calls, 0]);
    assert.ok(booked.reduce((a, b) => a + b, 0) > r.dollars);
    const f = forecast(PRICE);
    assert.ok(r.dollars < f.most && f.usual < f.most);
  }
});
test('a model that minds no limit is refused after its first answer, and within the worst that was said', async (t) => {
  const g = await standIn(t, () => chat('So let me think ..', 1000)), r = await tryVoice(voiceOf('neon/m', g.address), NEON, PRICE);
  assert.deepEqual([r.ok, r.why, g.calls()], [false, 'limit', 1]);
  assert.ok(r.dollars <= forecast(PRICE).most);
  // only when it talks, and not at the first question
  const later = await standIn(t, (b) => (/round table/.test(b.messages[1].content) ? chat('', 40) : chat('On and on.', 1000))), l = await tryVoice(voiceOf('neon/m', later.address), NEON, PRICE);
  assert.deepEqual([l.ok, l.why, later.calls()], [false, 'limit', 2]);
  assert.ok(l.dollars <= forecast(PRICE).most);
  // or hides it behind an answer with nothing in it
  const hidden = await standIn(t, (b) => (/round table/.test(b.messages[1].content) ? chat('', 40) : b.max_tokens === 160 ? chat('', 1000) : chat('Morning.', 20))), h = await tryVoice(voiceOf('neon/m', hidden.address), NEON, PRICE);
  assert.deepEqual([h.ok, h.why, hidden.calls()], [false, 'limit', 2]);
  assert.ok(h.dollars <= forecast(PRICE).most);
});
test('an answer that is dearer than its length allows ends the trial at once, and all of it is written down', async (t) => {
  const over = [], g = await standIn(t, () => [200, { choices: [{ message: { content: 'Morning.' } }], usage: { prompt_tokens: 100, completion_tokens: 15, cost: 0.5 } }]), r = await tryVoice(voiceOf('openrouter/m', g.address), { OPENROUTER_API_KEY: KEY }, PRICE, { more: (d) => { over.push(d); return true; } });
  assert.deepEqual([r.ok, r.why, g.calls(), over.length], [false, 'dear', 1, 1]);
  // what was booked before it, and what is written down after it, are together what it cost
  assert.ok(over[0] > 0.49 && over[0] < 0.5 && Math.abs(r.dollars - 0.5) < 1e-9, `${over[0]}`);
});
test('each question carries its limit, and a model that runs on is cut off, counted in full, and ends the day', async (t) => {
  const asked = [];
  let closed = 0;
  const s = http.createServer(async (r, a) => {
    let b = '';
    for await (const c of r) b += c;
    if (/^\/prices/.test(r.url)) { a.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ neon: { models: { m: { cost: { input: 1.4, output: 4.4 }, limit: { output: 500000 } } } } })); return; }
    asked.push(JSON.parse(b));
    a.on('close', () => { closed += 1; });
    a.writeHead(200, { 'content-type': 'text/event-stream' });
    while (!a.destroyed) { a.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'and on and on '.repeat(10) } }] })}\n\n`); await new Promise((ok) => { setTimeout(ok, 5); }); }
  });
  await new Promise((ok) => { s.listen(0, '127.0.0.1', ok); });
  t.after(() => { s.closeAllConnections(); s.close(); });
  const address = `http://127.0.0.1:${s.address().port}`, mine = folder(), game = gameWith({ voice: 'neon/m' }), purse = new Purse(mine);
  keepKeys('neon', NEON, mine);
  const before = await orc(game, mine, address, 'talk', 'try');
  assert.ok(before.json.most > 2 && before.json.usual < 0.1 && asked.length === 0);
  assert.match(before.json.problems[0].fix, /person whose key and money.*never an agent's own/);
  const r = await orc(game, mine, address, 'talk', 'try', '--yes');
  assert.equal(r.json.verdict, 'fail');
  assert.match(r.json.problems[0].what, /minds no limit.*cut off/);
  assert.deepEqual([asked.length, asked[0].max_tokens, asked[0].stream], [1, 40, true]);
  assert.ok(closed >= 1, 'the line is hung up');
  // shown as it was booked, above the dollar of the day and not above the worst that was named
  assert.ok(r.json.today > 2 && r.json.today === Number(purse.spent().toFixed(6)) && r.json.booked <= before.json.most && r.json.limit === 1, JSON.stringify(r.json));
  // and the next question of this day is refused, whoever asks it
  const next = await orc(game, mine, address, 'talk', 'try', '--yes');
  assert.match(next.json.problems[0].what, /leaves no room/);
  assert.deepEqual([asked.length, purse.take(0.000001)], [1, false]);
});
test('a long silence before the limit has shown itself counts in full, and after that only as it was booked', async (t) => {
  const over = [], quiet = await standIn(t, () => null), a = await tryVoice(voiceOf('neon/m', quiet.address), NEON, PRICE, { wait: 300, more: (d) => { over.push(d); return true; } });
  assert.deepEqual([a.ok, a.why, over.length], [false, 'slow', 1]);
  assert.ok(a.dollars <= forecast(PRICE).most && a.dollars > 0.0044, `${a.dollars}`);
  const later = await standIn(t, (b) => (/round table/.test(b.messages[1].content) ? chat('', 40) : null)), more = [], b = await tryVoice(voiceOf('neon/m', later.address), NEON, PRICE, { wait: 300, more: (d) => { more.push(d); return true; } });
  assert.deepEqual([b.ok, b.why, more.length], [false, 'slow', 0]);
});
test('whatever fails, it stops, and says it in a word', async (t) => {
  for (const [how, why, calls] of [[() => [401], 'key', 1], [() => [429], 'full', 1], [() => [500], 'broken', 1], [() => [400], 'refused', 3], [() => [200, { choices: [] }], 'broken', 1]]) {
    const g = await standIn(t, how), r = await tryVoice(voiceOf('neon/m', g.address), NEON, PRICE);
    assert.deepEqual([r.ok, r.why, g.calls()], [false, why, calls]);
  }
  const g = await standIn(t, model());
  assert.equal((await tryVoice(voiceOf('neon/m', g.address), NEON, PRICE, { take: () => false })).why, 'day');
  assert.equal(g.calls(), 0);
  const dear = await standIn(t, () => chat('', 1000));
  assert.equal((await tryVoice(voiceOf('neon/m', dear.address), NEON, PRICE, { more: () => false })).why, 'book');
});

/** The command itself, in a game's folder, as an agent calls it: nobody sits at a terminal. */
const orc = (game, mine, address, ...args) => new Promise((done) => {
  const c = spawn(process.execPath, [ORC, ...args, '--json'], { cwd: game, env: { ...process.env, ORC_VOICES: mine, ORC_STAND_IN: address }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', err = '';
  c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { err += d; });
  c.on('close', (code) => done({ code, json: JSON.parse(out), all: out + err }));
});
const gameWith = (settings) => { const g = folder(); fs.mkdirSync(path.join(g, 'talk')); fs.mkdirSync(path.join(g, 'game')); fs.writeFileSync(path.join(g, 'workspace.blood'), ''); fs.writeFileSync(path.join(g, 'game/package.blood'), ''); fs.writeFileSync(path.join(g, 'talk/settings.json'), JSON.stringify(settings)); return g; };
test('without a yes nothing is asked and nothing spent; with it the game may speak, and only this one', async (t) => {
  const g = await standIn(t, model()), mine = folder(), game = gameWith({ voice: 'neon/m' }), other = gameWith({ voice: 'neon/m' });
  assert.match((await orc(game, mine, g.address, 'talk', 'try')).json.problems[0].what, /no key for neon/);
  keepKeys('neon', NEON, mine);
  const asked = await orc(game, mine, g.address, 'talk', 'try');
  assert.deepEqual([asked.code, asked.json.verdict, g.calls(), new Purse(mine).spent()], [2, 'void', 0, 0]);
  assert.ok(asked.json.usual > 0 && asked.json.most > asked.json.usual);
  const done = await orc(game, mine, g.address, 'talk', 'try', '--yes');
  assert.equal(done.json.verdict, 'pass', done.all);
  assert.equal(g.calls(), 4);
  // the book keeps the dearest that each question could have been: just what was named as usual before the yes
  assert.ok(Math.abs(new Purse(mine).spent() - asked.json.usual) < 1e-5, `${new Purse(mine).spent()} and ${asked.json.usual}`);
  assert.ok(done.json.tried[0].dollars < asked.json.usual && done.json.booked === done.json.today);
  assert.ok(knownVoices(mine)['neon/m'].holds);
  assert.ok(voiceIn(game, { folder: mine }).ready && !voiceIn(other, { folder: mine }).ready);
  // another game with a voice that is known already: no call, only the user's word
  assert.equal((await orc(other, mine, g.address, 'talk', 'try')).json.verdict, 'void');
  assert.ok(!voiceIn(other, { folder: mine }).ready);
  assert.equal((await orc(other, mine, g.address, 'talk', 'try', '--yes')).json.verdict, 'pass');
  assert.deepEqual([g.calls(), voiceIn(other, { folder: mine }).ready], [4, true]);
  for (const r of [asked, done]) assert.ok(!r.all.includes(KEY));
});
test('a book that breaks in the middle of a trial ends it with a sentence, and gives no permission', async (t) => {
  const mine = folder(), game = gameWith({ voice: 'neon/m' }), g = await standIn(t, () => { const p = new Purse(mine), day = p.today(), n = p.last().n; fs.writeFileSync(path.join(day, String(n + 1)), 'broken'); return chat('', 1000); });
  keepKeys('neon', NEON, mine);
  const r = await orc(game, mine, g.address, 'talk', 'try', '--yes');
  assert.deepEqual([r.code, r.json.verdict, g.calls()], [1, 'fail', 1]);
  assert.match(r.json.problems[0].what, /can't be written into your book/);
  assert.ok(!voiceIn(game, { folder: mine }).ready);
});
test('several at once hold the limit of the day together', async (t) => {
  const g = await standIn(t, model()), mine = folder(), purse = new Purse(mine), limit = forecast(PRICE).usual * 2.5;
  keepKeys('neon', NEON, mine);
  purse.setLimit(limit);
  // six side by side, and room for two and a half
  const all = await Promise.all(Array.from({ length: 6 }, () => { const own = new Purse(mine); return tryVoice(voiceOf('neon/m', g.address), NEON, PRICE, { take: (d) => own.take(d), more: (d) => own.more(d) }); }));
  assert.ok(purse.spent() > 0 && purse.spent() <= limit + 1e-6, `${purse.spent()} of ${limit}`);
  assert.ok(all.some((r) => r.why === 'day') && all.every((r) => r.ok || r.why === 'day'), all.map((r) => r.why).join());
  // a book that can't be read: a sentence, and nobody is asked
  const calls = g.calls();
  fs.writeFileSync(path.join(mine, 'limit.json'), 'null');
  const broken = await orc(gameWith({ voice: 'neon/other' }), mine, g.address, 'talk', 'try', '--yes', '--price', '1,4');
  assert.deepEqual([broken.code, g.calls()], [2, calls]);
  assert.match(broken.json.problems[0].what, /book of voices can't be read/);
});
test('a limit without room for it, and a price by hand where there is no list', async (t) => {
  const g = await standIn(t, (b) => model()({ ...b, max_tokens: b.max_completion_tokens })), mine = folder(), game = gameWith({ voice: 'openai/m' });
  keepKeys('openai', { OPENAI_API_KEY: KEY }, mine);
  assert.match((await orc(game, mine, g.address, 'talk', 'try', '--yes')).json.problems[0].fix, /--price IN,OUT/);
  assert.match((await orc(game, mine, g.address, 'talk', 'try', '--yes', '--price', 'cheap')).json.problems[0].what, /is no price/);
  new Purse(mine).setLimit(0);
  assert.match((await orc(game, mine, g.address, 'talk', 'try', '--yes', '--price', '1,4')).json.problems[0].what, /leaves no room/);
  assert.equal(g.calls(), 0);
  new Purse(mine).setLimit(1);
  const r = await orc(game, mine, g.address, 'talk', 'try', '--yes', '--price', '1,4');
  assert.equal(r.json.verdict, 'pass', r.all);
  assert.deepEqual(knownVoices(mine)['openai/m'].price, [1, 4]);
});
