// The mood of a picture against a target (`orc see --match`): the numbers alone on made-up pictures, then the command on a real game.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { jpeg } from '../lib/jpeg.mjs';
import { SPAN, differences, figureOf, horizonOf, lab, lookOf, lost, matchLines, measure, pictureKind, readable, viewsOf } from '../lib/match.mjs';
import { png } from '../lib/png.mjs';
import { game } from './kit.mjs';

const W = 320, H = 180;
const screen = (v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.min(1, v) ** (1 / 2.4) - 0.055));
/** A made-up land under a sky, in light and not in numbers of the screen: hills far away, walls, and a ground with stones. The light can be turned as a game's can. */
function scene({ exposure = 1, sun = [1, 0.9, 0.75], sky = [0.2, 0.4, 0.8], horizon = [0.6, 0.7, 0.8], shade = 0.25, haze = 0, seed = 1, open = true } = {}) {
  const p = new Uint8ClampedArray(W * H * 4), noise = (x, y) => { const n = Math.sin((x * 12.9898 + y * 78.233 + seed * 37.7)) * 43758.5453; return n - Math.floor(n); };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4, edge = H * 0.4 + 6 * Math.sin(x / 23 + seed);
    let c;
    if (open && y < edge) c = sky.map((v, i) => v + (horizon[i] - v) * (y / edge) ** 2);
    else {
      const far = y < edge + 24 ? 1 : 0.1, lit = noise(x >> 3, y >> 3) > 0.45 ? 1 : 0, stuff = y > H * 0.7 ? [0.42, 0.38, 0.3] : [0.3, 0.34, 0.2], grain = 0.7 + 0.6 * noise(x >> 1, y >> 1);
      const light = stuff.map((v, i) => v * grain * (sun[i] * lit + sky[i] * shade * 1.6)), gone = Math.min(0.95, haze * far);
      c = light.map((v, i) => v + (horizon[i] - v) * gone);
    }
    for (let i = 0; i < 3; i++) p[o + i] = screen(Math.max(0, c[i] * exposure));
    p[o + 3] = 255;
  }
  return p;
}
const mood = (s) => measure(scene(s), W, H);
const compare = (mine, target, look = null) => differences(mood(mine), mood(target), look);

test('match: L*a*b* gives the known values, and the settings are read only when they are whole', () => {
  const near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 0.05, `${a} is not ${b}`));
  near(lab(255, 255, 255), [100, 0, 0]);
  near(lab(0, 0, 0), [0, 0, 0]);
  near(lab(255, 0, 0), [53.24, 80.09, 67.2]);
  near(lab(0, 0, 255), [32.3, 79.19, -107.86]);
  const look = { sun: [1, 1, 0], sunColor: 'FFEED2FF', sky: '306CBCFF', horizon: 'B8D2E2FF', shade: 0.45, vivid: 0, exposure: 1, clouds: 0.3, stars: 0, haze: 0, mist: 0, painted: false };
  assert.equal(lookOf(look).sunColor, 0xffeed2);
  assert.equal(lookOf(look).sunHeight, 45);
  for (const bad of [undefined, null, {}, { ...look, exposure: null }, { ...look, sky: 'blue' }]) assert.equal(lookOf(bad), null);
});

test('match: the horizon follows the camera, so what is seen from above has no sky', () => {
  assert.ok(Math.abs(horizonOf({ ahead: [0, 0, -1], lens: 60 }) - 0.52) < 0.001);
  assert.equal(horizonOf({ ahead: [0, -0.9, -0.436], lens: 50 }), 0);
  assert.equal(horizonOf({ ahead: [0, 1, 0], lens: 50 }), 1);
  const p = scene();
  assert.ok(measure(p, W, H).areas.sky.share > 0.3);
  assert.equal(measure(p, W, H, { horizon: 0 }).areas.sky, null);
});

