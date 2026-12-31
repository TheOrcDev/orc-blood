// A whole run with a real voice's key at hand: orc open with a real page, orc check, orc talk and orc publish, against a stand-in on this computer. Then
// everything that came out of it is searched for the key: pages, files, what was printed, what the browser got, and what the gateway was sent beside it.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import zlib from 'node:zlib';
import { launch } from '../lib/browser.mjs';
import { throwAway } from '../lib/cache.mjs';
import { holds } from '../lib/gateways.mjs';
import { Purse, keepKnown, letGame } from '../lib/purse.mjs';
import { marketIn } from './market.mjs';
import { APART, interrupt } from './windows.mjs';

const ORC = path.join(import.meta.dirname, '../orc.mjs'), KEY = 'made-up-key-0123456789abcdefghij', at = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-key-')), mine = path.join(at, 'voices');
const running = new Set();
after(() => { for (const c of running) c.kill('SIGKILL'); throwAway(at); });
const until = async (what, long = 30000) => { for (const from = Date.now(); Date.now() - from < long;) { if (await what()) return true; await new Promise((r) => { setTimeout(r, 100); }); } return false; };
const CARD = (moment, express) => ({ speaks: 'Somebody at a market.', moments: { [moment]: { express } } });

test('a whole run with a key: they talk, and the key is nowhere', async (t) => {
  const seen = [], out = [], s = http.createServer(async (r, a) => {
    let b = '';
    for await (const c of r) b += c;
    seen.push({ url: r.url, key: r.headers.authorization, rest: JSON.stringify([{ ...r.headers, authorization: '' }, b]) });
    // the first answer is good, and then this gateway says the key wherever it can
    if (seen.length === 1) a.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { content: 'One loaf, love, and it is yours.' } }], usage: { prompt_tokens: 300, completion_tokens: 12 } }));
    else a.writeHead(200, { 'content-type': 'application/json', 'x-key': KEY }).end(JSON.stringify({ choices: [{ message: { content: `Your key is ${KEY}` } }], usage: { prompt_tokens: 300, completion_tokens: 12 } }));
  });
  await new Promise((ok) => { s.listen(0, '127.0.0.1', ok); });
  t.after(() => { s.closeAllConnections(); s.close(); });
  const game = marketIn(at), settings = { voice: 'openai/small', reserve: null }, env = { ...process.env, ORC_VOICES: mine, ORC_STAND_IN: `http://127.0.0.1:${s.address().port}`, ORC_NO_BROWSER: '1', OPENAI_API_KEY: KEY };
  const put = (f, v) => { fs.mkdirSync(path.dirname(path.join(game, f)), { recursive: true }); fs.writeFileSync(path.join(game, f), typeof v === 'string' ? v : JSON.stringify(v)); };
  const orc = (...args) => new Promise((done) => { const c = spawn(process.execPath, [ORC, ...args, '--json'], { cwd: game, env, stdio: ['ignore', 'pipe', 'pipe'] }), all = ['', '']; c.stdout.on('data', (d) => { all[0] += d; }); c.stderr.on('data', (d) => { all[1] += d; }); c.on('close', (code) => { out.push(...all); done({ code, json: JSON.parse(all[0]) }); }); });
  put('CREDITS.md', '# Credits\n\n## Who made this game\nTest author\n');
  put('talk/settings.json', { voice: 'openai/small' });
  put('talk/baker.json', CARD('bread', 'One loaf is left.'));
  put('plays/talk.play', 'tap bread\nwait 2s\nexpect heard = 1\nexpect voiced = 1\ntap iron\nwait 2s\nexpect heard = 11\n');

  // --- the tools ask nobody, whatever stands in the settings ---
  assert.equal((await orc('play', 'plays/talk.play')).json.verdict, 'pass');
  const lost = (await orc('check')).json;
  assert.ok(lost.problems.some((p) => p.where === 'talk/smith.json' && /has no card/.test(p.what)), JSON.stringify(lost.problems));
  put('talk/smith.json', CARD('gold', 'Not today.'));
  assert.ok((await orc('check')).json.problems.some((p) => /asks for the moment "iron"/.test(p.what)));
  put('talk/smith.json', CARD('iron', 'It is done by noon.'));
  assert.equal((await orc('check')).json.verdict, 'pass');
  assert.match((await orc('publish')).json.problems[0].what, /real voice online/);
  assert.equal(seen.length, 0);

  // --- orc open, before and after the user's yes ---
  const open = async (work) => {
    const c = spawn(process.execPath, [ORC, 'open', '--json'], { cwd: game, env, ...APART, stdio: ['ignore', 'pipe', 'pipe'] });
    running.add(c);
    let text = '', said = '';
    c.stderr.on('data', (d) => { said += d; });
    const over = new Promise((done) => { c.on('close', () => { running.delete(c); done(); }); });
    const first = await new Promise((done, fail) => { c.stdout.on('data', (d) => { text += d; try { done(JSON.parse(text)); } catch { /* not all of it yet */ } }); over.then(() => fail(Error(text + said))); });
    try { await work(first, () => said); } finally { interrupt(c); await over; out.push(text, said); }
  };
  await open(async (first) => {
    assert.equal(first.voice, undefined);
    assert.ok(first.hints.some((h) => /not tried here/.test(h.what) && /orc talk try/.test(h.fix)), JSON.stringify(first.hints));
    const page = await (await fetch(first.url)).text();
    assert.ok(!page.includes('orc-voice'));
    assert.equal((await fetch(new URL('orc-talk', first.url), { method: 'POST', headers: { origin: new URL(first.url).origin, 'content-type': 'application/json' }, body: '{}' })).status, 405);
  });
  keepKnown('openai/small', { price: [1, 4], most: 100, holds: true, on: new Date().toISOString().slice(0, 10), extra: {} }, mine);
  letGame(game, settings, mine);
  const browser = await launch();
  try {
    await open(async (first, said) => {
      assert.equal(first.voice, 'openai/small');
      const page = await browser.newPage({ viewport: { width: 640, height: 360 } }), got = [];
      page.on('response', (r) => { got.push(r.text().catch(() => '').then((x) => out.push(r.url(), JSON.stringify(r.headers()), x))); });
      page.on('request', (r) => { out.push(r.url(), JSON.stringify(r.headers()), r.postData() ?? ''); });
      page.on('console', (m) => out.push(m.text()));
      await page.goto(first.url);
      const words = () => page.evaluate(() => (document.querySelector('#loading') ? '' : document.querySelector('#words').innerText)).catch(() => '');
      assert.ok(await until(() => page.evaluate(() => !document.querySelector('#loading')).catch(() => false)), 'the page stands');
      const press = async (k) => { await page.keyboard.down(k); await page.waitForTimeout(150); await page.keyboard.up(k); };
      await press('KeyB');
      assert.ok(await until(async () => /One loaf, love, and it is yours\./.test(await words())), `the voice is heard: ${await words()} ${said()}`);
      // now the gateway answers with the key: the smith says his written line
      await press('KeyI');
      assert.ok(await until(async () => /By noon\./.test(await words())), `the written line is heard: ${await words()} ${said()}`);
      assert.ok(!/pretended/.test(await words()));
      out.push(await page.content(), JSON.stringify(await page.evaluate(() => [Object.entries(localStorage), Object.entries(sessionStorage), document.cookie, location.href])));
      assert.match(said(), /baker, bread: openai\/small, \d+\.\d s, 0\.\d+ dollars/);
      assert.match(said(), /smith, iron: the written line, an answer with a key in it/);
      await page.close();
      await Promise.all(got);
    });
  } finally { await browser.close(); }
  assert.deepEqual([seen.length, seen.every((x) => x.key === `Bearer ${KEY}`)], [2, true]);
  assert.ok(new Purse(mine).spent() > 0);

  // --- and what goes online ---
  assert.ok((await orc('talk')).json.ready);
  put('talk/settings.json', { voice: 'pretend' });
  const made = (await orc('publish')).json;
  assert.equal(made.verdict, 'pass', JSON.stringify(made.problems));
  const files = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name)), online = files(path.join(game, 'publish'));
  // cards and settings stay at home
  assert.ok(!online.some((f) => /talk[\\/]|settings\.json|baker|smith/.test(path.relative(game, f))));
  assert.ok(!online.some((f) => /Somebody at a market|One loaf is left\./.test(fs.readFileSync(f, 'latin1'))));

  // --- the search ---
  const looked = [...files(game), ...files(mine)];
  for (const f of looked) { const b = fs.readFileSync(f); out.push(b.toString('latin1'), b.toString('utf16le')); if (b[0] === 0x1f && b[1] === 0x8b) out.push(zlib.gunzipSync(b).toString('latin1')); }
  assert.ok(looked.length > 50 && out.length > 100, `${looked.length} files, ${out.length} texts`);
  const where = out.findIndex((x) => holds(x, [KEY]));
  assert.equal(where, -1, where < 0 ? '' : `it stands in: ${out[where].slice(0, 200)}`);
  assert.ok(!seen.some((x) => holds(x.rest, [KEY])));
  t.diagnostic(`${looked.length} files and ${out.length} texts looked at`);
});
