// Scene inspector JSON (`orc see --inspect`) and visual debug overlays (`orc see --debug`) (#37 Slice 2).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { throwAway } from '../lib/cache.mjs';
import {
  boxScreenProjection,
  buildDebugDrawList,
  enrichInspect,
  formatInspectLine,
  groundFootprint,
  parseDebugModes,
  projectPoint,
  projectSegment,
} from '../lib/debug.mjs';
import { validateInspect } from '../web/game.js';
import { validatePngBuffer } from '../lib/compare.mjs';
import { game } from './kit.mjs';

const ORC = path.join(import.meta.dirname, '../orc.mjs');

function runOrc(cwd, ...args) {
  return new Promise((done, fail) => {
    const c = spawn(process.execPath, [ORC, ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'] }), out = [], err = [];
    c.stdout.on('data', (d) => out.push(d));
    c.stderr.on('data', (d) => err.push(d));
    c.on('close', (code) => {
      const text = Buffer.concat(out).toString(), said = Buffer.concat(err).toString();
      if (!args.includes('--json')) return done({ code, text, said });
      try { done({ code, json: JSON.parse(text), said }); } catch { fail(Error(`no JSON from orc ${args.join(' ')}: ${text}\n${said}`)); }
    });
  });
}

test('debug.mjs: mode parsing, ground footprint (horizon/up/down), near-plane clipping, camera inside AABB, and overlay draw list', () => {
  // Mode parsing.
  assert.deepEqual(parseDebugModes('lights'), ['lights']);
  assert.deepEqual(parseDebugModes('Solids, LIGHTS, bounds, lights'), ['lights', 'bounds', 'solids']);
  assert.deepEqual(parseDebugModes('rays'), ['rays']);
  assert.deepEqual(parseDebugModes('all'), ['lights', 'bounds', 'solids', 'rays']);
  for (const bad of ['', '   ', 'nope', 'lights,bad']) {
    assert.throws(() => parseDebugModes(bad), (e) => e.name === 'Stopped', JSON.stringify(bad));
  }

  // Ground footprint: tilted-down camera hits y=0 on all 4 corners.
  const downCam = { eye: [0, 10, 10], ahead: [0, -0.7071068, -0.7071068], up: [0, 0.7071068, -0.7071068], lens: 50, near: 0.1, aspect: 16 / 9 };
  const downFp = groundFootprint(downCam, 1280, 720);
  for (const k of ['topLeft', 'topRight', 'bottomRight', 'bottomLeft']) {
    assert.ok(Array.isArray(downFp[k]) && downFp[k].length === 3 && downFp[k][1] === 0 && downFp[k].every(Number.isFinite), k);
  }
  assert.ok(downFp.topLeft[0] < 0 && downFp.topRight[0] > 0 && downFp.topLeft[2] < downFp.bottomLeft[2]);

  // Horizon camera: top rays look above y=0 -> null; bottom rays hit y=0.
  const horizonCam = { eye: [0, 2, 0], ahead: [0, 0, -1], up: [0, 1, 0], lens: 60, near: 0.1, aspect: 16 / 9 };
  const horFp = groundFootprint(horizonCam, 1280, 720);
  assert.equal(horFp.topLeft, null);
  assert.equal(horFp.topRight, null);
  assert.ok(Array.isArray(horFp.bottomLeft) && horFp.bottomLeft[1] === 0 && horFp.bottomLeft[2] < 0);
  assert.ok(Array.isArray(horFp.bottomRight) && horFp.bottomRight[1] === 0 && horFp.bottomRight[2] < 0);

  // Upward camera: all 4 corners miss y=0 -> all null.
  const upCam = { eye: [0, 2, 0], ahead: [0, 0.8, -0.6], up: [0, 0.6, 0.8], lens: 50, near: 0.1, aspect: 16 / 9 };
  const upFp = groundFootprint(upCam, 1280, 720);
  assert.deepEqual(upFp, { topLeft: null, topRight: null, bottomRight: null, bottomLeft: null });

  // Near-plane clipping: segment wholly behind near returns null; segment crossing near clips cleanly without inverting.
  assert.equal(projectPoint(horizonCam, [0, 2, 5], 1280, 720), null, 'point behind camera');
  assert.equal(projectSegment(horizonCam, [0, 2, 5], [1, 2, 1], 1280, 720), null, 'segment wholly behind near plane');
  const clipped = projectSegment(horizonCam, [0, 2, -5], [0, 2, 5], 1280, 720);
  assert.ok(clipped && clipped.every(Number.isFinite), 'segment crossing near plane clips cleanly');
  assert.ok(Math.abs(clipped[0] - 640) < 1 && Math.abs(clipped[2] - 640) < 1, 'axis-aligned ray stays centered after near clip');

  // Frustum AABB projection: in front, behind, and camera inside AABB.
  const front = boxScreenProjection(horizonCam, [[-1, 1, -6], [1, 3, -4]], 1280, 720);
  assert.equal(front.inView, true);
  assert.ok(front.screenBox && front.screenBox[0] < front.screenBox[2] && front.screenBox[1] < front.screenBox[3]);

  const behind = boxScreenProjection(horizonCam, [[-1, 1, 2], [1, 3, 5]], 1280, 720);
  assert.deepEqual(behind, { inView: false, screenBox: null });

  // Camera inside AABB: tiny box inside near plane is clipped; narrow forward box covers a centered strip; large enclosing room covers full viewport.
  const tinyInside = boxScreenProjection(horizonCam, [[-0.01, 1.99, -0.01], [0.01, 2.01, 0.01]], 1280, 720);
  assert.deepEqual(tinyInside, { inView: false, screenBox: null }, 'tiny ±0.01 box around eye with near=0.1 is fully clipped');

  const narrowInside = boxScreenProjection(horizonCam, [[-0.01, 1.99, -5], [0.01, 2.01, 1]], 1280, 720);
  assert.equal(narrowInside.inView, true, 'narrow box extending past near plane is visible');
  assert.ok(narrowInside.screenBox[0] > 400 && narrowInside.screenBox[2] < 880 && narrowInside.screenBox[1] > 200 && narrowInside.screenBox[3] < 520, `narrow strip should not claim full viewport: ${JSON.stringify(narrowInside.screenBox)}`);

  const largeInside = boxScreenProjection(horizonCam, [[-5, 0, -5], [5, 5, 5]], 1280, 720);
  assert.deepEqual(largeInside, { inView: true, screenBox: [0, 0, 1280, 720] }, 'large enclosing room covers full viewport');

  // Enrich + debug draw list + truncation counts (>512 things, >128 lamps).
  const manyThings = Array.from({ length: 512 }, (_, idx) => ({
    index: idx, shape: 'box', id: null, file: null, at: [0, 2, -5], size: [1, 1, 1],
    bounds: [[-0.5, 1.5, -5.5], [0.5, 2.5, -4.5]], casts: true, held: idx === 1, seen: idx < 500, triangles: 12,
  }));
  const manyLamps = [
    { source: 'lamp', at: [0, 2, -4], reach: 6, color: [1, 1, 1], casts: true, priority: true, selected: true, rejected: false, shadowSlot: 0 },
    { source: 'glow', at: [1, 2, -4], reach: 4, color: [1, 0.8, 0.2], casts: false, priority: false, selected: true, rejected: false, shadowSlot: null },
    ...Array.from({ length: 126 }, (_, k) => ({
      source: 'lamp', at: [-1 - k * 0.1, 2, -4], reach: 5, color: [1, 0.2, 0.2], casts: false, priority: false, selected: false, rejected: true, shadowSlot: null,
    })),
  ];
  const enriched = enrichInspect({
    camera: horizonCam,
    flags: { wet: false, wetLevel: null, beams: false, reflect: false, sea: false, bloom: 1, pictured: true, haze: 0, mist: 0 },
    thingCount: 600, seenThingCount: 550, thingsTruncated: true,
    things: manyThings,
    actorCount: 1, actorsTruncated: false,
    actors: [{ index: 0, file: 'hero.glb', at: [1, 0, -6], tall: 1.8, yaw: 0, bounds: [[0.5, 0, -6.5], [1.5, 1.8, -5.5]], casts: true, seen: true, triangles: 200 }],
    lampCount: 140, selectedLampCount: 2, lampCap: 2, lampsTruncated: true,
    lamps: manyLamps,
    solidCount: 1, solidsTruncated: false,
    solids: [{ form: 'block', middle: [0, -0.5, -5], yaw: 0, bounds: [[-5, -1, -10], [5, 0, 0]] }],
    topTriangles: [{ name: 'actor:hero.glb', kind: 'actor', instances: 1, triangles: 200 }],
  }, 1280, 720);
  const draw = buildDebugDrawList(enriched, ['lights', 'bounds', 'solids'], 1280, 720);
  assert.ok(draw.segments.some((s) => s.color === '#00e5ff'), 'shadow light cyan');
  assert.ok(draw.segments.some((s) => s.color === '#ffd43b'), 'active light / held item gold');
  assert.ok(draw.segments.some((s) => s.color === '#ff4d6d' && s.dash.length > 0), 'rejected light dashed red');
  assert.ok(draw.segments.some((s) => s.color === '#38d9a9'), 'thing bounds teal');
  assert.ok(draw.segments.some((s) => s.color === '#4dabf7'), 'actor bounds blue');
  assert.ok(draw.segments.some((s) => s.color === '#da77f2'), 'solid bounds purple');
  assert.ok(draw.markers.some((m) => m.label === 'S0'), 'shadow slot label');
  assert.ok(draw.legend.some((l) => l.text === 'rejected lights (138, showing 126)'), JSON.stringify(draw.legend));
  const summary = formatInspectLine(enriched);
  assert.match(summary, /600 things \(550 in view, showing 512\)/, summary);
  assert.match(summary, /2\/140 lights \(1 shadows, 138 rejected, showing 128\)/, summary);

  // Debug rays: a hit, a miss, and JSON without rays (older games).
  const horizonForRays = horizonCam;
  const withRays = enrichInspect({
    camera: horizonForRays,
    flags: { wet: false, wetLevel: null, beams: false, reflect: false, sea: false, bloom: 1, pictured: true, haze: 0, mist: 0 },
    thingCount: 0, actorCount: 0, lampCount: 0, lampCap: 4, solidCount: 0,
    things: [], actors: [], lamps: [], solids: [], topTriangles: [],
    rayCount: 3, raysTruncated: false,
    rays: [
      { from: [0, 2, -1], to: [0, 2, -5], met: true, normal: [0, 1, 0], which: 1, end: [0, 2, -21] },
      { from: [2, 2, -1], to: [2, 2, -21], met: false },
    ],
  }, 1280, 720);
  const rayDraw = buildDebugDrawList(withRays, ['rays'], 1280, 720);
  assert.ok(rayDraw.segments.some((s) => s.color === '#51cf66' && (!s.dash || s.dash.length === 0)), 'hit segment solid green');
  assert.ok(rayDraw.segments.some((s) => s.color === '#ff4d6d' && s.dash.length > 0), 'miss / remainder dashed red');
  assert.ok(rayDraw.segments.some((s) => s.color === '#ffffff'), 'hit normal white');
  assert.ok(rayDraw.markers.some((m) => m.dot && m.color === '#ffffff'), 'hit marker');
  assert.ok(rayDraw.legend.some((l) => l.text === 'rays (2/3)'), JSON.stringify(rayDraw.legend));
  assert.ok(rayDraw.legend.some((l) => l.text === 'hits (1)'), JSON.stringify(rayDraw.legend));
  const rayLine = formatInspectLine(withRays);
  assert.match(rayLine, /3 rays/, rayLine);

  const withoutRays = enrichInspect({
    camera: horizonForRays,
    flags: { wet: false, wetLevel: null, beams: false, reflect: false, sea: false, bloom: 1, pictured: true, haze: 0, mist: 0 },
    thingCount: 0, actorCount: 0, lampCount: 0, lampCap: 4, solidCount: 0,
    things: [], actors: [], lamps: [], solids: [], topTriangles: [],
  }, 1280, 720);
  const emptyRayDraw = buildDebugDrawList(withoutRays, ['rays'], 1280, 720);
  assert.equal(emptyRayDraw.segments.length, 0);
  assert.ok(emptyRayDraw.legend.some((l) => l.text === 'rays (0)'), JSON.stringify(emptyRayDraw.legend));
  assert.ok(emptyRayDraw.legend.some((l) => l.text === 'hits (0)'), JSON.stringify(emptyRayDraw.legend));
  assert.doesNotMatch(formatInspectLine(withoutRays), /rays/);

  // Validation rejects malformed inspect payloads cleanly with GameError instead of throwing TypeError.
  for (const bad of [
    null, [], { things: 1 },
    { camera: horizonCam, thingCount: 0, actorCount: 0, lampCount: 1, lampCap: 4, solidCount: 0, things: [], actors: [], lamps: [{}], solids: [], topTriangles: [] },
    { camera: { eye: [0, 0], ahead: [0, 0, -1], up: [0, 1, 0], lens: 50, near: 0.1 }, thingCount: 0, actorCount: 0, lampCount: 0, lampCap: 4, solidCount: 0, things: [], actors: [], lamps: [], solids: [], topTriangles: [] },
    { camera: horizonCam, thingCount: -1, actorCount: 0, lampCount: 0, lampCap: 4, solidCount: 0, things: [], actors: [], lamps: [], solids: [], topTriangles: [] },
  ]) {
    assert.throws(() => validateInspect(bad), (e) => e.name === 'GameError', JSON.stringify(bad));
    if (bad) assert.throws(() => enrichInspect(bad, 1280, 720), (e) => e.name === 'GameError', JSON.stringify(bad));
  }
});

test('orc see --inspect / --debug on games with missing, empty, or malformed orc_inspect fails cleanly with actionable errors', async () => {
  const g = game();
  const emptyExp = game(({ swap }) => {
    swap('game/web.blood', '@export("orc_problem")', '@export("orc_inspect")\npub fn orc_inspect(_h: u64, _mode: u32, mut _out: [u8]) -> u32 { 0 }\n@export("orc_problem")');
  });
  const badShape = game(({ swap }) => {
    swap('game/web.blood', '@export("orc_problem")', '@export("orc_inspect")\npub fn c_inspect(_h: u64, mode: u32, mut out: [u8]) -> u32 { if mode != 2 { return 0 } ; copy_out(mut out, std.bytes.of_str("{\\"things\\":1}")) }\n@export("orc_problem")');
  });
  try {
    // Reject bad flags upfront.
    const badMode = await g.orc('see', '--debug', 'bogus', '--json');
    assert.equal(badMode.code, 2);
    assert.match(badMode.json.problems[0].what, /unknown --debug layer/);
    const withStrip = await g.orc('see', '--strip', '4', '--inspect', '--json');
    assert.equal(withStrip.code, 2);
    assert.match(withStrip.json.problems[0].what, /single pictures/);

    // Game without orc_inspect returns inspect: null and a clear problem naming orc_inspect.
    const noInsp = await g.orc('see', '--size', '320x180', '--inspect', '--json');
    assert.equal(noInsp.code, 1, JSON.stringify(noInsp.json));
    assert.equal(noInsp.json.inspect, null);
    assert.ok(noInsp.json.problems.some((p) => /does not export orc_inspect/.test(p.what)), JSON.stringify(noInsp.json.problems));

    // Present export returning 0 bytes must FAIL (never silent PASS).
    const zeroInsp = await emptyExp.orc('see', '--size', '320x180', '--inspect', '--json');
    assert.equal(zeroInsp.code, 1, JSON.stringify(zeroInsp.json));
    assert.equal(zeroInsp.json.inspect, null);
    assert.ok(zeroInsp.json.problems.some((p) => /returned no scene data/.test(p.what)), JSON.stringify(zeroInsp.json.problems));
    const zeroDbg = await emptyExp.orc('see', '--size', '320x180', '--debug', 'lights', '--json');
    assert.equal(zeroDbg.code, 1, JSON.stringify(zeroDbg.json));
    assert.ok(zeroDbg.json.problems.some((p) => /returned no scene data/.test(p.what)), JSON.stringify(zeroDbg.json.problems));

    // Malformed JSON shape like {"things":1} fails cleanly with an actionable contract error (no TypeError).
    const mal = await badShape.orc('see', '--size', '320x180', '--inspect', '--json');
    assert.equal(mal.code, 1, JSON.stringify(mal.json));
    assert.ok(mal.json.problems.some((p) => /orc_inspect/.test(p.what)), JSON.stringify(mal.json.problems));
  } finally { g.end(); emptyExp.end(); badShape.end(); }
});

test('orc see --inspect and --debug end-to-end on kit/plain game: byte-identical ordinary see, drawStats consistency, debug+compare order, and emptiness on original pixels', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-inspect-e2e-'));
  const dir = path.join(tmp, 'space-check');
  try {
    const made = await runOrc(tmp, 'new', dir, '--from', 'space', '--json');
    assert.equal(made.code, 0, JSON.stringify(made.json));

    // 1. Ordinary `orc see` vs `--inspect` produce byte-identical PNGs and identical numbers (no state changes).
    const plain = await runOrc(dir, 'see', '--size', '320x180', '--level', 'low', '--out', 'plain.png', '--json');
    assert.equal(plain.code, 0, JSON.stringify(plain.json));
    assert.equal(plain.json.inspect, undefined, 'ordinary orc see omits inspect');
    const plainBytes = fs.readFileSync(path.join(dir, 'plain.png'));

    const insp = await runOrc(dir, 'see', '--size', '320x180', '--level', 'low', '--inspect', '--out', 'insp.png', '--json');
    assert.equal(insp.code, 0, JSON.stringify(insp.json));
    assert.ok(fs.readFileSync(path.join(dir, 'insp.png')).equals(plainBytes), 'ordinary see and --inspect see are byte-identical');
    assert.deepEqual(insp.json.numbers, plain.json.numbers, 'inspection never changes simulation state');

    // 2. Consistency with drawStats and schema invariants.
    const d = insp.json.inspect;
    assert.ok(d && d.camera && d.camera.groundFootprint && d.flags && Array.isArray(d.things) && Array.isArray(d.lamps) && Array.isArray(d.topTriangles));
    assert.equal(d.thingCount, insp.json.drawn.things.total, 'thingCount matches drawStats.things.total');
    if (!d.thingsTruncated) {
      assert.equal(d.things.filter((t) => t.seen).length, insp.json.drawn.things.seen, 'seen things match drawStats.things.seen');
    }
    assert.equal(d.lampCount, insp.json.drawn.lights.total, 'lampCount matches drawStats.lights.total');
    assert.equal(d.lampCap, insp.json.drawn.lights.cap, 'lampCap matches drawStats.lights.cap');
    assert.equal(d.lamps.filter((l) => l.selected).length, insp.json.drawn.lights.selected, 'selected lights match drawStats.lights.selected');
    assert.ok(d.topTriangles.length > 0 && d.topTriangles[0].triangles > 0);

    // Text output includes concise inspect summary line.
    const inspText = await runOrc(dir, 'see', '--size', '320x180', '--level', 'low', '--inspect', '--out', 'insp-txt.png');
    assert.equal(inspText.code, 0, inspText.text);
    assert.match(inspText.text, /inspect: \d+ things \(\d+ in view\), \d+ actors, \d+\/\d+ lights/);

    // 3. `--debug lights,bounds` combined with `--compare plain.png`:
    //    `--compare` checks the clean rendered picture BEFORE the debug overlay (PASS 0%),
    //    while the written output PNG has the X-ray debug overlay composited on top (differs from plain.png).
    const dbg = await runOrc(dir, 'see', '--size', '320x180', '--level', 'low', '--debug', 'lights,bounds', '--out', 'debug.png', '--compare', 'plain.png', '--json');
    assert.equal(dbg.code, 0, JSON.stringify(dbg.json));
    assert.equal(dbg.json.compare.passed, true, 'compare checks clean render before debug overlay');
    assert.equal(dbg.json.compare.diffFraction, 0);
    assert.deepEqual(dbg.json.debug, ['lights', 'bounds']);
    const dbgBytes = fs.readFileSync(path.join(dir, 'debug.png'));
    assert.equal(validatePngBuffer(dbgBytes).width, 320);
    assert.ok(!dbgBytes.equals(plainBytes), 'debug overlay modifies the saved output PNG');

    // 4. Emptiness check runs on original rendered pixels BEFORE `--debug` overlay, and `p.debug_solid` shows in inspect.
    const gameBlood = path.join(dir, 'game/game.blood');
    const origSrc = fs.readFileSync(gameBlood, 'utf8');
    fs.writeFileSync(gameBlood, origSrc.replace(
      'race(mut p, g)',
      'p.camera = kit.camera(kit.vec3(0.0, 2.0, 8.0), kit.vec3(0.0, 1.0, 0.0), 50.0) ; p.sky = kit.rgb(0x000000) ; p.horizon = kit.rgb(0x000000) ; p.sun_color = kit.rgb(0x000000) ; p.clouds = 0.0 ; p.stars = 0.0 ; p.bloom = 0.0 ; p.lamp(kit.vec3(0.0, 1.0, 0.0), kit.rgb(0xFFCC44), 6.0, 2.0) ; p.debug_solid(kit.block(kit.vec3(0.0, 0.0, 0.0), kit.vec3(4.0, 1.0, 4.0)))',
    ));
    const emptyDbg = await runOrc(dir, 'see', '--size', '320x180', '--level', 'low', '--debug', 'lights,solids', '--out', 'empty-dbg.png', '--json');
    assert.equal(emptyDbg.code, 1, JSON.stringify(emptyDbg.json));
    assert.equal(emptyDbg.json.look.colours, 1, 'original rendered pixels are single-colour before debug overlay');
    assert.ok(emptyDbg.json.problems.some((p) => /one colour|drew nothing/.test(p.what)), JSON.stringify(emptyDbg.json.problems));
    assert.equal(emptyDbg.json.inspect.solidCount, 1);
    assert.equal(emptyDbg.json.inspect.solids[0].form, 'block');
    assert.equal(emptyDbg.json.inspect.lampCount, 1);
    assert.equal(validatePngBuffer(fs.readFileSync(path.join(dir, 'empty-dbg.png'))).width, 320);
  } finally { throwAway(tmp); }
});

test('orc see --inspect and --debug smoke check on arena starter', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-inspect-arena-'));
  const dir = path.join(tmp, 'arena-check');
  try {
    const made = await runOrc(tmp, 'new', dir, '--from', 'arena', '--json');
    assert.equal(made.code, 0, JSON.stringify(made.json));
    const r = await runOrc(dir, 'see', '--size', '320x180', '--level', 'low', '--inspect', '--debug', 'lights,bounds', '--out', 'arena-debug.png', '--json');
    assert.equal(r.code, 0, JSON.stringify(r.json));
    assert.ok(r.json.inspect.thingCount > 0 && r.json.inspect.topTriangles.length > 0);
    assert.equal(r.json.inspect.thingCount, r.json.drawn.things.total);
    assert.equal(r.json.inspect.lampCount, r.json.drawn.lights.total);
    assert.equal(validatePngBuffer(fs.readFileSync(path.join(dir, 'arena-debug.png'))).width, 320);
  } finally { throwAway(tmp); }
});