test('match: the same mood is near although the pictures differ, and one changed setting is found, with its direction', () => {
  const same = compare({ seed: 1 }, { seed: 5 });
  assert.equal(same.near, true, JSON.stringify(same));
  assert.ok(same.distance < 0.6);
  const first = (r) => r.differences[0], of = (r, what) => r.differences.find((d) => d.what === what);

  const dark = compare({ exposure: 0.35 }, { seed: 5 }, { exposure: 1.2000000476837158, shade: 0.4, vivid: 0, haze: 0, mist: 0, clouds: 0.3, sunColor: 0xffeed2, sky: 0x306cbc, horizon: 0xb8d2e2, sunHeight: 40 });
  assert.equal(dark.near, false);
  assert.match(of(dark, 'brightness').says, /darker/);
  const exposure = of(dark, 'brightness').settings[0];
  assert.equal(exposure.name, 'p.exposure');
  assert.equal(exposure.now, 1.2);
  assert.ok(exposure.try > 2.6 && exposure.try <= 3.6, `${exposure.try} is not about 3.4`);
  assert.ok(of(dark, 'brightness').off > 1);

  const cold = compare({ sun: [0.7, 0.85, 1.1] }, { sun: [1.2, 0.8, 0.4], seed: 5 });
  assert.match(of(cold, 'warmth of the light').says, /colder/);
  assert.equal(of(cold, 'warmth of the light').settings[0].name, 'p.sun_color');
  assert.ok(of(cold, 'warmth of the light').off > 1);

  const sky = compare({ sky: [0.2, 0.4, 0.8] }, { sky: [0.5, 0.25, 0.12], horizon: [0.9, 0.5, 0.2], seed: 5 });
  assert.match(first(sky).what, /sky/);
  assert.match(first(sky).says, /colder/);

  const fog = compare({ haze: 0.6 }, { seed: 5 }), far = of(fog, 'clarity far away');
  assert.match(far.says, /washed out/);
  assert.equal(far.settings[0].name, 'p.haze');
  assert.ok(far.off > 1);
  assert.match(of(compare({ seed: 5 }, { haze: 0.6 }), 'clarity far away').says, /clearer/);

  const flat = compare({ shade: 1 }, { shade: 0.08, seed: 5 });
  assert.match(of(flat, 'shadow depth').says, /paler/);
  assert.equal(of(flat, 'shadow depth').settings[0].name, 'p.shade');

  // The same sky over a darker land is no matter of exposure, which darkens both, and a sky without colour is one of clouds.
  const look = { exposure: 1, shade: 0.4, vivid: 0, haze: 0, mist: 0, clouds: 0.2, sunColor: 0xffeed2, sky: 0x306cbc, horizon: 0xb8d2e2, sunHeight: 40 };
  const less = compare({}, { sun: [0.25, 0.22, 0.18], seed: 5 }, look), names = of(less, 'brightness').settings.map((s) => s.name);
  assert.ok(['p.sun', 'p.sun_color'].includes(names[0]) && names.at(-1) === 'p.exposure', `${names}`);
  const grey = of(compare({}, { sky: [0.5, 0.5, 0.5], horizon: [0.6, 0.6, 0.6], seed: 5 }, look), 'fullness of the sky').settings[0];
  assert.deepEqual([grey.name, grey.now, grey.try], ['p.clouds', 0.2, 0.6]);
  for (const r of [cold, sky, less]) assert.ok(!of(r, 'warmth of the light').settings.some((s) => s.name === 'p.sun'), 'a low sun is not warmer by itself');
  for (const r of [dark, cold, sky, fog, flat]) for (let i = 1; i < r.differences.length; i++) assert.ok(r.differences[i - 1].off >= r.differences[i].off, 'the biggest first');
});

