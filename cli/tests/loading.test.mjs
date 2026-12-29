// How the page brings a game's files and unpacks them: over a line that breaks off, and with workers that are there only as long as there is work.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { launch } from '../lib/browser.mjs';
import { game as folder } from './kit.mjs';

/** The test game with four jobs in the beginning and one more in its 900th step. Its words tell how many files and jobs are done. */
const g = folder(({ swap, write }) => {
  swap('game/game.blood', '    pub got: u32 = 0\n', '    pub got: u32 = 0\n    pub asked: u32 = 0\n    pub jobs: u32 = 0\n');
  swap('game/web.blood', 'let text = "box', 'let text = "text tl 5 9 5 ffffffff files ${g.got} jobs ${g.jobs} steps ${g.steps}\\nbox');
  const names = ['one', 'two', 'three', 'four'];
  for (const n of names) write(`assets/${n}.wav`, 'no sound, but a file');
  write('game/sounds.blood', `namespace game
@export("orc_sounds")
pub fn c_sounds(mut out: [u8]) -> u32 { copy_out(mut out, std.bytes.of_str("${JSON.stringify(names.map((name) => ({ name, loops: false, vary: 0, file: `${name}.wav` }))).replaceAll('"', '\\"')}")) }
@export("orc_sound")
pub fn c_sound(_i: u32, mut _out: [f32]) -> u32 { 0 }
@export("orc_heard")
pub fn c_heard(_h: u64, mut _out: [u8]) -> u32 { 0 }
`);
  swap('game/web.blood', 'priv fn copy_out', 'fn copy_out');
  swap('game/web.blood', '@export("orc_words")', `@export("orc_job")
pub fn c_job(h: u64, mut out: [u8]) -> u32 {
    let g = std.hot.box_take<Game>(h)
    let n = 0u32
    if g.asked < 4 || g.asked == 4 && g.steps >= 900 { n = copy_out(mut out, "work"); g.asked += 1 }
    std.hot.box_put(h, move g)
    n
}
@export("orc_run_job")
pub fn c_run_job(_job: [u8], mut _out: [u8]) -> u32 { 100000 }
@export("orc_job_done")
pub fn c_job_done(h: u64, _result: [u8]) {
    let g = std.hot.box_take<Game>(h)
    g.jobs += 1
    std.hot.box_put(h, move g)
}
@export("orc_words")`);
});
let browser, open, url;
before(async () => {
  browser = await launch();
  open = spawn(process.execPath, [path.join(import.meta.dirname, '../orc.mjs'), 'open', '--json'], { cwd: g.at, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, ORC_NO_BROWSER: '1' } });
  url = await new Promise((done, fail) => { let said = ''; open.stdout.on('data', (d) => { said += d; try { done(JSON.parse(said).url); } catch { /* not all of it yet */ } }); open.on('close', () => fail(Error(`it ended: ${said}`))); });
});
after(async () => { await browser?.close(); if (open && open.exitCode === null) { const over = new Promise((done) => { open.on('close', done); }); open.kill(); await over; } g.end(); });
const until = async (what, long = 20000) => { for (const from = Date.now(); Date.now() - from < long;) { const r = await what(); if (r) return r; await new Promise((done) => { setTimeout(done, 50); }); } return null; };
/** What the game says once the curtain is gone. */
const said = (page) => page.evaluate(() => (document.querySelector('#loading') ? '' : /files .*/.exec(document.querySelector('#words').innerText)?.[0] ?? '')).catch(() => '');
/** The page, with `how` for what it asks for below `what`. The tries are counted. */
async function visit(what, how) {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } }), tries = { n: 0 };
  await page.route(what, (r) => how(r, ++tries.n));
  await page.clock.install();
  await page.goto(url);
  return { page, tries };
}

test('a line that breaks off, or a host out of breath, costs no file', async () => {
  for (const [what, name] of [['**/assets/colours.txt', 'a model'], ['**/game.wasm', 'the game itself']]) {
    const { page, tries } = await visit(what, (r, n) => (n === 1 ? r.abort() : n === 2 ? r.fulfill({ status: 503, body: '' }) : r.continue()));
    assert.ok(await until(() => tries.n === 1), name);
    await page.clock.runFor(900);
    assert.equal(tries.n, 1, `${name}: not at once again`);
    assert.ok(await until(async () => { await page.clock.runFor(500); return tries.n === 3; }), `${name}: ${tries.n} tries`);
    assert.match(await until(async () => { await page.clock.runFor(100); return said(page); }) ?? '', /^files 1 jobs 4/, name);
    await page.close();
  }
});

test('sounds that can wait come one after the other, and none twice', async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } }), asked = [];
  let open_now = 0, most = 0;
  await page.route('**/*.wav', async (r) => { asked.push(/(\w+)\.wav/.exec(r.request().url())[1]); most = Math.max(most, ++open_now); await new Promise((done) => { setTimeout(done, 100); }); open_now -= 1; await r.continue(); });
  await page.goto(url);
  assert.ok(await until(() => asked.length >= 4), `${asked}`);
  await new Promise((done) => { setTimeout(done, 300); });
  assert.deepEqual([asked, most], [['one', 'two', 'three', 'four'], 1]);
  await page.close();
});

test('three tries are enough, and what isn\'t there is asked for once', async () => {
  for (const [how, times] of [[(r) => r.abort(), 3], [(r) => r.fulfill({ status: 404, body: '' }), 1]]) {
    const { page, tries } = await visit('**/assets/colours.txt', how);
    assert.match(await until(async () => { await page.clock.runFor(500); return said(page); }) ?? '', /^files 0 jobs 4/);
    await page.clock.runFor(10000);
    assert.equal(tries.n, times);
    await page.close();
  }
});

