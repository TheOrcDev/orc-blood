// Screenshot comparison (`orc see --compare` / `--diff-out` / `--threshold`, `orc check --compare-shots`) (#37 Slice 1).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { judge } from '../lib/check.mjs';
import zlib from 'node:zlib';
import {
  MAX_PNG_DIM,
  TILE,
  checkOutputTarget,
  checkpointShotName,
  compareRgba,
  parseThreshold,
  readValidatedPng,
  samePath,
  validatePngBuffer,
  worstTile,
} from '../lib/compare.mjs';
import { build } from '../lib/project.mjs';
import { stopped } from '../lib/say.mjs';
import { Stage } from '../lib/stage.mjs';
import { game } from './kit.mjs';
import { WINDOWS, link } from './windows.mjs';

const mkPngHeader = (w, h, extra = Buffer.alloc(0)) => {
  const b = Buffer.alloc(33 + extra.length);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'ascii');
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  extra.copy(b, 33);
  return b;
};

test('compare.mjs: validates PNG headers/dimensions, thresholds, unrounded diffFraction, and symlink aliasing', () => {
  assert.deepEqual(validatePngBuffer(mkPngHeader(640, 360)), { width: 640, height: 360 });
  assert.match(validatePngBuffer(Buffer.from('not a png')).error, /too short/);
  assert.match(validatePngBuffer(Buffer.alloc(40, 0x41)).error, /not a PNG/);
  const badIhdr = mkPngHeader(64, 64);
  badIhdr.write('XXXX', 12, 'ascii');
  assert.match(validatePngBuffer(badIhdr).error, /malformed PNG header/);
  assert.match(validatePngBuffer(mkPngHeader(0, 64)).error, /unsupported PNG dimensions/);
  assert.match(validatePngBuffer(mkPngHeader(MAX_PNG_DIM + 1, 64)).error, /unsupported PNG dimensions/);
  assert.match(validatePngBuffer(mkPngHeader(8000, 8000)).error, /unsupported PNG dimensions/, 'exceeds MAX_PNG_PIXELS');

  // Threshold parsing.
  assert.equal(parseThreshold(undefined), 0);
  assert.equal(parseThreshold('0'), 0);
  assert.equal(parseThreshold('0.05'), 0.05);
  assert.equal(parseThreshold('1'), 1);
  for (const bad of ['', '   ', '-0.01', '1.01', 'NaN', 'Infinity', 'abc']) {
    assert.throws(() => parseThreshold(bad), (e) => e.name === 'Stopped', JSON.stringify(bad));
    assert.throws(() => parseThreshold(bad, 'tile-threshold'), (e) => e.name === 'Stopped' && /--tile-threshold/.test(e.message), JSON.stringify(bad));
  }

  // Exact unrounded diffFraction and amplified diff RGBA.
  const a = new Uint8ClampedArray([
    100, 100, 100, 255,   // unchanged
    200, 10, 10, 255,     // changed (dr = 190)
    10, 20, 30, 255,      // within tolerance (dr+dg+db = 9 <= 12)
    0, 0, 0, 255,         // unchanged
  ]);
  const b = new Uint8ClampedArray([
    100, 100, 100, 255,
    10, 10, 10, 255,
    13, 23, 33, 255,
    0, 0, 0, 255,
  ]);
  const cmp = compareRgba(a, b, 2, 2, { writeDiff: true });
  assert.equal(cmp.changedPixels, 1);
  assert.equal(cmp.totalPixels, 4);
  assert.equal(cmp.diffFraction, 0.25);
  assert.equal(cmp.maxChannelDelta, 190);
  assert.equal(cmp.diffRgba[4], 255, 'changed pixel highlighted bright red/magenta');
  assert.equal(cmp.diffRgba[0], 35, 'unchanged pixel dimmed grayscale');

  // Shared checkpoint filename helper.
  assert.equal(checkpointShotName('plays/win.play', 30, 'mid'), 'win-step-30-mid.png');
  assert.equal(checkpointShotName('plays/a b.play', 0), 'a_b-step-0.png');
  assert.equal(checkpointShotName('plays/a_b.play', 0), 'a_b-step-0.png');

  // Symlink aliasing and directory rejection in readValidatedPng.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-compare-alias-'));
  try {
    const realDir = path.join(dir, 'real'), linkDir = path.join(dir, 'linked');
    fs.mkdirSync(realDir);
    fs.writeFileSync(path.join(realDir, 'base.png'), mkPngHeader(64, 64));
    link(realDir, linkDir);
    assert.equal(samePath(path.join(realDir, 'base.png'), path.join(linkDir, 'base.png')), true);
    assert.equal(samePath(path.join(realDir, 'future.png'), path.join(linkDir, 'future.png')), true, 'resolves not-yet-created file under symlinked dir');
    assert.match(readValidatedPng(realDir).error, /not a regular file/);
    assert.match(readValidatedPng(path.join(realDir, 'missing.png')).error, /does not exist/);
    if (!WINDOWS) {
      const fifo = path.join(dir, 'pipe.png');
      execFileSync('mkfifo', [fifo]);
      assert.match(checkOutputTarget(fifo, []).error, /not a regular file/, 'rejects FIFO output');
      assert.match(readValidatedPng(fifo).error, /not a regular file/, 'rejects FIFO baseline without hanging');
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('orc see --compare: identical pass, changed fail with diff.png, exact boundary equality, bad/missing/mismatched baselines, and aliases', async () => {
  const g = game();
  try {
    // 1. Save clean baseline.
    const baseRun = await g.orc('see', '--size', '320x180', '--out', 'baselines/start.png', '--json');
    assert.equal(baseRun.code, 0, JSON.stringify(baseRun.json));
    const baseBytes = g.read('baselines/start.png');

    // 2. Identical render passes with diffFraction === 0 and leaves baseline untouched.
    const same = await g.orc('see', '--size', '320x180', '--out', 'actual.png', '--compare', 'baselines/start.png', '--diff-out', 'diff-same.png', '--json');
    assert.equal(same.code, 0, JSON.stringify(same.json));
    assert.deepEqual(same.json.compare, {
      baseline: 'baselines/start.png',
      diffFraction: 0,
      changedPixels: 0,
      totalPixels: 320 * 180,
      maxChannelDelta: 0,
      threshold: 0,
      passed: true,
      diffFile: 'diff-same.png',
    });
    assert.ok(g.read('baselines/start.png').equals(baseBytes), 'baseline stays immutable');
    assert.ok(validatePngBuffer(g.read('diff-same.png')).width === 320);

    // 3. Different camera angle fails with non-empty diff.png and structured JSON; exact threshold equality passes!
    const moved = await g.orc('see', '--size', '320x180', '--from', '1,0,5', '--to', '1,0,0', '--out', 'moved.png', '--compare', 'baselines/start.png', '--diff-out', 'diff-moved.png', '--json');
    assert.equal(moved.code, 1, JSON.stringify(moved.json));
    assert.equal(moved.json.verdict, 'fail');
    assert.equal(moved.json.compare.passed, false);
    assert.ok(moved.json.compare.diffFraction > 0 && moved.json.compare.changedPixels > 0 && moved.json.compare.maxChannelDelta > 50, JSON.stringify(moved.json.compare));
    assert.equal(moved.json.compare.diffFile, 'diff-moved.png');
    assert.ok(validatePngBuffer(g.read('diff-moved.png')).width === 320);
    // Exact boundary equality: threshold === diffFraction PASSES; slightly below FAILS.
    const exact = await g.orc('see', '--size', '320x180', '--from', '1,0,5', '--to', '1,0,0', '--out', 'moved.png', '--compare', 'baselines/start.png', '--threshold', String(moved.json.compare.diffFraction), '--json');
    assert.equal(exact.code, 0, JSON.stringify(exact.json));
    assert.equal(exact.json.compare.passed, true);
    const below = await g.orc('see', '--size', '320x180', '--from', '1,0,5', '--to', '1,0,0', '--out', 'moved.png', '--compare', 'baselines/start.png', '--threshold', String(Math.max(0, moved.json.compare.diffFraction - 1e-6)), '--json');
    assert.equal(below.code, 1);
    assert.equal(below.json.compare.passed, false);

    // 4. Mismatched dimensions, missing baseline, malformed PNG, oversize IHDR, and corrupt IDAT decode failure all fail cleanly with JSON.
    const mismatch = await g.orc('see', '--size', '160x90', '--out', 'small.png', '--compare', 'baselines/start.png', '--json');
    assert.equal(mismatch.code, 1);
    assert.deepEqual(mismatch.json.compare.sizeMismatch, { rendered: [160, 90], baseline: [320, 180] });

    const missing = await g.orc('see', '--size', '320x180', '--out', 'a.png', '--compare', 'baselines/nope.png', '--json');
    assert.equal(missing.code, 1);
    assert.match(missing.json.compare.error, /does not exist/);

    fs.writeFileSync(g.file('baselines/oversize.png'), mkPngHeader(10000, 10000));
    const oversize = await g.orc('see', '--size', '320x180', '--out', 'a.png', '--compare', 'baselines/oversize.png', '--json');
    assert.equal(oversize.code, 1);
    assert.match(oversize.json.compare.error, /unsupported PNG dimensions/);

    // Valid IHDR 320x180 followed by garbage IDAT -> clean decode failure.
    fs.writeFileSync(g.file('baselines/corrupt.png'), mkPngHeader(320, 180, Buffer.from([0, 0, 0, 4, 0x49, 0x44, 0x41, 0x54, 1, 2, 3, 4])));
    const corrupt = await g.orc('see', '--size', '320x180', '--out', 'a.png', '--compare', 'baselines/corrupt.png', '--json');
    assert.equal(corrupt.code, 1);
    assert.match(corrupt.json.compare.error, /could not be decoded as PNG/);

    // 5. Aliasing (including hardlinks and dangling symlinks) and usage rejections happen before rendering and keep baseline immutable.
    fs.mkdirSync(g.file('.orc/see'), { recursive: true });
    fs.writeFileSync(g.file('.orc/see/picture.png'), baseBytes);
    link(g.file('baselines'), g.file('linked-baselines'));
    fs.linkSync(g.file('baselines/start.png'), g.file('hardlinked-start.png'));
    if (!WINDOWS) fs.symlinkSync(g.file('does-not-exist.png'), g.file('dangling.png'));
    for (const [args, why] of [
      [['--diff-out', 'd.png'], /only with --compare/],
      [['--threshold', '0.01'], /only with --compare/],
      [['--tile-threshold', '0.2'], /only with --compare/],
      [['--compare', 'baselines/start.png', '--threshold', '2'], /out of range/],
      [['--compare', 'baselines/start.png', '--tile-threshold', '2'], /out of range/],
      [['--compare', 'baselines/start.png', '--strip', '3'], /one picture at a time/],
      [['--compare', '.orc/see/picture.png'], /same file/],
      [['--compare', 'baselines/start.png', '--out', 'baselines/start.png'], /same file/],
      [['--compare', 'baselines/start.png', '--out', 'linked-baselines/start.png'], /same file/],
      [['--compare', 'baselines/start.png', '--out', 'hardlinked-start.png'], /same file/],
      ...(!WINDOWS ? [[['--compare', 'baselines/start.png', '--out', 'dangling.png'], /symbolic link/]] : []),
      [['--compare', 'baselines/start.png', '--out', 'ok.png', '--diff-out', 'baselines/start.png'], /same file/],
      [['--compare', 'baselines/start.png', '--out', 'ok.png', '--diff-out', 'hardlinked-start.png'], /same file/],
      ...(!WINDOWS ? [[['--compare', 'baselines/start.png', '--out', 'ok.png', '--diff-out', 'dangling.png'], /symbolic link/]] : []),
      [['--compare', 'baselines/start.png', '--out', 'ok.png', '--diff-out', 'ok.png'], /same file/],
    ]) {
      const r = await g.orc('see', ...args, '--json');
      assert.equal(r.code, 2, `${args.join(' ')}: ${JSON.stringify(r.json)}`);
      assert.match(r.json.problems[0].what, why, args.join(' '));
    }
    assert.ok(g.read('baselines/start.png').equals(baseBytes), 'baseline still immutable after alias/hardlink/symlink attempts');
    if (!WINDOWS) {
      assert.match(checkOutputTarget(g.file('dangling.png'), []).error, /symbolic link/);
      // Reverse link direction: dangling baseline symlink pointing to not-yet-created actual output must fail without creating actual.
      fs.symlinkSync(g.file('fresh-actual.png'), g.file('baselines/dangling-to-actual.png'));
      const rev = await g.orc('see', '--size', '320x180', '--compare', 'baselines/dangling-to-actual.png', '--out', 'fresh-actual.png', '--json');
      assert.equal(rev.code, 2, JSON.stringify(rev.json));
      assert.match(rev.json.problems[0].what, /dangling symbolic link/);
      assert.equal(fs.existsSync(g.file('fresh-actual.png')), false, 'missing target of dangling baseline stays uncreated');
    }
  } finally { g.end(); }
});

test('orc check --compare-shots: rejects .orc/check alias, reports zero comparisons, compares checkpoints, detects collisions', async () => {
  const g = game(({ write }) => {
    write('plays/win.play', 'hold right 10\nexpect state = playing\n');
  });
  try {
    assert.equal((await g.orc('play', 'win')).code, 0);
    fs.mkdirSync(g.file('baselines'), { recursive: true });
    fs.mkdirSync(g.file('.orc/check'), { recursive: true });
    link(g.file('.orc/check'), g.file('check-link'));

    // Rejects aliasing .orc/check (direct and via symlink), quick/tests combos, and missing dir.
    for (const [args, why] of [
      [['--compare-shots', '.orc/check'], /cannot be \.orc\/check/],
      [['--compare-shots', 'check-link'], /cannot be \.orc\/check/],
      [['--compare-shots', 'baselines', '--quick'], /full orc check/],
      [['--threshold', '0.01'], /only with --compare-shots/],
      [['--compare-shots', 'no-such-dir'], /not a folder/],
    ]) {
      const r = await g.orc('check', ...args, '--json');
      assert.equal(r.code, 2, `${args.join(' ')}: ${JSON.stringify(r.json)}`);
      assert.match(r.json.problems[0].what, why);
    }

    // Zero see checkpoints -> explicit failure (never silent pass).
    const zero = await g.orc('check', '--compare-shots', 'baselines', '--json');
    assert.equal(zero.code, 1, JSON.stringify(zero.json));
    assert.deepEqual(zero.json.comparisons, []);
    assert.ok(zero.json.problems.some((p) => /0 screenshots were compared/.test(p.what)), JSON.stringify(zero.json.problems));

    // Add see checkpoint, keep play, save baseline shots, copy into baselines/, then compare -> PASS.
    fs.writeFileSync(g.file('plays/win.play'), 'see start\nhold right 10\nsee moved\nexpect state = playing\n');
    assert.equal((await g.orc('play', 'win')).code, 0);
    const saved = await g.orc('check', '--save-shots', '--json');
    assert.equal(saved.code, 0, JSON.stringify(saved.json));
    for (const shot of saved.json.shots) fs.copyFileSync(g.file(shot), g.file(path.join('baselines', path.basename(shot))));
    const passCmp = await g.orc('check', '--compare-shots', 'baselines', '--json');
    assert.equal(passCmp.code, 0, JSON.stringify(passCmp.json));
    assert.equal(passCmp.json.comparisons.length, 2);
    assert.ok(passCmp.json.comparisons.every((c) => c.passed && c.diffFraction === 0));

    // Mutate visual output (change square colour) -> BOTH checkpoints fail in one run with distinct diff PNGs and baselines untouched.
    const baseStart = g.read('baselines/win-step-0-start.png');
    const baseMoved = g.read('baselines/win-step-10-moved.png');
    const gameBlood = g.read('game/game.blood').toString();
    fs.writeFileSync(g.file('game/game.blood'), gameBlood.replace('0.9, 0.3, 0.1', '0.1, 0.9, 0.2'));
    const failCmp = await g.orc('check', '--compare-shots', 'baselines', '--json');
    assert.equal(failCmp.code, 1, JSON.stringify(failCmp.json));
    assert.equal(failCmp.json.comparisons.length, 2, 'must not break on first comparison failure');
    assert.ok(failCmp.json.comparisons.every((c) => !c.passed && c.diffFraction > 0 && c.diffFile), JSON.stringify(failCmp.json.comparisons));
    assert.notEqual(failCmp.json.comparisons[0].diffFile, failCmp.json.comparisons[1].diffFile);
    for (const c of failCmp.json.comparisons) assert.ok(fs.existsSync(g.file(c.diffFile)), c.diffFile);
    assert.ok(failCmp.json.problems.filter((p) => /checkpoint differs from/.test(p.what)).length === 2, JSON.stringify(failCmp.json.problems));
    assert.ok(g.read('baselines/win-step-0-start.png').equals(baseStart), 'start baseline untouched on failure');
    assert.ok(g.read('baselines/win-step-10-moved.png').equals(baseMoved), 'moved baseline untouched on failure');

    // Per-file symlink and hardlink inside .orc/check/ pointing to baselines must fail cleanly without overwriting baselines.
    fs.rmSync(g.file('.orc/check/win-step-0-start.png'), { force: true });
    fs.rmSync(g.file('.orc/check/diff-win-step-0-start.png'), { force: true });
    if (!WINDOWS) fs.symlinkSync(g.file('baselines/win-step-0-start.png'), g.file('.orc/check/win-step-0-start.png'));
    fs.linkSync(g.file('baselines/win-step-10-moved.png'), g.file('.orc/check/diff-win-step-0-start.png'));
    const linkedOut = await g.orc('check', '--save-shots', '--compare-shots', 'baselines', '--json');
    assert.equal(linkedOut.code, 1, JSON.stringify(linkedOut.json));
    if (!WINDOWS) assert.ok(linkedOut.json.problems.some((p) => /symbolic link/.test(p.what)), JSON.stringify(linkedOut.json.problems));
    assert.ok(linkedOut.json.problems.some((p) => /same file as baseline/.test(p.what)), JSON.stringify(linkedOut.json.problems));
    assert.ok(g.read('baselines/win-step-0-start.png').equals(baseStart), 'symlinked baseline bytes preserved');
    assert.ok(g.read('baselines/win-step-10-moved.png').equals(baseMoved), 'hardlinked baseline bytes preserved');
    fs.rmSync(g.file('.orc/check/win-step-0-start.png'), { force: true });
    fs.rmSync(g.file('.orc/check/diff-win-step-0-start.png'), { force: true });

    // Reverse link direction in check: dangling baseline symlink pointing to a missing checkpoint output (same or other checkpoint)
    // must fail without creating that target and without false PASS.
    if (!WINDOWS) {
      fs.mkdirSync(g.file('dangling-baselines'), { recursive: true });
      fs.copyFileSync(g.file('baselines/win-step-0-start.png'), g.file('dangling-baselines/win-step-0-start.png'));
      fs.symlinkSync(g.file('.orc/check/win-step-0-start.png'), g.file('dangling-baselines/win-step-10-moved.png'));
      fs.rmSync(g.file('.orc/check/win-step-0-start.png'), { force: true });
      const revOther = await g.orc('check', '--save-shots', '--compare-shots', 'dangling-baselines', '--json');
      assert.equal(revOther.code, 1, JSON.stringify(revOther.json));
      assert.equal(fs.existsSync(g.file('.orc/check/win-step-0-start.png')), false, 'missing target pointed at by another checkpoint baseline stays uncreated');
      assert.ok(revOther.json.problems.some((p) => /dangling symbolic link/.test(p.what)), JSON.stringify(revOther.json.problems));

      fs.rmSync(g.file('dangling-baselines/win-step-0-start.png'), { force: true });
      fs.symlinkSync(g.file('.orc/check/win-step-0-start.png'), g.file('dangling-baselines/win-step-0-start.png'));
      const revSame = await g.orc('check', '--save-shots', '--compare-shots', 'dangling-baselines', '--json');
      assert.equal(revSame.code, 1, JSON.stringify(revSame.json));
      assert.equal(fs.existsSync(g.file('.orc/check/win-step-0-start.png')), false, 'missing target pointed at by same checkpoint baseline stays uncreated');
      assert.ok(revSame.json.comparisons.some((c) => c.file === 'win-step-0-start.png' && !c.passed), JSON.stringify(revSame.json.comparisons));
      fs.rmSync(g.file('dangling-baselines'), { recursive: true, force: true });
    }

    // Restore visuals and test actual-vs-diff namespace collision (win.play diff-win-step-0.png vs diff-win.play actual diff-win-step-0.png).
    fs.writeFileSync(g.file('game/game.blood'), gameBlood);
    fs.writeFileSync(g.file('plays/win.play'), 'see\nexpect state = playing\n');
    fs.writeFileSync(g.file('plays/diff-win.play'), 'see\nexpect state = playing\n');
    assert.equal((await g.orc('play', 'plays/win.play')).code, 0);
    assert.equal((await g.orc('play', 'plays/diff-win.play')).code, 0);
    const nsCollide = await g.orc('check', '--save-shots', '--compare-shots', 'baselines', '--json');
    assert.equal(nsCollide.code, 1, JSON.stringify(nsCollide.json));
    assert.ok(nsCollide.json.problems.some((p) => /diff-win-step-0\.png.*collides with/.test(p.what)), JSON.stringify(nsCollide.json.problems));
    fs.rmSync(g.file('plays/diff-win.play'));
    assert.equal((await g.orc('play', '--forget', 'plays/diff-win.play')).code, 0);

    // Filename collision between sanitized play names (plays/a b.play vs plays/a_b.play -> a_b-step-0.png).
    fs.writeFileSync(g.file('plays/a b.play'), 'see\nexpect state = playing\n');
    fs.writeFileSync(g.file('plays/a_b.play'), 'see\nexpect state = playing\n');
    assert.equal((await g.orc('play', 'plays/a b.play')).code, 0);
    assert.equal((await g.orc('play', 'plays/a_b.play')).code, 0);
    const collide = await g.orc('check', '--save-shots', '--json');
    assert.equal(collide.code, 1, JSON.stringify(collide.json));
    assert.ok(collide.json.problems.some((p) => /collides with/.test(p.what)), JSON.stringify(collide.json.problems));

    // Browser unavailable (openStage throws Stopped): --compare-shots MUST fail (never silent pass), while ordinary check keeps fallback.
    fs.rmSync(g.file('plays/a b.play'));
    fs.rmSync(g.file('plays/a_b.play'));
    assert.equal((await g.orc('play', '--forget', 'plays/a b.play')).code, 0);
    assert.equal((await g.orc('play', '--forget', 'plays/a_b.play')).code, 0);
    const noBrowser = async () => { throw stopped('no browser installed', 'Run: orc doctor --install'); };
    const cmpNoBrowser = await judge(g.at, false, false, { compareShots: g.file('baselines'), openStage: noBrowser });
    assert.equal(cmpNoBrowser.answer.verdict, 'fail', JSON.stringify(cmpNoBrowser.answer));
    assert.deepEqual(cmpNoBrowser.answer.comparisons, []);
    assert.ok(cmpNoBrowser.answer.problems.some((p) => /could not compare checkpoint screenshots: no browser installed/.test(p.what)), JSON.stringify(cmpNoBrowser.answer.problems));
    const plainNoBrowser = await judge(g.at, false, false, { openStage: noBrowser });
    assert.equal(plainNoBrowser.answer.verdict, 'pass', 'ordinary orc check keeps unchecked fallback when browser is unavailable');
    assert.ok(plainNoBrowser.answer.unchecked.some((u) => /no browser installed/.test(u)));
  } finally { g.end(); }
});

const fillRgba = (w, h, r, g, b, a = 255) => {
  const u = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < u.length; i += 4) { u[i] = r; u[i + 1] = g; u[i + 2] = b; u[i + 3] = a; }
  return u;
};
const paintBlock = (u, w, x, y, bw, bh, r, g, b) => {
  for (let py = y; py < y + bh; py++) {
    for (let px = x; px < x + bw; px++) {
      const i = (py * w + px) * 4;
      u[i] = r; u[i + 1] = g; u[i + 2] = b;
    }
  }
};
const paintEven = (u, w, h, n, r, g, b) => {
  const total = w * h;
  for (let k = 0; k < n; k++) {
    const i = Math.floor(k * total / n) * 4;
    u[i] = r; u[i + 1] = g; u[i + 2] = b;
  }
};
const pngRgba = (width, height, rgba) => {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < width * 4; x++) raw[row + 1 + x] = rgba[y * width * 4 + x];
  }
  const chunk = (type, data) => {
    const b = Buffer.alloc(data.length + 12);
    b.writeUInt32BE(data.length, 0);
    b.write(type, 4, 'ascii');
    data.copy(b, 8);
    b.writeUInt32BE(zlib.crc32(b.subarray(4, data.length + 8)), data.length + 8);
    return b;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

test('worstTile: 1x1, 1280x720 grid, unchanged first square, exact N, 20x20 block vs even spread', () => {
  // 1 by 1: one square of 1 by 1.
  const a1 = fillRgba(1, 1, 10, 10, 10), b1 = fillRgba(1, 1, 10, 10, 10);
  const same1 = compareRgba(a1, b1, 1, 1, { tiles: true });
  assert.deepEqual(same1.tileCounts, [0]);
  assert.deepEqual(worstTile(same1.tileCounts, 1, 1), { x: 0, y: 0, width: 1, height: 1, changedPixels: 0, diffFraction: 0 });
  b1[0] = 200;
  const diff1 = compareRgba(a1, b1, 1, 1, { tiles: true });
  assert.deepEqual(worstTile(diff1.tileCounts, 1, 1), { x: 0, y: 0, width: 1, height: 1, changedPixels: 1, diffFraction: 1 });

  // 1280 by 720: 20 by 12 squares, the lowest row 16 high. Of equal shares, the first, row by row from the top.
  const counts = new Array(20 * 12).fill(0);
  const first = worstTile(counts, 1280, 720);
  assert.deepEqual(first, { x: 0, y: 0, width: TILE, height: TILE, changedPixels: 0, diffFraction: 0 });
  counts[19] = 1;
  const lastTop = worstTile(counts, 1280, 720);
  assert.equal(lastTop.x, 1216);
  assert.equal(lastTop.y, 0);
  assert.equal(lastTop.width, 64);
  assert.equal(lastTop.height, 64);
  counts[20 * 11 + 19] = 2;
  const lastBottom = worstTile(counts, 1280, 720);
  assert.equal(lastBottom.x, 1216);
  assert.equal(lastBottom.y, 704);
  assert.equal(lastBottom.width, 64);
  assert.equal(lastBottom.height, 16);
  assert.equal(lastBottom.changedPixels, 2);
  assert.equal(lastBottom.diffFraction, 2 / (64 * 16));

  // A share of exactly N passes, as with --threshold.
  const exactA = fillRgba(64, 64, 10, 10, 10), exactB = fillRgba(64, 64, 10, 10, 10);
  paintBlock(exactB, 64, 0, 0, 32, 32, 200, 10, 10);
  const exact = compareRgba(exactA, exactB, 64, 64, { tiles: true });
  const exactWorst = worstTile(exact.tileCounts, 64, 64);
  assert.equal(exact.changedPixels, 1024);
  assert.equal(exactWorst.diffFraction, 0.25);
  assert.equal(exact.diffFraction <= 0.25, true);
  assert.equal(exactWorst.diffFraction <= 0.25, true);
  assert.equal(exact.diffFraction > 0.25 - 1e-15, true);

  // 20 by 20 changed points inside one square of 1280 by 720: whole picture under 1%, that square above 5%.
  const w = 1280, h = 720;
  const base = fillRgba(w, h, 10, 10, 10);
  const block = fillRgba(w, h, 10, 10, 10);
  paintBlock(block, w, 8, 8, 20, 20, 200, 10, 10);
  const blocked = compareRgba(base, block, w, h, { tiles: true, writeDiff: true });
  const blockedWorst = worstTile(blocked.tileCounts, w, h);
  assert.equal(blocked.changedPixels, 400);
  assert.ok(blocked.diffFraction <= 0.01, blocked.diffFraction);
  assert.ok(blockedWorst.diffFraction > 0.05, blockedWorst.diffFraction);
  assert.equal(blockedWorst.x, 0);
  assert.equal(blockedWorst.y, 0);
  assert.equal(blockedWorst.width, 64);
  assert.equal(blockedWorst.height, 64);

  // The same number of changed points spread evenly: both limits hold.
  const spread = fillRgba(w, h, 10, 10, 10);
  paintEven(spread, w, h, 400, 200, 10, 10);
  const even = compareRgba(base, spread, w, h, { tiles: true });
  const evenWorst = worstTile(even.tileCounts, w, h);
  assert.equal(even.changedPixels, 400);
  assert.ok(even.diffFraction <= 0.01, even.diffFraction);
  assert.ok(evenWorst.diffFraction <= 0.05, evenWorst.diffFraction);

  // Without tiles: true there is no list, and the rest of the answer is as before.
  const plain = compareRgba(base, block, w, h, { writeDiff: true });
  assert.equal(plain.tileCounts, undefined);
  assert.equal(plain.changedPixels, blocked.changedPixels);
  assert.equal(plain.diffFraction, blocked.diffFraction);
  assert.deepEqual(plain.diffRgba, blocked.diffRgba);
});

test('compareRgba and Stage.compare give the same tile counts for the same two pictures', async () => {
  const g = game();
  try {
    const made = await build(g.at);
    assert.ok(made.bytes, JSON.stringify(made.problems));
    const stage = await Stage.open(g.at, made.bytes, { width: 64, height: 64, seed: 1n, level: 'low', card: false });
    try {
      for (const { w, h, paint } of [
        { w: 1, h: 1, paint: (u) => { u[0] = 200; } },
        { w: 128, h: 80, paint: (u) => paintBlock(u, 128, 4, 4, 20, 20, 200, 0, 0) },
        { w: 1280, h: 720, paint: (u) => paintBlock(u, 1280, 8, 8, 20, 20, 200, 0, 0) },
      ]) {
        const a = fillRgba(w, h, 10, 10, 10), b = fillRgba(w, h, 10, 10, 10);
        paint(b);
        const viaRgba = compareRgba(a, b, w, h, { tiles: true, writeDiff: true });
        const viaStage = await stage.compare(pngRgba(w, h, a), pngRgba(w, h, b), { writeDiff: true });
        assert.deepEqual([...viaStage.tileCounts], viaRgba.tileCounts, `${w}x${h} tileCounts`);
        assert.equal(viaStage.changedPixels, viaRgba.changedPixels, `${w}x${h} changedPixels`);
        assert.equal(viaStage.diffFraction, viaRgba.diffFraction, `${w}x${h} diffFraction`);
        assert.deepEqual(worstTile(viaStage.tileCounts, w, h), worstTile(viaRgba.tileCounts, w, h), `${w}x${h} worstTile`);
      }
    } finally { await stage.close(); }
  } finally { g.end(); }
});

test('orc see --tile-threshold: 20x20 block vs even spread, both limits, JSON, lines, and no new fields without the option', async () => {
  const g = game();
  try {
    const clean = await g.orc('see', '--size', '1280x720', '--no-words', '--out', 'clean.png', '--json');
    assert.equal(clean.code, 0, JSON.stringify(clean.json));
    const made = await build(g.at);
    assert.ok(made.bytes, JSON.stringify(made.problems));
    const stage = await Stage.open(g.at, made.bytes, { width: 64, height: 64, seed: 1n, level: 'low', card: false });
    let untouchedDiff;
    try {
      const encodePainted = async (paint) => {
        const b64 = await (await stage.desk()).evaluate(async ({ b64, paint }) => {
          const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
          const img = await createImageBitmap(new Blob([bin], { type: 'image/png' }));
          const canvas = new OffscreenCanvas(img.width, img.height), ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0);
          img.close?.();
          const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
          if (paint.block) {
            const { x, y, w, h, r, g, b } = paint.block;
            for (let py = y; py < y + h; py++) {
              for (let px = x; px < x + w; px++) {
                const i = (py * canvas.width + px) * 4;
                data.data[i] = r; data.data[i + 1] = g; data.data[i + 2] = b;
              }
            }
          } else {
            const { n, r, g, b } = paint.even, total = canvas.width * canvas.height;
            for (let k = 0; k < n; k++) {
              const i = Math.floor(k * total / n) * 4;
              data.data[i] = r; data.data[i + 1] = g; data.data[i + 2] = b;
            }
          }
          ctx.putImageData(data, 0, 0);
          const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
          let s = '';
          for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
          return btoa(s);
        }, { b64: g.read('clean.png').toString('base64'), paint });
        return Buffer.from(b64, 'base64');
      };
      fs.writeFileSync(g.file('pixel.png'), await encodePainted({ block: { x: 8, y: 8, w: 1, h: 1, r: 200, g: 10, b: 10 } }));
      fs.writeFileSync(g.file('block.png'), await encodePainted({ block: { x: 8, y: 8, w: 20, h: 20, r: 200, g: 10, b: 10 } }));
      fs.writeFileSync(g.file('even.png'), await encodePainted({ even: { n: 400, r: 200, g: 10, b: 10 } }));
    } finally { await stage.close(); }

    const pixel = await g.orc('see', '--size', '1280x720', '--no-words', '--compare', 'pixel.png', '--threshold', '1', '--tile-threshold', '0');
    assert.equal(pixel.code, 1, pixel.text);
    assert.match(pixel.text, /worst square: 0\.0244% at 0,0 \(64 x 64\), above 0%/);

    // Without --tile-threshold, JSON, the line, and the diff picture are as before.
    const plainJson = await g.orc('see', '--size', '1280x720', '--no-words', '--out', 'plain.png', '--compare', 'clean.png', '--diff-out', 'diff-plain.png', '--json');
    assert.equal(plainJson.code, 0, JSON.stringify(plainJson.json));
    assert.deepEqual(Object.keys(plainJson.json.compare).sort(), ['baseline', 'changedPixels', 'diffFile', 'diffFraction', 'maxChannelDelta', 'passed', 'threshold', 'totalPixels'].sort());
    assert.equal(plainJson.json.compare.tileThreshold, undefined);
    assert.equal(plainJson.json.compare.worstTile, undefined);
    const plainText = await g.orc('see', '--size', '1280x720', '--no-words', '--compare', 'clean.png', '--diff-out', 'diff-plain-text.png');
    assert.equal(plainText.code, 0, plainText.text);
    assert.match(plainText.text, /compare: 0\.00% pixels differ/);
    assert.doesNotMatch(plainText.text, /worst square/);
    untouchedDiff = g.read('diff-plain.png');

    // 20 by 20 inside one square: passes with --threshold 0.01 alone, fails with --tile-threshold 0.05 added.
    const whole = await g.orc('see', '--size', '1280x720', '--no-words', '--compare', 'block.png', '--threshold', '0.01', '--diff-out', 'diff-block-whole.png', '--json');
    assert.equal(whole.code, 0, JSON.stringify(whole.json));
    assert.equal(whole.json.compare.passed, true);
    assert.ok(whole.json.compare.diffFraction <= 0.01, JSON.stringify(whole.json.compare));
    assert.equal(whole.json.compare.tileThreshold, undefined);
    const tiled = await g.orc('see', '--size', '1280x720', '--no-words', '--compare', 'block.png', '--threshold', '0.01', '--tile-threshold', '0.05', '--diff-out', 'diff-block-tile.png', '--json');
    assert.equal(tiled.code, 1, JSON.stringify(tiled.json));
    assert.equal(tiled.json.compare.passed, false);
    assert.equal(tiled.json.compare.tileThreshold, 0.05);
    assert.equal(tiled.json.compare.worstTile.x, 0);
    assert.equal(tiled.json.compare.worstTile.y, 0);
    assert.equal(tiled.json.compare.worstTile.width, 64);
    assert.equal(tiled.json.compare.worstTile.height, 64);
    assert.ok(tiled.json.compare.worstTile.diffFraction > 0.05, JSON.stringify(tiled.json.compare.worstTile));
    assert.match(tiled.json.problems[0].what, /worst square: .* at 0,0 \(64 x 64\), above 5%/);
    const tiledText = await g.orc('see', '--size', '1280x720', '--no-words', '--compare', 'block.png', '--threshold', '0.01', '--tile-threshold', '0.05');
    assert.equal(tiledText.code, 1, tiledText.text);
    assert.match(tiledText.text, /worst square: [\d.]+% at 0,0 \(64 x 64\), above 5%/);
    assert.match(tiledText.text, /FAIL/);
    assert.doesNotMatch(tiledText.text, /above threshold 1\.00%/);
    assert.ok(g.read('diff-block-whole.png').equals(g.read('diff-block-tile.png')), 'diff picture is the same to the byte with or without --tile-threshold');

    // As many changed points spread evenly: both limits hold.
    const spread = await g.orc('see', '--size', '1280x720', '--no-words', '--compare', 'even.png', '--threshold', '0.01', '--tile-threshold', '0.05', '--json');
    assert.equal(spread.code, 0, JSON.stringify(spread.json));
    assert.equal(spread.json.compare.passed, true);
    assert.ok(spread.json.compare.worstTile.diffFraction <= 0.05, JSON.stringify(spread.json.compare.worstTile));

    // Nothing changed: the worst square is the first, with 0.
    const none = await g.orc('see', '--size', '1280x720', '--no-words', '--compare', 'clean.png', '--tile-threshold', '0.2', '--json');
    assert.equal(none.code, 0, JSON.stringify(none.json));
    assert.deepEqual(none.json.compare.worstTile, { x: 0, y: 0, width: 64, height: 64, changedPixels: 0, diffFraction: 0 });
    assert.equal(none.json.compare.tileThreshold, 0.2);

    // Both limits broken: one problem that names both.
    const moved = await g.orc('see', '--size', '1280x720', '--no-words', '--from', '1,0,5', '--to', '1,0,0', '--compare', 'clean.png', '--threshold', '0.01', '--tile-threshold', '0.05', '--json');
    assert.equal(moved.code, 1, JSON.stringify(moved.json));
    assert.equal(moved.json.problems.filter((p) => /differs from/.test(p.what)).length, 1);
    assert.match(moved.json.problems[0].what, /above threshold 1\.00%/);
    assert.match(moved.json.problems[0].what, /worst square: .* above 5%/);

    // Different sizes, a bad or missing baseline: as today. Nothing is said about squares.
    const mismatch = await g.orc('see', '--size', '160x90', '--out', 'small.png', '--compare', 'clean.png', '--tile-threshold', '0.2', '--json');
    assert.equal(mismatch.code, 1);
    assert.equal(mismatch.json.compare.tileThreshold, undefined);
    assert.equal(mismatch.json.compare.worstTile, undefined);
    assert.ok(mismatch.json.compare.sizeMismatch);
    const missing = await g.orc('see', '--size', '1280x720', '--no-words', '--compare', 'nope.png', '--tile-threshold', '0.2', '--json');
    assert.equal(missing.code, 1);
    assert.match(missing.json.compare.error, /does not exist/);
    assert.equal(missing.json.compare.tileThreshold, undefined);
    assert.equal(missing.json.compare.worstTile, undefined);

    // The no-option diff picture stayed as it was when written.
    assert.ok(g.read('diff-plain.png').equals(untouchedDiff));
  } finally { g.end(); }
});