test('match: the proposals fit together: each setting gets one, the sky is meant for the new exposure, a first step is said to be one', () => {
  const look = { exposure: 1, shade: 0.4, vivid: 0, haze: 0, mist: 0, clouds: 0.2, sunColor: 0xffeed2, sky: 0x306cbc, horizon: 0xb8d2e2, sunHeight: 40 };
  const parts = (c) => [c >> 16, (c >> 8) & 255, c & 255], apart = (a, b) => Math.max(...parts(Number(a)).map((v, i) => Math.abs(v - parts(b)[i])));
  // Only the exposure is another one: then the colours of the sky stay as they are.
  const dark = compare({}, { exposure: 0.45, seed: 5 }, look), sky = dark.differences.find((d) => d.what === 'brightness of the sky').settings;
  assert.ok(apart(sky.find((s) => s.name === 'p.horizon').try ?? look.horizon, look.horizon) < 14 && sky.every((s) => /meant for p\.exposure 0\.\d+/.test(s.how)), JSON.stringify(sky));
  const night = compare({}, { exposure: 0.05, seed: 5 }, look).differences.find((d) => d.what === 'brightness').settings.at(-1);
  assert.equal(night.name, 'p.exposure');
  assert.match(night.how, /a first step/);
  // Darker, and the lit parts stand out more: one setting does both, and no two points pull the sun both ways.
  const dusk = compare({ shade: 0.9 }, { shade: 0.02, sun: [0.7, 0.6, 0.5], seed: 5 }, look), of = (what) => dusk.differences.find((d) => d.what === what).settings;
  assert.ok(of('contrast').some((s) => s.name === 'p.shade' && /^down/.test(s.how)), JSON.stringify(of('contrast')));
  assert.ok(!dusk.differences.some((d) => d.settings.some((s) => s.name === 'p.sun_color' && /^brighter/.test(s.how))));
  // From a blue sky to an orange one: the way doesn't lead over green.
  const evening = compare({}, { sky: [0.9, 0.35, 0.08], horizon: [1, 0.5, 0.12], seed: 5 }, look).differences.find((d) => d.what === 'warmth of the sky').settings;
  // A brighter sky over a darker ground: exposure follows the sky, and only that.
  const split = compare({ sky: [0.1, 0.2, 0.4], horizon: [0.3, 0.35, 0.4] }, { sun: [0.2, 0.18, 0.15], shade: 0.1, sky: [0.4, 0.6, 0.9], horizon: [0.9, 0.95, 1], seed: 5 }, look), at = (what) => split.differences.find((d) => d.what === what).settings;
  assert.ok(!at('brightness').some((s) => s.name === 'p.exposure'), JSON.stringify(at('brightness')));
  assert.ok(at('brightness of the sky')[0].name === 'p.exposure' && at('brightness of the sky')[0].try > look.exposure, JSON.stringify(at('brightness of the sky')));
  // A sky that fits already is not proposed again for the shade under it.
  const shadeOf = (other) => compare({ sky: [0.2, 0.4, 0.8] }, { ...other, seed: 5 }, look).differences.find((d) => d.what === 'warmth of the shade').settings[0].name;
  assert.equal(shadeOf({}), "the things' `color`");
  assert.equal(shadeOf({ sky: [0.9, 0.35, 0.08], horizon: [1, 0.5, 0.12] }), 'p.sky');
  const violet = compare({}, { sky: [0.6, 0.12, 0.7], horizon: [0.8, 0.4, 0.8], seed: 5 }, look).differences.find((d) => d.what === 'tint of the sky');
  assert.ok(violet.off > 1 && /greener|deep blue/.test(violet.says), JSON.stringify(violet));
  // What is further off goes first: high up or low down.
  const firstOf = (other) => compare({}, { ...other, seed: 5 }, look).differences.find((d) => d.what === 'warmth of the sky').settings[0].name;
  assert.equal(firstOf({ sky: [0.8, 0.35, 0.1] }), 'p.sky');
  assert.equal(firstOf({ horizon: [1, 0.4, 0.08] }), 'p.horizon');
  for (const name of ['p.sky', 'p.horizon']) { const [red, green, blue] = parts(Number(evening.find((s) => s.name === name).try)); assert.ok(red > green && green > blue, `${name} ${[red, green, blue]}`); }
  for (const other of [{ sun: [0.4, 0.6, 1.2], sky: [0.7, 0.5, 0.2] }, { exposure: 0.4, sky: [0.6, 0.3, 0.1], shade: 0.7 }, { haze: 0.6, sun: [1.4, 0.7, 0.2] }]) {
    const tries = new Map();
    for (const s of compare({}, { ...other, seed: 5 }, look).differences.flatMap((d) => d.settings)) {
      if (s.try === undefined) continue;
      assert.equal(tries.get(s.name) ?? s.try, s.try, `${s.name} is proposed twice`);
      tries.set(s.name, s.try);
    }
  }
});

