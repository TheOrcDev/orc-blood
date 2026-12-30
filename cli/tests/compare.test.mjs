// Screenshot comparison (`orc see --compare` / `--diff-out` / `--threshold`, `orc check --compare-shots`) (#37 Slice 1).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { judge } from '../lib/check.mjs';
import {
  MAX_PNG_DIM,
  checkOutputTarget,
  checkpointShotName,
  compareRgba,
  parseThreshold,
  readValidatedPng,
  samePath,
  validatePngBuffer,
} from '../lib/compare.mjs';
import { stopped } from '../lib/say.mjs';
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
      [['--compare', 'baselines/start.png', '--threshold', '2'], /out of range/],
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