test('the workers end when there is nothing to do, and begin again', async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
  let begun = 0, gone = 0;
  page.on('worker', (w) => { begun += 1; w.on('close', () => { gone += 1; }); });
  await page.clock.install();
  await page.goto(url);
  assert.ok(await until(async () => { await page.clock.runFor(100); return /jobs 4/.test(await said(page)); }));
  const first = begun;
  assert.ok(first >= 1 && first <= 4, `${first} workers for four jobs`);
  assert.equal(gone, 0, 'they stay for a while');
  // Ten seconds after the last job nobody is left. The fifth comes in the 900th step, five seconds later.
  const go = (what) => until(async () => { await page.clock.runFor(250); return what(); });
  assert.ok(await go(() => gone === begun), `${gone} of ${begun} are gone`);
  assert.match(await said(page), /jobs 4/);
  assert.ok(await go(async () => /jobs 5/.test(await said(page))), await said(page));
  assert.equal(begun, first + 1, 'one job needs one worker');
  assert.ok(await go(() => gone === begun), 'and that one ends as well');
  await page.close();
});

/** The test game with a second file that it wants from its 60th step on. As long as it isn't here, its picture lacks it. */
const late = folder(({ swap, write }) => {
  write('assets/late.txt', 'late');
  swap('game/game.blood', '"actions": [', '"later": true, "actions": [');
  swap('game/game.blood', '    pub got: u32 = 0\n', '    pub got: u32 = 0\n    pub lacks: u32 = 0\n');
  swap('game/game.blood', '    if g.peeks { g.x += 0.25 }\n', '    g.lacks = if g.steps >= 60 && g.got < 2 { 1 } else { 0 }\n    if g.lacks > 0 { return }\n    if g.peeks { g.x += 0.25 }\n');
  swap('game/web.blood', 'let path = if', 'if g.steps >= 60 && g.wants.len() == 1 { g.wants.push("late.txt") }\n    let path = if');
  swap('game/web.blood', 'let text = "box', 'let text = "text tl 5 9 5 ffffffff files ${g.got} steps ${g.steps}\\nbox');
  swap('game/web.blood', '@export("orc_words")', `@export("orc_waits")
pub fn c_waits(h: u64) -> u32 {
    let g = std.hot.box_take<Game>(h)
    let n = g.lacks
    std.hot.box_put(h, move g)
    n
}
@export("orc_words")`);
});
after(() => late.end());

test('a game stands still for a later file, keeps its picture and goes on; one that never comes ends it with a sentence', async () => {
  const o = spawn(process.execPath, [path.join(import.meta.dirname, '../orc.mjs'), 'open', '--json'], { cwd: late.at, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, ORC_NO_BROWSER: '1' } }), over = new Promise((done) => { o.on('close', done); });
  try {
    const at = await new Promise((done, fail) => { let t = ''; o.stdout.on('data', (d) => { t += d; try { done(JSON.parse(t).url); } catch { /* not all of it yet */ } }); over.then(() => fail(Error(t))); });
    const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
    let held = null;
    await page.route('**/assets/late.txt', (r) => { held = r; });
    await page.clock.install();
    await page.goto(at);
    const go = (what, ms = 100) => until(async () => { await page.clock.runFor(ms); return what(); }), steps = async () => Number(/steps (\d+)/.exec(await said(page))?.[1]), sign = page.locator('#coming');
    assert.ok(await go(() => held), 'it is asked for once it is needed');
    assert.ok(await go(() => sign.isVisible()), 'after a moment the page says why');
    const stood = await steps(), size = () => page.evaluate(() => [document.querySelector('canvas').width, document.querySelector('canvas').height]);
    assert.ok(stood >= 60 && stood <= 66, `it stands at step ${stood}`);
    // A window that changes its size meanwhile must not empty the picture.
    await page.setViewportSize({ width: 400, height: 200 });
    await page.clock.runFor(3000);
    assert.deepEqual([await steps(), await size()], [stood, [320, 180]]);
    await held.continue();
    assert.ok(await go(async () => await steps() > stood), 'it goes on');
    assert.ok(await steps() < stood + 30, 'from where it stood');
    assert.deepEqual([await sign.isVisible(), await size()], [false, [400, 200]]);
    await page.close();

    const other = await browser.newPage({ viewport: { width: 320, height: 180 } });
    await other.route('**/assets/late.txt', () => {});
    await other.clock.install();
    await other.goto(at);
    assert.ok(await until(async () => { await other.clock.runFor(500); return other.locator('#stop').isVisible(); }));
    assert.match(await other.locator('#stop').innerText(), /The game stopped[\s\S]*A file that is needed here doesn’t come/);
    await other.close();
  } finally { o.kill(); await over; }
});

test('the tools have every file before the next step, and a game without orc_waits is told which line it lacks', async () => {
  const { code, json } = await late.orc('see', '--at', '2s', '--size', '160x90', '--json');
  assert.equal(code, 0, JSON.stringify(json.problems));
  assert.deepEqual([json.numbers.files, json.drawn.draws], [2, 1]);
  const g = folder(({ swap }) => swap('game/game.blood', '"actions": [', '"later": true, "actions": ['));
  try {
    const { code: no, json: why } = await g.orc('check', '--quick', '--json');
    const all = no === 0 ? await g.orc('see', '--json') : { code: no, json: why };
    assert.notEqual(all.code, 0);
    assert.match(JSON.stringify(all.json.problems), /orc_waits[\s\S]*plain\.waits/);
  } finally { g.end(); }
});