test('match: haze that is off is turned on and never off, black gives no colour to try, and without values the directions still agree', () => {
  const look = { exposure: 1, shade: 0.4, vivid: 0, haze: 0, mist: 0, clouds: 0.2, sunColor: 0xffeed2, sky: 0x306cbc, horizon: 0xb8d2e2, sunHeight: 40 };
  const haze = (now) => compare({}, { haze: 0.6, seed: 5 }, { ...look, haze: now }).differences.flatMap((d) => d.settings).find((s) => s.name === 'p.haze');
  assert.match(haze(0).how, /^on: 0 is off/);
  assert.deepEqual([haze(0).now, haze(0).try], [0, 250]);
  assert.notEqual(haze(1).try, 0);
  assert.ok(haze(300).try < 300 && haze(300).try >= 1);

  const black = compare({}, { sky: [0.9, 0.35, 0.08], horizon: [1, 0.5, 0.12], seed: 5 }, { ...look, sky: 0, horizon: 0, sunColor: 0x010101 }).differences;
  for (const s of black.flatMap((d) => d.settings)) assert.notEqual(s.try, s.now ?? null, `${s.name} is to stay as it is`);
  assert.ok(Number(black.find((d) => d.what === 'warmth of the sky').settings.find((s) => s.name === 'p.sky').try) > 0);

  for (const other of [{ shade: 0.02, sun: [0.7, 0.6, 0.5] }, { shade: 1, exposure: 0.6 }, { sun: [0.3, 0.2, 0.1], haze: 0.5 }]) for (const l of [null, look]) {
    const first = new Map();
    for (const d of compare({ shade: 0.4 }, { ...other, seed: 5 }, l).differences) for (const s of d.settings.filter((x) => x.name === 'p.shade')) {
      const way = /^(up|down)/.exec(s.how)[1];
      assert.ok(!first.has(s.name) || first.get(s.name) === way || s.after, `${s.name} goes both ways and nothing says so`);
      if (!first.has(s.name)) first.set(s.name, way);
    }
  }
});

test('match: a setting that has no room left is not named, a closed hall gets its lamps, and a sky on one side only is said', () => {
  const look = { exposure: 1, shade: 0.4, vivid: 1, haze: 0, mist: 0, clouds: 0, sunColor: 0, sky: 0x16110d, horizon: 0x1e1610 };
  const r = differences(measure(scene({ sun: [0.5, 0.5, 0.5], open: false }), W, H, { horizon: 0 }), mood({ sun: [1.4, 0.7, 0.2] }), look);
  const names = r.differences.flatMap((d) => d.settings.map((s) => s.name));
  assert.ok(!names.includes('p.sun_color') && !names.includes('p.sun'), 'no sun shines in there');
  assert.ok(names.includes('the lamps\' `color`'));
  // Its strongest lamp says where the colour is now, and what is warmer.
  const told = { sun: [0, 1, 0], sunColor: '000000FF', sky: '16110DFF', horizon: '1E1610FF', shade: 0.4, vivid: 1, exposure: 1, clouds: 0, stars: 0, haze: 0, mist: 0, painted: false };
  const lit = lookOf(told, [{ source: 'glow', selected: true, color: [1, 0, 0] }, { source: 'lamp', selected: true, color: [1, 1, 1] }]);
  assert.equal(lit.lamp, 0xffffff);
  assert.equal(lookOf(told).lamp, undefined);
  const warmer = differences(measure(scene({ sun: [0.5, 0.5, 0.5], open: false }), W, H, { horizon: 0 }), mood({ sun: [1.4, 0.7, 0.2] }), lit).differences.find((d) => d.what === 'warmth of the light').settings[0], c = Number(warmer.try);
  assert.ok(warmer.now === '0xFFFFFF' && (c >> 16) > (c & 255) + 40, JSON.stringify(warmer));
  assert.ok(!r.differences.some((d) => d.what === 'fullness of colour' && d.settings.some((s) => s.name === 'p.vivid' && /up/.test(s.how))));
  assert.ok(!r.differences.some((d) => /sky/.test(d.what)));
  assert.match(r.notes.join(' '), /The target shows a sky and yours shows none/);
});

