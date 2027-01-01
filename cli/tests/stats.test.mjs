// Live performance and memory overlay (?stats) and window.orcStats() (#32).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { launch } from '../lib/browser.mjs';
import { oneFileWithReport } from '../lib/onefile.mjs';
import { pageOf } from '../lib/project.mjs';
import { weightsOf, weightsScript } from '../lib/weight.mjs';
import { Game } from '../web/game.js';
import { STATS_CADENCE, STATS_SLOW_WINDOW, Stats, formatStatsText, rankLoadedModels, readWeights } from '../web/stats.js';
import { game } from './kit.mjs';
import { APART, interrupt } from './windows.mjs';

const ORC = path.join(import.meta.dirname, '../orc.mjs');

const mkPng = (w, h) => {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'ascii'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
  return b;
};
const mkGlb = (w, h) => {
  const img = mkPng(w, h), binBuf = Buffer.concat([img, Buffer.alloc((4 - (img.length % 4)) % 4)]);
  const jsonRaw = Buffer.from(JSON.stringify({
    asset: { version: '2.0' }, buffers: [{ byteLength: img.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: img.length }],
    images: [{ bufferView: 0, mimeType: 'image/png' }], textures: [{ source: 0 }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
    accessors: [{ componentType: 5126, count: 12, type: 'VEC3' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
    nodes: [{ mesh: 0 }],
  }));
  const jsonBuf = Buffer.concat([jsonRaw, Buffer.alloc((4 - (jsonRaw.length % 4)) % 4, 0x20)]);
  const total = 20 + jsonBuf.length + 8 + binBuf.length, out = Buffer.alloc(total);
  out.write('glTF', 0, 'ascii'); out.writeUInt32LE(2, 4); out.writeUInt32LE(total, 8);
  out.writeUInt32LE(jsonBuf.length, 12); out.writeUInt32LE(0x4e4f534a, 16); jsonBuf.copy(out, 20);
  out.writeUInt32LE(binBuf.length, 20 + jsonBuf.length); out.writeUInt32LE(0x004e4942, 24 + jsonBuf.length); binBuf.copy(out, 28 + jsonBuf.length);
  return out;
};

const ask = (url) => new Promise((done, fail) => {
  const r = http.request(url, (a) => { let t = ''; a.on('data', (d) => { t += d; }); a.on('end', () => done({ code: a.statusCode, text: t })); });
  r.on('error', fail);
  r.end();
});

test('Stats: rolling FPS from total valid intervals, pause filtering, step/draw CPU, detached snapshot, and 250 ms throttle', () => {
  const weights = {
    'small.glb': { bytes: [1e6, 2e6, 4e6], textureBytes: [0.9e6, 1.9e6, 3.9e6], geometryBytes: 1e5, pictures: 1, maxSide: 512 },
    'big.glb': { bytes: [5e6, 15e6, 40e6], textureBytes: [4.8e6, 14.8e6, 39.8e6], geometryBytes: 2e5, pictures: 2, maxSide: 2048 },
  };
  const s = new Stats({ level: 1, weights, windowSize: 4 });
  // 2 valid frames (10 ms + 30 ms = 40 ms -> 50.0 FPS), then a paused/invalid 5000 ms frame (must not poison FPS), then 2 valid 20 ms frames.
  s.recordFrame({ between: 10, valid: true, work: 2.5, stepMs: 0, drawMs: 1.2, drawn: { passes: 2, draws: 5, instances: 8, triangles: 400 } });
  s.recordFrame({ between: 30, valid: true, work: 3.5, stepMs: 1.4, drawMs: 1.6, drawn: { passes: 3, draws: 6, instances: 10, triangles: 500 } });
  assert.equal(s.fps(), 50);
  s.recordFrame({ between: 5000, valid: false, work: 0, stepMs: 0, drawMs: 0.9, drawn: { passes: 3, draws: 6, instances: 10, triangles: 500 } });
  assert.equal(s.fps(), 50, 'paused/hidden frame must not enter rolling FPS window');
  assert.equal(s.snapshot().stepMs, 0, '0-step frame records stepMs = 0');
  s.recordFrame({ between: 20, valid: true, work: 4, stepMs: 2.25, drawMs: 1.1, drawn: { passes: 4, draws: 7, instances: 11, triangles: 600 } });
  // Total intervals: 10 + 30 + 20 = 60 ms over 3 frames -> 50.0 FPS.
  assert.equal(s.fps(), 50);
  s.recordFrame({ between: 20, valid: true, work: 4, stepMs: 3.1, drawMs: 1.0 });
  s.recordFrame({ between: 20, valid: true, work: 4, stepMs: 0.5, drawMs: 1.0 });
  // Rolling window size 4 dropped 10 ms -> [30, 20, 20, 20] = 90 ms over 4 frames -> 44.4 FPS.
  assert.equal(s.fps(), 44.4);

  // Panel render throttle (250 ms).
  assert.equal(s.due(0), true);
  assert.equal(s.due(100), false);
  assert.equal(s.due(STATS_CADENCE - 1), false);
  assert.equal(s.due(STATS_CADENCE), true);

  // Loaded-only ranking, late completion invalidation, and level change.
  const loaded = ['small.glb'];
  s.updateMemory({
    gpu: { textureBytes: 2e6, screenBytes: 12e6, bufferBytes: 0.5e6, peakWaitingBytes: 18e6 },
    wasmBytes: 32e6,
    waitingBytes: 6e6,
    loadedFiles: loaded,
    lights: { selected: 2, total: 3, rejected: 1, prioritySelected: 1, priorityRejected: 0, cap: 12 },
    level: 1,
  });
  const snap1 = s.snapshot();
  assert.deepEqual(snap1.memory.heaviestModels.map((m) => [m.path, m.bytes]), [['assets/small.glb', 2e6]]);
  assert.equal(snap1.memory.waitingBytes, 6e6);
  assert.equal(snap1.memory.peakWaitingBytes, 18e6);

  // Mutating returned snapshot must NOT affect internal state.
  snap1.fps = 999;
  snap1.lights.selected = 999;
  snap1.memory.textureBytes = 999;
  snap1.memory.heaviestModels[0].bytes = 999;
  snap1.memory.heaviestModels.push({ path: 'assets/fake.glb', bytes: 1 });
  const snap2 = s.snapshot();
  assert.equal(snap2.fps, 44.4);
  assert.equal(snap2.lights.selected, 2);
  assert.equal(snap2.memory.textureBytes, 2e6);
  assert.equal(snap2.memory.heaviestModels.length, 1);
  assert.equal(snap2.memory.heaviestModels[0].bytes, 2e6);

  // Late delivery of big.glb (same array reference mutated in place as Game.give does) invalidates cache.
  loaded.push('big.glb');
  s.updateMemory({ loadedFiles: loaded, level: 2 });
  const snap3 = s.snapshot();
  assert.deepEqual(snap3.memory.heaviestModels.map((m) => [m.path, m.bytes]), [['assets/big.glb', 40e6], ['assets/small.glb', 4e6]]);

  // Plain-text formatting (MB = 1e6), distinguishing queue wait, pending, largest hand-over, and estimated top models.
  const text = formatStatsText(snap3, 2);
  assert.match(text, /44\.4 FPS  frame 20\.0 ms  queue 4\.0 ms \(high\)/);
  assert.doesNotMatch(text, /\bgpu \d/);
  assert.match(text, /lights: 2\/3 \(cap 12, 1 out\)/);
  assert.match(text, /mem \(MB\): 2\.0 tex\s+12\.0 screen\s+0\.5 buf\s+32\.0 wasm/);
  assert.match(text, /pending: 6\.0 MB\s+largest hand-over: 18\.0 MB/);
  assert.match(text, /est top models:\n  assets\/big\.glb 40\.0 MB\n  assets\/small\.glb 4\.0 MB/);
  assert.deepEqual(rankLoadedModels(null, ['big.glb'], 1), []);
  assert.equal(readWeights('not json'), null);
});

const SNAP_KEYS = ['fps', 'between', 'work', 'stepMs', 'drawMs', 'passes', 'draws', 'instances', 'triangles', 'lights', 'memory'];
const sameSnapshot = (a, b, label) => {
  assert.deepEqual(Object.keys(a), SNAP_KEYS, `${label}: keys`);
  assert.deepEqual(Object.keys(b), SNAP_KEYS, `${label}: other keys`);
  for (const k of SNAP_KEYS) assert.deepEqual(a[k], b[k], `${label}: ${k}`);
};

test('Stats: slowFrames nearest-rank p95, 600-picture ring, and snapshot() keys unchanged without the option', () => {
  const none = new Stats();
  const base = none.snapshot();
  sameSnapshot(base, none.snapshot(), 'snapshot()');
  sameSnapshot(base, none.snapshot({}), 'snapshot({})');
  sameSnapshot(base, none.snapshot({ slowFrames: false }), 'snapshot({ slowFrames: false })');
  sameSnapshot(base, none.snapshot(null), 'snapshot(null)');
  assert.deepEqual(none.slowFrames(), { frames: 0, p95: null, worst: null });
  assert.deepEqual(none.snapshot({ slowFrames: true }).slowFrames, { frames: 0, p95: null, worst: null });

  none.recordFrame({ between: 16, valid: true });
  assert.deepEqual(none.slowFrames(), { frames: 1, p95: 16, worst: 16 });
  sameSnapshot(none.snapshot(), none.snapshot({}), 'one picture, no slowFrames');

  const skipped = new Stats();
  skipped.recordFrame({ between: 5000, valid: false });
  skipped.recordFrame({ between: 0, valid: true });
  skipped.recordFrame({ between: Number.NaN, valid: true });
  skipped.recordFrame({ between: undefined, valid: true });
  assert.deepEqual(skipped.slowFrames(), { frames: 0, p95: null, worst: null }, 'pause, 0, or no number must not count');

  const mix = new Stats();
  for (let i = 0; i < 95; i++) mix.recordFrame({ between: 16, valid: true });
  for (let i = 0; i < 5; i++) mix.recordFrame({ between: 50, valid: true });
  assert.deepEqual(mix.slowFrames(), { frames: 100, p95: 16, worst: 50 });
  const taken = mix.snapshot({ slowFrames: true });
  taken.slowFrames.frames = 1;
  taken.slowFrames.p95 = 0;
  taken.slowFrames.worst = 0;
  assert.deepEqual(mix.snapshot({ slowFrames: true }).slowFrames, { frames: 100, p95: 16, worst: 50 }, 'mutating the answer must not change the next');
  sameSnapshot(mix.snapshot(), mix.snapshot({ slowFrames: false }), 'mix without slowFrames');

  const wrap = new Stats();
  wrap.recordFrame({ between: 900, valid: true });
  for (let i = 0; i < STATS_SLOW_WINDOW + 99; i++) wrap.recordFrame({ between: 16, valid: true });
  const aged = wrap.slowFrames();
  assert.equal(aged.frames, STATS_SLOW_WINDOW);
  assert.equal(aged.worst, 16, 'the first 900 ms picture must have left the ring');
  assert.equal(aged.p95, 16);
});

test('Game.give tracks late/failed deliveries and pre-draw vs cleared waitingBytes', () => {
  const g = Object.create(Game.prototype);
  g.files = ['ok.glb', 'failed.glb', 'late.glb'];
  g.loadedFiles = [];
  g.loadedSet = new Set();
  g.asked = new Map([[0, 'ok.glb'], [1, 'failed.glb'], [2, 'late.glb']]);
  let cmdBytes = 0;
  g.i = {
    send: (name, bytes) => { cmdBytes += bytes.byteLength; },
    receive: () => new Uint8Array(cmdBytes),
    call: (name) => {
      if (name === 'orc_commands') return cmdBytes;
      if (name === 'orc_clear') { cmdBytes = 0; return 0; }
      return 0;
    },
    memoryBytes: () => 64e6,
  };
  g.give(0, new Uint8Array(1000));
  g.give(1, null); // failed fetch: must NOT enter loadedFiles
  assert.deepEqual(g.loadedFiles, ['ok.glb']);
  assert.equal(g.files.length, 3, 'game.files unchanged');
  const preDraw = g.waits();
  assert.equal(preDraw, 1000, 'pre-draw waitingBytes reflects pending command bytes');
  g.draw(320, 180, 1);
  assert.equal(g.waits(), 0, 'waitingBytes clears to 0 after draw()');
  // Late delivery of file 2 succeeds without game.files.length changing.
  const filesLenBefore = g.files.length;
  g.give(2, new Uint8Array(500));
  assert.equal(g.files.length, filesLenBefore);
  assert.deepEqual(g.loadedFiles, ['ok.glb', 'late.glb']);
});

test('weightsScript escapes < safely and coexists with other pageOf markers; oneFileWithReport trims excluded assets', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-weights-onefile-'));
  try {
    const web = path.join(path.dirname(ORC), 'web');
    for (const f of fs.readdirSync(web)) fs.copyFileSync(path.join(web, f), path.join(dir, f));
    fs.mkdirSync(path.join(dir, 'assets/engine/surfaces'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'assets/used.glb'), mkGlb(512, 512));
    // Simulate an unused engine surface that was trimmed before oneFileWithReport runs, plus an asset name with '</script>'.
    const tag = weightsScript({
      'used.glb': { bytes: [1e6, 2e6, 3e6], textureBytes: [1e6, 2e6, 3e6], geometryBytes: 0, pictures: 1, maxSide: 512 },
      'engine/surfaces/trimmed.glb': { bytes: [9e6, 9e6, 9e6], textureBytes: [9e6, 9e6, 9e6], geometryBytes: 0, pictures: 1, maxSide: 1024 },
      'weird</script>.glb': { bytes: [1e6, 1e6, 1e6], textureBytes: [1e6, 1e6, 1e6], geometryBytes: 0, pictures: 1, maxSide: 512 },
    });
    assert.doesNotMatch(tag, /<\/script>\.glb/, '< must be escaped as \\u003c');
    const page = pageOf(
      fs.readFileSync(path.join(web, 'index.html'), 'utf8'),
      'Test',
      { 'game.wasm': 8, 'assets/used.glb': 100 },
      `<meta name="orc-scenes" content="intro">\n<link rel="license" href="licences.html">\n${tag}`,
    );
    assert.match(page, /<meta name="orc-scenes" content="intro">/, 'coexists with other pageOf markers');
    fs.writeFileSync(path.join(dir, 'index.html'), page);
    fs.writeFileSync(path.join(dir, 'licences.html'), '<!doctype html><h1>Licences</h1><a href="./">Back</a></html>');
    fs.writeFileSync(path.join(dir, 'game.wasm'), Buffer.from('\0asm\x01\x00\x00\x00'));
    const { html } = oneFileWithReport(dir);
    assert.match(html, /files\['stats\.js'\]/);
    const m = /<script type="application\/json" id="orc-weights">([\s\S]*?)<\/script>/.exec(html);
    assert.ok(m, 'kept asset stays in #orc-weights');
    const embedded = JSON.parse(m[1]);
    assert.deepEqual(Object.keys(embedded), ['used.glb'], 'trimmed engine/ and absent assets must not leak into #orc-weights');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('browser live page: absent ?stats has no panel, ?stats shows click-through panel, ?level= and resume work, ?tool has no panel', async () => {
  const g = game(({ swap, write }) => {
    swap('game/game.blood', '"colours.txt"', '"ship.glb"');
    write('assets/ship.glb', mkGlb(1024, 1024));
    write('assets/unloaded.glb', mkGlb(2048, 2048));
  });
  const browser = await launch();
  const c = spawn(process.execPath, [ORC, 'open', '--json'], { cwd: g.at, ...APART, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ORC_NO_BROWSER: '1' } });
  const over = new Promise((done) => { c.on('close', done); });
  try {
    let out = '';
    const url = await new Promise((done, fail) => {
      c.stdout.on('data', (d) => { out += d; try { done(JSON.parse(out).url); } catch { /* partial */ } });
      over.then(() => fail(Error(`orc open ended early: ${out}`)));
    });
    // #orc-weights is embedded in served index.html.
    const idx = await ask(url);
    assert.equal(idx.code, 200);
    assert.match(idx.text, /<script type="application\/json" id="orc-weights">/);

    // 1. Default page (no ?stats): NO #orc-stats DOM, zero drawStats/waits calls on ordinary frames, valid detached window.orcStats(), only loaded ship.glb ranked.
    const plainPage = await browser.newPage({ viewport: { width: 640, height: 360 } });
    await plainPage.route('**/game.js', async (r) => {
      const a = await r.fetch(), text = await a.text();
      const hook = `\nglobalThis.__statsCalls = { drawStats: 0, waits: 0 };\nconst _ds = Game.prototype.drawStats, _wt = Game.prototype.waits;\nGame.prototype.drawStats = function () { globalThis.__statsCalls.drawStats += 1; return _ds.call(this); };\nGame.prototype.waits = function () { globalThis.__statsCalls.waits += 1; return _wt.call(this); };\n`;
      await r.fulfill({ response: a, body: text + hook });
    });
    await plainPage.goto(url);
    await plainPage.waitForFunction(() => !document.querySelector('#loading') && typeof window.orcStats === 'function', null, { timeout: 20000 });
    // Reset counters after startup file delivery (Game.give -> handOver calls waits once per delivered file) to check ordinary frames.
    await plainPage.evaluate(() => { window.__statsCalls = { drawStats: 0, waits: 0 }; });
    await new Promise((done) => { setTimeout(done, 350); });
    const beforeCalls = await plainPage.evaluate(() => ({ ...window.__statsCalls }));
    assert.deepEqual(beforeCalls, { drawStats: 0, waits: 0 }, 'default live loop must not call drawStats() or waits() on ordinary frames');
    assert.equal(await plainPage.locator('#orc-stats').count(), 0, 'no panel when ?stats is absent');
    const [s1, s2, afterCalls] = await plainPage.evaluate(() => {
      const a = window.orcStats();
      a.draws = 99999;
      a.memory.textureBytes = 99999;
      a.memory.heaviestModels.push({ path: 'assets/fake.glb', bytes: 1 });
      return [a, window.orcStats(), { ...window.__statsCalls }];
    });
    assert.equal(s1.draws, 99999);
    assert.equal(s2.draws, 1, 'mutating snapshot must not affect future orcStats()');
    assert.deepEqual(afterCalls, { drawStats: 2, waits: 2 }, 'on-demand orcStats() samples drawStats() and waits()');
    assert.equal(s2.memory.bufferBytes, 16);
    assert.ok(s2.memory.wasmBytes > 0 && s2.memory.peakWaitingBytes > 0);
    assert.deepEqual(s2.memory.heaviestModels.map((m) => m.path), ['assets/ship.glb'], 'unloaded.glb must not appear');
    await plainPage.close();

    // 2. ?stats&level=low: visible non-interactive panel, reflects low level, click-through reaches canvas, pause/resume stays healthy, and stop removes panel without touching dead game.
    const statsPage = await browser.newPage({ viewport: { width: 640, height: 360 } });
    await statsPage.addInitScript(() => {
      const orig = GPUAdapter.prototype.requestDevice;
      GPUAdapter.prototype.requestDevice = async function hooked(...args) {
        const dev = await orig.apply(this, args);
        const origAdd = dev.addEventListener.bind(dev), listeners = [];
        dev.addEventListener = (type, fn, opts) => { if (type === 'uncapturederror') listeners.push(fn); return origAdd(type, fn, opts); };
        window.__fireOom = () => { class GPUOutOfMemoryError { constructor(m) { this.message = m; } } for (const fn of listeners) fn({ error: new GPUOutOfMemoryError('Simulated OOM') }); };
        return dev;
      };
    });
    await statsPage.route('**/game.js', async (r) => {
      const a = await r.fetch(), text = await a.text();
      const hook = `\nglobalThis.__statsCalls = { drawStats: 0, waits: 0 };\nconst _ds = Game.prototype.drawStats, _wt = Game.prototype.waits;\nGame.prototype.drawStats = function () { globalThis.__statsCalls.drawStats += 1; return _ds.call(this); };\nGame.prototype.waits = function () { globalThis.__statsCalls.waits += 1; return _wt.call(this); };\n`;
      await r.fulfill({ response: a, body: text + hook });
    });
    await statsPage.goto(`${url}?stats&level=low`);
    await statsPage.waitForFunction(() => !document.querySelector('#loading') && document.querySelector('#orc-stats')?.textContent.includes('FPS'), null, { timeout: 20000 });
    const panelInfo = await statsPage.evaluate(() => {
      const el = document.querySelector('#orc-stats');
      const r = el.getBoundingClientRect();
      const under = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return {
        text: el.textContent,
        pointerEvents: getComputedStyle(el).pointerEvents,
        clickThroughTag: under?.tagName ?? null,
        stats: window.orcStats(),
      };
    });
    assert.equal(panelInfo.pointerEvents, 'none');
    assert.equal(panelInfo.clickThroughTag, 'CANVAS', 'clicks over #orc-stats must pass through to canvas');
    assert.match(panelInfo.text, /\(low\)/);
    assert.match(panelInfo.text, /queue \d/);
    assert.match(panelInfo.text, /pending: .*largest hand-over:/);
    assert.match(panelInfo.text, /est top models:\n  assets\/ship\.glb 1\.4 MB/, 'low quality halves 1024x1024 to 512x512 (1.4 MB)');
    assert.equal(panelInfo.stats.memory.heaviestModels[0].textureBytes, 1398100);
    assert.equal(panelInfo.stats.memory.heaviestModels[0].bytes, 1398916);

    // Narrow viewport (360x640) with three very long model paths: panel stays inside viewport without clipping FPS/metrics, full paths stay in orcStats(), click-through holds.
    const narrowPage = await browser.newPage({ viewport: { width: 360, height: 640 } });
    const longPaths = [
      'deep/nested/environment/sector-alpha/industrial-corridor-modular-section-01-highpoly.glb',
      'deep/nested/environment/sector-beta/command-bridge-console-assembly-02-detailed.glb',
      'deep/nested/characters/protagonist/armored-space-suit-full-equipment-03.glb',
    ];
    await narrowPage.route('**/index.html', async (r) => r.continue());
    await narrowPage.route(`${url}?stats*`, async (r) => {
      const a = await r.fetch(), html = await a.text();
      const extraWeights = Object.fromEntries(longPaths.map((p, i) => [p, { bytes: [(i + 1) * 2e6, (i + 1) * 5e6, (i + 1) * 10e6], textureBytes: [(i + 1) * 2e6, (i + 1) * 5e6, (i + 1) * 10e6], geometryBytes: 0, pictures: 1, maxSide: 1024 }]));
      const patched = html.replace(/<script type="application\/json" id="orc-weights">[\s\S]*?<\/script>/, `<script type="application/json" id="orc-weights">${JSON.stringify(extraWeights)}</script>`);
      await r.fulfill({ response: a, body: patched });
    });
    await narrowPage.route('**/game.js', async (r) => {
      const a = await r.fetch(), text = await a.text();
      const inject = `\nconst _origGive = Game.prototype.give;\nGame.prototype.give = function (i, b) { const out = _origGive.call(this, i, b); for (const p of ${JSON.stringify(longPaths)}) { if (!this.loadedSet.has(p)) { this.loadedSet.add(p); this.loadedFiles.push(p); } } return out; };\n`;
      await r.fulfill({ response: a, body: text + inject });
    });
    await narrowPage.goto(`${url}?stats`);
    await narrowPage.waitForFunction(() => !document.querySelector('#loading') && document.querySelector('#orc-stats')?.textContent.includes('est top models:'), null, { timeout: 20000 });
    const narrow = await narrowPage.evaluate(() => {
      const el = document.querySelector('#orc-stats'), r = el.getBoundingClientRect();
      const under = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { left: r.left, right: r.right, width: r.width, text: el.textContent, clickThroughTag: under?.tagName ?? null, snapPaths: window.orcStats().memory.heaviestModels.map((m) => m.path) };
    });
    assert.ok(narrow.left >= 0 && narrow.right <= 360 && narrow.width <= 340, `panel must fit inside 360px viewport: ${JSON.stringify(narrow)}`);
    assert.match(narrow.text, /FPS.*queue/);
    assert.match(narrow.text, /\.\.\./, 'long paths abbreviated in overlay');
    assert.equal(narrow.clickThroughTag, 'CANVAS', 'click-through preserved on narrow viewport');
    assert.deepEqual(narrow.snapPaths, [...longPaths].reverse().map((p) => `assets/${p}`), 'window.orcStats() preserves full paths');
    await narrowPage.close();
    // Simulate hide/resume visibilitychange and confirm stats continue updating cleanly.
    await statsPage.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      Object.defineProperty(document, 'hidden', { value: false, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      delete document.hidden;
    });
    await statsPage.waitForFunction(() => window.orcStats().fps > 0, null, { timeout: 10000 });
    const liveSlow = await statsPage.evaluate(() => {
      const off = window.orcStats();
      const on = window.orcStats({ slowFrames: true });
      return { hasOff: 'slowFrames' in off, frames: on.slowFrames.frames, p95: on.slowFrames.p95, worst: on.slowFrames.worst };
    });
    assert.equal(liveSlow.hasOff, false, 'orcStats() without the option keeps no slowFrames');
    assert.ok(liveSlow.frames > 0, `live orcStats({ slowFrames: true }) must have counted pictures: ${JSON.stringify(liveSlow)}`);
    assert.equal(typeof liveSlow.p95, 'number');
    assert.equal(typeof liveSlow.worst, 'number');
    // After game stops, #orc-stats is removed and window.orcStats() does not call drawStats() or waits().
    await statsPage.evaluate(() => window.__fireOom());
    await statsPage.locator('#stop').waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(await statsPage.locator('#orc-stats').count(), 0, 'stop() removes #orc-stats');
    const [stoppedBefore, stoppedSnap, stoppedAfter] = await statsPage.evaluate(() => {
      const b = { ...window.__statsCalls }, s = window.orcStats(), a = { ...window.__statsCalls };
      return [b, s, a];
    });
    assert.deepEqual(stoppedAfter, stoppedBefore, 'orcStats() must not call WASM exports after game stopped');
    assert.equal(stoppedSnap.draws, 1);
    await statsPage.close();

    // 3. ?tool&stats: tool mode must NOT create #orc-stats panel.
    const toolPage = await browser.newPage({ viewport: { width: 640, height: 360 } });
    await toolPage.goto(`${url}?tool&stats`);
    await toolPage.waitForFunction(() => window.orc?.then((x) => x.ok), null, { timeout: 20000 });
    assert.equal(await toolPage.locator('#orc-stats').count(), 0, 'tool mode must never attach #orc-stats');
    await toolPage.close();
  } finally {
    await browser.close();
    interrupt(c);
    await over;
    g.end();
  }
});

test('folder publish and --one-file embed #orc-weights cleanly and work with ?stats', async () => {
  const g = game(({ swap, write }) => {
    swap('game/game.blood', '"colours.txt"', '"ship.glb"');
    write('assets/ship.glb', mkGlb(1024, 1024));
    write('CREDITS.md', 'Test author\n- assets/ship.glb: Test author, made here, MIT\n');
  });
  try {
    assert.equal((await g.orc('play', 'win')).code, 0);
    const folderRes = await g.orc('publish', '--json');
    assert.equal(folderRes.code, 0, JSON.stringify(folderRes.json));
    const folderHtml = fs.readFileSync(g.file('publish/index.html'), 'utf8');
    assert.match(folderHtml, /<script type="application\/json" id="orc-weights">/);
    assert.match(folderHtml, /"ship\.glb"/);
    assert.ok(fs.existsSync(g.file('publish/stats.js')), 'stats.js copied into published folder');

    const oneRes = await g.orc('publish', '--one-file', '--json');
    assert.equal(oneRes.code, 0, JSON.stringify(oneRes.json));
    const oneHtml = fs.readFileSync(g.file('publish.html'), 'utf8');
    assert.match(oneHtml, /files\['stats\.js'\]/);
    const m = /<script type="application\/json" id="orc-weights">([\s\S]*?)<\/script>/.exec(oneHtml);
    assert.ok(m, '--one-file keeps #orc-weights for packaged ship.glb');
    assert.deepEqual(Object.keys(JSON.parse(m[1])), ['ship.glb']);
    assert.deepEqual(Object.keys(weightsOf(g.at)), ['ship.glb']);
  } finally { g.end(); }
});