test('match: what the picture loses on its way is said: near things in the dark, under haze or without colour, and a figure that sinks into what is behind it', () => {
  const near = (s, figure) => readable(scene(s), W, H, figure), first = near({}), says = (now) => lost(now, first).map((l) => l.what);
  assert.deepEqual(says(first), []);
  assert.deepEqual(lost(first), [], 'a first picture has lost nothing');
  assert.deepEqual(says(near({ exposure: 1.4 })), []);
  assert.deepEqual(says(near({ exposure: 0.8 })), []);
  assert.ok(says(near({ exposure: 0.04 })).includes('foreground'));
  assert.ok(lost(near({ exposure: 0.04 })).some((l) => l.what === 'foreground' && l.first === undefined), 'the dark is said without a first picture, too');
  assert.ok(says(near({ haze: 3 })).includes('haze over near things'));
  assert.ok(says(near({ sun: [0.6, 0.72, 1.05], sky: [0.3, 0.3, 0.32] })).includes('colour of near things'));

  // A bright figure before the wall, and one in the wall's own colour. The bright sky right above its head doesn't make that one easy to see.
  const actors = [{ file: 'small.glb', inView: true, screenBox: [0, 0, 20, 20] }, { file: 'hero.glb', inView: true, screenBox: [300, 160, 360, 300] }, { file: 'hidden.glb', inView: false, screenBox: null }], hero = figureOf(actors, 640, 360);
  assert.equal(hero.file, 'hero.glb');
  assert.equal(figureOf([], 640, 360), null);
  const wall = [0, 0, 0], plain = scene();
  for (let y = 80; y < 150; y++) for (let x = 100; x < 150; x++) for (const i of [0, 1, 2]) wall[i] += plain[(y * W + x) * 4 + i] / 3500;
  const drawn = (c) => { const p = scene(); for (let y = 80; y < 150; y++) for (let x = 150; x < 180; x++) p.set([...c.map(Math.round), 255], (y * W + x) * 4); return readable(p, W, H, hero); }, bright = drawn([230, 190, 150]), faint = drawn(wall);
  assert.ok(bright.figure > 25, JSON.stringify(bright));
  assert.deepEqual(lost(bright, bright), []);
  assert.ok(faint.figure < bright.figure * 0.3, JSON.stringify(faint));
  assert.ok(lost(faint, bright).some((x) => x.what === 'figure' && x.first === bright.figure));

  const m = { target: 'dusk.jpg', ...compare({ exposure: 0.04 }, { exposure: 0.04, seed: 5 }), before: { first: 6.9, last: 2.1 }, lost: lost(near({ exposure: 0.04 }), first) }, text = matchLines(m).join('\n');
  assert.match(text, /2\.1 last time, 6\.9 at first/);
  assert.match(text, /LOST: What is near lies in the dark[\s\S]*Stop here and keep the picture readable/);
});

test('match: of the remembered views only whole ones count, and of those only the known numbers', () => {
  const key = 'a'.repeat(64), good = { first: { distance: 3, readable: { contrast: 5, darkest: 10, brightest: 80, colour: 12, figure: 20 } }, last: { distance: 2 } }, file = (views) => JSON.stringify({ views });
  assert.deepEqual(viewsOf(file({ [key]: { ...good, more: 'words' } })), { [key]: good });
  const { figure, ...none } = good.first.readable;
  assert.deepEqual(viewsOf(file({ [key]: { ...good, first: { distance: 3, readable: none } } }))[key].first.readable, none);
  for (const bad of ['', 'null', '{ not whole', '[]', file('oops'), file([1, 2]), file(null), file({ other: good }), file({ [key]: null }), file({ [key]: 'yes' }),
    file({ [key]: { ...good, last: {} } }), file({ [key]: { ...good, first: { distance: 3, readable: 'yes' } } }), file({ [key]: { ...good, first: { distance: 3, readable: { ...good.first.readable, darkest: '10' } } } }),
    file({ [key]: { ...good, first: { distance: 3, readable: { ...good.first.readable, figure: null } } } })]) assert.deepEqual(viewsOf(bad), {}, bad);
});

test('match: black bars of a film are left out', () => {
  const p = scene({ seed: 5 }), barred = new Uint8ClampedArray(W * (H + 50) * 4);
  for (let i = 3; i < barred.length; i += 4) barred[i] = 255;
  barred.set(p, 25 * W * 4);
  const m = measure(barred, W, H + 50), r = differences(mood({}), m);
  assert.deepEqual(m.shape, [W, H]);
  assert.equal(r.near, true);
  assert.match(r.notes.join(' '), /Black bars at the edges of the target/);
});

test('match: the text names numbers, the place and the setting, and says what it can\'t say', () => {
  const r = compare({ exposure: 0.35, haze: 0.8 }, { seed: 5 }), text = matchLines({ target: 'dusk.jpg', ...r }).join('\n');
  assert.match(text, /not near yet, [\d.]+ from the mood of dusk\.jpg/);
  assert.match(text, /1\. .* against .* in the target/);
  assert.match(text, /try p\./);
  assert.match(matchLines({ target: 'dusk.jpg', ...compare({}, { seed: 5 }) }).join('\n'), /NEAR ENOUGH[\s\S]*only an eye can say/);
  assert.ok(Object.values(SPAN).every((n) => n > 0));
});

test('match: kinds and sizes are read from a picture\'s head, before anything is opened', () => {
  const small = png(64, 48, () => 90), photo = jpeg(new Uint8Array(64 * 48 * 3).fill(90), 64, 48, 'color');
  assert.deepEqual(pictureKind(small), { type: 'image/png', width: 64, height: 48 });
  assert.deepEqual(pictureKind(photo), { type: 'image/jpeg', width: 64, height: 48 });
  const webp = Buffer.alloc(40);
  webp.write('RIFF', 0); webp.write('WEBPVP8X', 8); webp.writeUIntLE(639, 24, 3); webp.writeUIntLE(359, 27, 3);
  assert.deepEqual(pictureKind(webp), { type: 'image/webp', width: 640, height: 360 });
  const tiny = Buffer.alloc(26); tiny.write('RIFF', 0); tiny.write('WEBPVP8L', 8); tiny[20] = 0x2f; tiny.writeUInt32LE(15 | (7 << 14), 21);
  assert.deepEqual(pictureKind(tiny), { type: 'image/webp', width: 16, height: 8 });
  const junk = Buffer.alloc(31, 0x40); junk.write('RIFF', 0); junk.write('WEBPJUNK', 8);
  assert.match(pictureKind(junk).error, /damaged WebP/);
  webp.writeUIntLE(20000, 24, 3);
  assert.match(pictureKind(webp).error, /size that orc doesn't open/);
  const film = Buffer.alloc(40); film.write('ftypisom', 4);
  assert.equal(pictureKind(film).film, true);
  assert.match(pictureKind(photo.subarray(0, 20)).error, /damaged JPEG/);
  for (const n of [0, 1, 3, 5, 13, 31]) assert.ok(pictureKind(Buffer.alloc(n)).error);
  assert.match(pictureKind(Buffer.from('<svg xmlns="x"></svg> and some more letters')).error, /no picture that orc reads/);
});

test('orc see --match: compares a game with a picture of another size, leaves the target alone, and refuses what it can\'t mean', async () => {
  const away = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-target-')), g = game();
  try {
    const target = path.join(away, 'evening.jpg'), rgb = new Uint8Array(400 * 300 * 3), p = scene({ sun: [1.2, 0.7, 0.3], seed: 5 });
    for (let y = 0; y < 300; y++) for (let x = 0; x < 400; x++) for (let c = 0; c < 3; c++) rgb[(y * 400 + x) * 3 + c] = p[(Math.floor(y * H / 300) * W + Math.floor(x * W / 400)) * 4 + c];
    fs.writeFileSync(target, jpeg(rgb, 400, 300, 'color'));
    const before = fs.readFileSync(target), files = () => fs.readdirSync(g.at, { recursive: true }).map(String).filter((f) => !f.startsWith('.orc')).sort(), had = files();

    const r = await g.orc('see', '--size', '320x180', '--match', target, '--json');
    assert.equal(r.code, 0, JSON.stringify(r.json));
    const { match } = r.json;
    assert.equal(match.target, 'evening.jpg');
    assert.equal(match.near, false);
    assert.ok(match.distance > 1 && match.differences.length > 5);
    for (const d of match.differences) assert.ok(d.what && d.area && d.says && Number.isFinite(d.game) && Number.isFinite(d.target) && Number.isFinite(d.off) && Array.isArray(d.settings), JSON.stringify(d));
    assert.ok(match.areas.target.sky.share > 0.2 && match.areas.game.whole.share === 1);
    assert.match(match.notes.join(' '), /doesn't tell its settings/, 'the test game has no orc_inspect');
    assert.ok(!('inspect' in r.json), 'the snapshot is told only when asked for');
    assert.ok(!r.json.hints?.some((h) => /assets/.test(h.what)));
    assert.deepEqual(files(), had, 'nothing of it is put into the game');
    assert.ok(fs.readFileSync(target).equals(before));
    assert.ok(!JSON.stringify(r.json).includes(away), 'the folder it lies in is nobody\'s business');

    // The second time it knows the first, in numbers only.
    assert.ok(!match.before && Array.isArray(match.lost) && match.readable.now.contrast >= 0 && !match.readable.first);
    const again = (await g.orc('see', '--size', '320x180', '--match', target, '--json')).json.match, book = fs.readFileSync(g.file('.orc/see/match.json'), 'utf8');
    assert.deepEqual(again.before, { first: match.distance, last: match.distance });
    assert.deepEqual(again.lost.filter((l) => l.first !== undefined && l.first !== l.now), []);
    assert.ok(!book.includes('evening') && !book.includes(away) && book.length < 1000, book);
    // Another view in between doesn't make it forget this one.
    assert.ok(!(await g.orc('see', '--size', '320x180', '--at', '2s', '--match', target, '--json')).json.match.before);
    assert.ok((await g.orc('see', '--size', '320x180', '--match', target, '--json')).json.match.before);
    // Another seed is another world.
    assert.ok(!(await g.orc('see', '--size', '320x180', '--seed', '2', '--match', target, '--json')).json.match.before);
    // A link in its place is replaced, and what it leads to stays as it is.
    fs.writeFileSync(path.join(away, 'mine.txt'), 'mine');
    fs.rmSync(g.file('.orc/see/match.json'));
    fs.symlinkSync(path.join(away, 'mine.txt'), g.file('.orc/see/match.json'));
    assert.ok(!(await g.orc('see', '--size', '320x180', '--match', target, '--json')).json.match.before);
    assert.equal(fs.readFileSync(path.join(away, 'mine.txt'), 'utf8'), 'mine');
    assert.ok(fs.lstatSync(g.file('.orc/see/match.json')).isFile());
    fs.writeFileSync(g.file('.orc/see/match.json'), '{ not whole');
    assert.ok(!(await g.orc('see', '--size', '320x180', '--match', target, '--json')).json.match.before);

    // Its own picture is as near as can be.
    const own = await g.orc('see', '--size', '320x180', '--no-words', '--out', path.join(away, 'own.png'), '--json');
    assert.equal(own.code, 0);
    const same = await g.orc('see', '--size', '320x180', '--match', path.join(away, 'own.png'));
    assert.equal(same.code, 0, same.text);
    assert.match(same.text, /match: NEAR ENOUGH, 0 from the mood of own\.png/);

    // One that would be packed with the game is told.
    fs.copyFileSync(target, g.file('assets/evening.jpg'));
    const packed = await g.orc('see', '--size', '320x180', '--match', 'assets/evening.jpg', '--json');
    assert.equal(packed.code, 0);
    assert.ok(packed.json.hints.some((h) => /orc publish packs/.test(h.what)), JSON.stringify(packed.json.hints));

    fs.mkdirSync(g.file('assets/refs'));
    fs.renameSync(g.file('assets/evening.jpg'), g.file('assets/refs/evening.jpg'));
    fs.symlinkSync(g.file('assets/refs/evening.jpg'), path.join(away, 'link.jpg'));
    const linked = await g.orc('see', '--size', '320x180', '--match', path.join(away, 'link.jpg'), '--json');
    assert.ok(linked.json.hints.some((h) => h.where === 'assets/refs/evening.jpg'), JSON.stringify(linked.json.hints));
    fs.rmSync(g.file('assets/refs'), { recursive: true });

    // A strip one point high is a strange target and no reason to break.
    fs.writeFileSync(path.join(away, 'strip.png'), png(8192, 1, (x) => x % 256));
    const strip = await g.orc('see', '--size', '320x180', '--match', path.join(away, 'strip.png'), '--json');
    assert.equal(strip.code, 0, JSON.stringify(strip.json));
    assert.ok(Number.isFinite(strip.json.match.distance));

    const film = path.join(away, 'film.mp4'), broken = path.join(away, 'broken.png');
    fs.writeFileSync(film, Buffer.concat([Buffer.alloc(4), Buffer.from('ftypisom'), Buffer.alloc(40)]));
    fs.writeFileSync(broken, png(64, 64, () => 9).subarray(0, 60));
    for (const [args, says] of [
      [['--match', path.join(away, 'nothing.jpg')], /does not exist/],
      [['--match', away], /not a regular file/],
      [['--match', 'https://example.com/a.jpg'], /not an address/],
      [['--match', film], /is a film/],
      [['--match', broken], /can't be opened/],
      [['--match', target, '--strip', '4'], /one picture at a time/],
      [['--match', target, '--at', '1s', '--at', '2s'], /one picture at a time/],
      [['--match', target, '--compare', target], /don't go together/],
      [['--match', target, '--out', target], /where this picture would be written/],
      [['--match', target, '--out', away], /is a folder/],
    ]) {
      const bad = await g.orc('see', '--size', '320x180', ...args, '--json');
      assert.equal(bad.code, 2, `${args}: ${JSON.stringify(bad.json)}`);
      assert.ok(bad.json.problems.some((x) => says.test(x.what)), `${args}: ${JSON.stringify(bad.json.problems)}`);
      assert.ok(!JSON.stringify(bad.json).includes(away), `${args}: the folder it lies in is said`);
    }
    assert.ok(fs.readFileSync(target).equals(before));
  } finally { g.end(); fs.rmSync(away, { recursive: true, force: true }); }
});
