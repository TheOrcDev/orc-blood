// A game's own sound files, with a module that has nothing of the kit and no sounds but these. The files are made here, by numbers. Needs the
// tools and the browser.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { PRELOAD_BYTES, PRELOAD_CUES, isWavOrMp3, judged, measure, measureAll, partOf, preloadHints, wav } from '../lib/sound.mjs';
import { nameless } from '../lib/credits.mjs';
import { readSounds } from '../web/game.js';
import { RATE, Sounds, softened } from '../web/sound.js';
import { reader } from '../lib/project.mjs';
import { game, says } from './kit.mjs';

const tone = (seconds, loud = 0.5, soft = 0.01) => Float32Array.from({ length: Math.round(RATE * seconds) }, (_, i) => Math.sin(2 * Math.PI * 300 * i / RATE) * loud * (soft ? Math.min(1, i / RATE / soft, (seconds - i / RATE) / soft) : 1));
const SOUNDS = [{ name: 'gate', loops: false, vary: 0, file: 'gate.wav' }, { name: 'rain', loops: true, vary: 0, file: 'sky/rain.wav' }];
const EXPORTS = `/// Sounds from files, and nothing else.
namespace game

@export("orc_sounds")
pub fn c_sounds(mut out: [u8]) -> u32 { copy_out(mut out, std.bytes.of_str("${JSON.stringify(SOUNDS).replaceAll('"', '\\"')}")) }
@export("orc_sound")
pub fn c_sound(_i: u32, mut _out: [f32]) -> u32 { 0 }
@export("orc_heard")
pub fn c_heard(_h: u64, mut out: [u8]) -> u32 { copy_out(mut out, std.bytes.of_str("hold rain 0.5 1\\n")) }
`;

test('sound files are read as the page reads them, and what is wrong with one is told', async () => {
  const g = game(({ write, swap }) => { write('game/sounds.blood', EXPORTS); swap('game/web.blood', 'priv fn copy_out', 'fn copy_out'); });
  const put = (name, bytes) => { fs.mkdirSync(path.dirname(g.file(`assets/${name}`)), { recursive: true }); fs.writeFileSync(g.file(`assets/${name}`), bytes); }, ask = async (...a) => (await g.orc('sound', ...a, '--json')).json;
  try {
    put('Gate.wav', wav(tone(0.5)));
    let r = await ask();
    assert.ok(says(r, /assets\/gate\.wav/, /not there/)?.fix.includes('assets/Gate.wav'), JSON.stringify(r)); assert.ok(says(r, /rain/, /not there/));
    fs.rmSync(g.file('assets/Gate.wav')); put('gate.wav', wav(tone(0.5))); put('sky/rain.wav', wav(tone(1, 0.5, 0)));
    r = await ask();
    assert.equal(r.hints.filter((h) => h.where === 'CREDITS.md').length, 2, JSON.stringify(r.hints));
    assert.deepEqual([r.verdict, r.problems, r.sounds.map((s) => [s.name, s.seconds, s.peak, s.channels])], ['pass', [], [['gate', 0.5, 0.5, 1], ['rain', 1, 0.5, 1]]]);
    put('gate.wav', Buffer.from('no sound')); put('sky/rain.wav', wav(tone(1.0008, 0.5, 0)));
    r = await ask();
    assert.ok(says(r, /assets\/gate\.wav/, /can't be read/)); assert.ok(!r.hints.some((h) => /neither a \.wav/.test(h.what)), 'once is enough'); assert.ok(r.hints.some((h) => h.where === 'rain' && /doesn't fit/.test(h.what)), JSON.stringify(r.hints)); assert.equal(r.problems.length, 1, JSON.stringify(r.problems));
    r = (await g.orc('check', '--json')).json;
    assert.ok(says(r, /assets\/gate\.wav/, /can't be read/)); assert.equal(r.checks.find((c) => c.name === 'sounds').ok, false);
    // orc check says the hints themselves, with the sound they are about, and not only how many there are
    assert.ok(r.hints.some((h) => h.where === 'the sound rain' && /doesn't fit/.test(h.what) && h.fix), JSON.stringify(r.hints));
    assert.match((await g.orc('check')).text, /LOOK {3}the sound rain: .*doesn't fit.*\n +If it isn't meant so: /);
    // cut off in the middle of a wave, it comes softly; and what nobody names goes online, too
    put('gate.wav', wav(tone(0.5, 0.5, 0).map((v) => v + 0.004))); put('sky/rain.wav', wav(tone(1, 0.5, 0))); put('left/OVER.WAV', wav(tone(0.1)));
    r = (await g.orc('check', '--json')).json;
    assert.deepEqual([r.verdict, r.problems], ['pass', []]); assert.equal(r.unchecked.filter((u) => /whose a file is/.test(u)).length, 3);
    r = (await g.orc('publish', '--json')).json;
    assert.equal(r.verdict, 'fail'); assert.equal(r.problems.length, 3); assert.ok(r.problems.every((p) => p.where === 'CREDITS.md' && /don't guess/.test(p.fix))); assert.ok(!fs.existsSync(g.file('publish')));
    fs.writeFileSync(g.file('CREDITS.md'), '# Credits\n- `assets/gate.wav`: by numbers\n- assets/sky/: Jo Doe, CC0\n- assets/left/OVER.WAV: Jo Doe, CC0\n');
    r = (await g.orc('publish', '--json')).json;
    assert.equal(r.verdict, 'pass', JSON.stringify(r.problems)); assert.ok(['assets/gate.wav', 'assets/sky/rain.wav'].every((f) => r.firstVisit.files.includes(f)), JSON.stringify(r.firstVisit)); assert.ok(r.unchecked.some((u) => /licences/.test(u)));
  } finally { g.end(); }
});
test('only files that every browser reads, and only from assets/', () => {
  const of = (file) => readSounds({ has: () => true, text: () => JSON.stringify([{ name: 'a', loops: false, file }]) });
  for (const file of ['a.wav', 'b/c.MP3']) assert.equal(of(file)[0].file, file);
  for (const file of ['a.ogg', '../a.wav', '/a.wav', 'b\\a.wav', 'a', '', 7]) assert.throws(() => of(file), /comes from the file/, String(file));
});
test('a whole buffer is played as it is', async () => {
  const buffer = { length: 9 }, s = new Sounds(SOUNDS, async () => ({ buffer }), { store: null, page: null });
  s.begins(new Set()); await new Promise((d) => setTimeout(d));
  assert.equal(s.buffer('gate'), buffer); assert.equal(s.buffer('gate'), buffer); assert.equal(s.ready.size, 1);
});
test('what is wrong in one channel only is found', () => {
  const good = tone(0.5), cut = tone(0.5, 0.6), late = tone(0.5, 0.5, 0), knock = tone(0.5).map((v) => v + 0.05);
  cut.fill(1, 9000, 9010); late[0] = 0.4;
  assert.ok(measureAll([good, cut]).m.clipped >= 10); assert.ok(measureAll([good, late]).m.begins > 0.3); assert.ok(measureAll([good, knock]).m.offset > 0.04);
  const flip = measureAll([good, good.map((v) => -v)]).m; assert.ok(flip.loud > -12 && flip.peak === 0.5); assert.equal(flip.channels, 2);
  const seam = tone(1, 0.5, 0), torn = tone(1.0008, 0.5, 0); assert.ok(measureAll([seam, torn], true).m.seam > 0.3); assert.ok(measureAll([seam, seam], true).m.seam < 0.03);
});
test('a name and a file that changed places are told so', () => {
  assert.throws(() => readSounds({ has: () => true, text: () => JSON.stringify([{ name: 'gate.wav', loops: false, file: 'gate' }]) }), (e) => /name comes first/.test(e.fix));
});
test('assets/ before a name that is below assets/ already is told', () => {
  const g = game(({ write }) => write('assets/gate.wav', 'x')), r = reader(g.at);
  try { r.read('assets/gate.wav'); assert.match(r.problems()[0].fix, /write "gate\.wav"/); assert.ok(r.read('gate.wav')); } finally { g.end(); }
});
test('a file comes and goes softly where it was cut, and nothing else of it changes', () => {
  const x = Float32Array.from({ length: 1000 }, () => 0.5), y = Float32Array.from({ length: 1000 }, (_, i) => (i === 0 || i === 999 ? 0 : 0.5));
  softened(x); softened(y);
  assert.deepEqual([x[0], x[72], x[500], x[999]], [0, 0.25, 0.5, 0]); assert.deepEqual([y[1], y[998]], [0.5, 0.5]); softened(new Float32Array(0)); softened(new Float32Array(1));
});
test('what a new game writes into CREDITS.md credits nothing', () => {
  const text = fs.readFileSync(path.join(import.meta.dirname, '../lib/new.mjs'), 'utf8').split('What is by others')[1].split('What it began from')[0].replaceAll('\\`', '`');
  assert.deepEqual(nameless(text, ['NAME.glb', 'rain.wav', 'a/b.png']), ['NAME.glb', 'rain.wav', 'a/b.png']); assert.ok(text.includes('assets/NAME.glb'));
});
test('the advice for a file is something one can do with a file', () => {
  const told = [tone(0.5), new Float32Array(4800), Float32Array.from({ length: 24000 }, (_, i) => Math.sin(2 * Math.PI * 60 * i / RATE) * 0.5), Float32Array.from({ length: 24000 }, (_, i) => Math.sin(2 * Math.PI * 9000 * i / RATE) * 0.5)]
    .flatMap((x) => { const { problems, hints } = judged('a', measure(x), false, 'a.wav'); return [...problems, ...hints]; });
  assert.ok(told.length >= 4); for (const { what, fix } of told) assert.doesNotMatch(fix, /like|body|rough|bright/, what);
});
test('a buffer with nothing in it is no sound', async () => {
  const s = new Sounds(SOUNDS, async () => ({ buffer: { length: 0 } }), { store: null, page: null });
  s.begins(new Set()); await new Promise((d) => setTimeout(d)); assert.equal(s.ready.size, 0);
});
test('what is inside a file is told by its first bytes', () => {
  assert.ok(isWavOrMp3(wav(tone(0.01)))); for (const b of ['ID3\x04', '\xff\xfb\x90', '\xff\xf3\x40']) assert.ok(isWavOrMp3(Buffer.from(b, 'latin1')));
  for (const b of ['\xff\xf1\x50', '\xff\xf9\x50', 'OggS\0', 'fLaC', '\0\0\0\x20ftypM4A', 'RIFF1234AVI ', '']) assert.ok(!isWavOrMp3(Buffer.from(b, 'latin1')), b);
});
test('a part of a file goes round, and its two numbers have to be some', () => {
  const of = (more) => readSounds({ has: () => true, text: () => JSON.stringify([{ name: 'music', loops: true, file: 'music.mp3', ...more }]) });
  assert.deepEqual([of({ from: 0.12, long: 2 })[0].from, of({ from: 0, long: 2 })[0].long, of({})[0].long], [0.12, 2, undefined]);
  for (const more of [{ from: 0.12 }, { long: 2 }, { from: -1, long: 2 }, { from: 0, long: 0 }, { from: 0.02, long: 0.08 }, { from: 0.12, long: 0.19 }, { from: null, long: 2 }, { from: 0, long: 2, loops: false }, { from: 0, long: 2, file: undefined }]) assert.throws(() => of(more), /goes round/, JSON.stringify(more));
});
test('the page lets exactly that part go round, and other loops whole', async () => {
  for (const [duration, want] of [[2.24, [true, 0.12, 2.12, [0, 0.12]]], [2.1, [true, undefined, undefined, [0, 0]]]]) {
  const made = [], node = () => new Proxy({}, { get: (t, k) => t[k] ??= ['gain', 'frequency', 'pan', 'playbackRate', 'threshold', 'knee', 'ratio', 'attack', 'release'].includes(k) ? { setTargetAtTime() {} } : () => {} });
  class Context { state = 'running'; currentTime = 1; createGain = node; createDynamicsCompressor = node; createBiquadFilter = node; createStereoPanner = node; createBufferSource() { const n = { playbackRate: { setTargetAtTime() {} }, connect: (x) => x, start(...a) { this.began = a; } }; made.push(n); return n; } }
  const s = new Sounds([{ name: 'music', loops: true, file: 'm.mp3', from: 0.12, long: 2 }, { name: 'rain', loops: true, file: 'r.wav' }], async () => ({ buffer: { length: 9, duration } }), { Context, store: null, page: null, user: null });
  s.begins(new Set()); await new Promise((d) => setTimeout(d)); s.wake();
  s.hear('hold music 0.2 1\nhold rain 1 1\n', 1, () => null);
  assert.deepEqual(made.map((n) => [n.loop, n.loopStart, n.loopEnd, n.began]), [want, [true, undefined, undefined, [0, 0]]]);
  }
});
test('only the part is measured; a file that ends too soon and one that goes on otherwise are told', () => {
  // 300 Hz, two seconds round, with a tenth more on both sides and a silence before it, as an .mp3 gets one
  const whole = (late) => Float32Array.from({ length: Math.round(RATE * 2.24) }, (_, i) => (i < late ? 0 : Math.sin(2 * Math.PI * 300 * (i - late) / RATE) * 0.5));
  for (const late of [0, 1105, 2257]) { const p = partOf([whole(late), whole(late)], { from: 0.12, long: 2 }); assert.deepEqual(p.hints, []); assert.equal(p.channels[1].length, RATE * 2); const { m } = measureAll(p.channels, true); assert.ok(m.seam <= m.step * 1.5 + 0.002, `${late}: ${m.seam}`); }
  assert.match(partOf([whole(0)], { from: 0.12, long: 2.2 }).wrong.what, /begins at 0\.12 s and is 2\.2 s long, and the file ends at 2\.24 s/);
  assert.match(partOf([whole(0)], { from: 0.02, long: 2 }).hints[0].what, /more before the part/); assert.match(partOf([whole(0)], { from: 0.22, long: 2 }).hints[0].what, /more behind the part/);
  assert.match(partOf([whole(0)], { from: 0.12, long: 2.0016 }).hints[0].what, /before it isn't what it ends with, and what lies behind it isn't/);
  const { m } = measureAll([whole(0)], true); assert.ok(judged('a', m, true, 'a.mp3').hints.some((h) => /gap/.test(h.what))); assert.ok(!judged('a', m, true, 'a.mp3', true).hints.some((h) => /gap/.test(h.what)));
  // a bass whose part is 1 ms too short: the pieces around it still look alike, and the jump leads to the numbers and not to a .wav
  const bass = Float32Array.from({ length: Math.round(RATE * 2.24) }, (_, i) => Math.sin(2 * Math.PI * 60 * (i / RATE - 0.12)) * 0.5), p = partOf([bass], { from: 0.12, long: 1.999 });
  assert.deepEqual(p.hints, []); const told = judged('a', measureAll(p.channels, true).m, true, 'a.mp3', true).hints.find((h) => /doesn't fit/.test(h.what)); assert.match(told.fix, /two numbers in \.loop_part/); assert.doesNotMatch(told.fix, /\.wav/);
  assert.match(partOf([whole(0)], { from: 0.02, long: 2 }).hints[0].fix, /-ss 1\.88 -t 2\.24 /);
  // for the shortest part there may be, the line for ffmpeg begins inside the loop's three rounds and ends there
  const [, ss, t] = /-ss (\S+) -t (\S+) /.exec(partOf([whole(0)], { from: 0.02, long: 0.2 }).hints[0].fix).map(Number); assert.ok(ss >= 0 && ss + t <= 0.6, `${ss} ${t}`);
});
test('a preloaded sound file is read once before begins, and unknown preload names stay in odd', async () => {
  const list = readSounds({ has: () => true, text: () => JSON.stringify([{ name: 'radio', loops: false, file: 'radio.wav', preload: true }, { name: 'rain', loops: true, file: 'rain.wav' }, { name: 'missing', wrong: 'preload' }]) });
  assert.deepEqual(list.map((s) => [s.name, s.preload]), [['radio', true], ['rain', undefined]]);
  assert.deepEqual(list.odd, [{ name: 'missing', wrong: 'preload' }]);
  const seen = [], buffer = { length: 9, duration: 1 };
  const s = new Sounds(list, async (i) => { seen.push(list[i].name); return { buffer }; }, { store: null, page: null });
  await Promise.all(s.preload());
  assert.deepEqual([seen, s.used, s.buffer('radio') === buffer], [['radio'], false, true]);
  s.begins(new Set(['radio']));
  await new Promise((d) => setTimeout(d));
  assert.deepEqual(seen, ['radio', 'rain'], 'preloaded file is not fetched or decoded a second time');
});
test('preloadHints warns only above 8 cues or 10 MB of unique preloaded files', () => {
  const cue = (i, preload = true, file) => ({ name: `s${i}`, loops: false, preload, ...(file && { file }) });
  assert.deepEqual(preloadHints(Array.from({ length: PRELOAD_CUES }, (_, i) => cue(i)), new Map()), []);
  assert.deepEqual(preloadHints([...Array.from({ length: PRELOAD_CUES }, (_, i) => cue(i)), cue(99, false)], new Map()), []);
  // 9 preloaded cues -> LOOK hint
  const many = preloadHints(Array.from({ length: PRELOAD_CUES + 1 }, (_, i) => cue(i)), new Map());
  assert.equal(many.length, 1);
  assert.equal(many[0].where, 'the sounds');
  assert.match(many[0].what, /9 cues/);
  assert.match(many[0].fix, /\.preload/);
  // Exact 10 MB is fine; shared file counted once; > 10 MB warns
  const shared = [cue(0, true, 'a.wav'), cue(1, true, 'a.wav')];
  assert.deepEqual(preloadHints(shared, new Map([['a.wav', PRELOAD_BYTES]])), []);
  const big = preloadHints([cue(0, true, 'a.wav'), cue(1, true, 'b.wav'), cue(2, false, 'c.wav')], new Map([['a.wav', 6e6], ['b.wav', 4_500_000], ['c.wav', 20e6]]));
  assert.equal(big.length, 1);
  assert.match(big[0].what, /10\.5 MB of sound files/);
  // Both limits exceeded together
  const both = preloadHints(Array.from({ length: PRELOAD_CUES + 1 }, (_, i) => cue(i, true, `f${i}.wav`)), new Map(Array.from({ length: PRELOAD_CUES + 1 }, (_, i) => [`f${i}.wav`, 1_500_000])));
  assert.equal(both.length, 1);
  assert.match(both[0].what, /9 cues and 13\.5 MB of sound files/);
});
test('orc sound and orc check emit a LOOK hint when more than 8 cues are preloaded', async () => {
  const nine = Array.from({ length: 9 }, (_, i) => ({ name: `cue_${i}`, loops: false, vary: 0, file: 'ping.wav', preload: true }));
  const exportsNine = `namespace game\n@export("orc_sounds")\npub fn c_sounds(mut out: [u8]) -> u32 { copy_out(mut out, std.bytes.of_str("${JSON.stringify(nine).replaceAll('"', '\\"')}")) }\n@export("orc_sound")\npub fn c_sound(_i: u32, mut _out: [f32]) -> u32 { 0 }\n@export("orc_heard")\npub fn c_heard(_h: u64, mut _out: [u8]) -> u32 { 0 }\n`;
  const g = game(({ write, swap }) => {
    write('game/sounds.blood', exportsNine);
    swap('game/web.blood', 'priv fn copy_out', 'fn copy_out');
    write('assets/ping.wav', wav(tone(0.1)));
    write('CREDITS.md', '# Credits\n- assets/ping.wav: by numbers, CC0\n');
  });
  try {
    const s = await g.orc('sound', '--json');
    assert.deepEqual([s.code, s.json.verdict], [0, 'pass'], JSON.stringify(s.json));
    assert.ok(s.json.hints?.some((h) => h.where === 'the sounds' && /9 cues/.test(h.what)), JSON.stringify(s.json.hints));
    const txt = await g.orc('sound');
    assert.equal(txt.code, 0, txt.text);
    assert.match(txt.text, /LOOK {3}the sounds: .*9 cues/);
    const one = await g.orc('sound', 'cue_0', '--json');
    assert.equal(one.code, 0, JSON.stringify(one.json));
    assert.ok(!(one.json.hints ?? []).some((h) => /9 cues/.test(h.what)), 'single-sound query omits whole-game preload hint');
    const c = await g.orc('check', '--json');
    assert.deepEqual([c.code, c.json.verdict], [0, 'pass'], JSON.stringify(c.json));
    assert.ok(c.json.hints?.some((h) => h.where === 'the sounds' && /9 cues/.test(h.what)), JSON.stringify(c.json.hints));
  } finally { g.end(); }
});

test('orc sound names non-sfx channels in text and JSON, and reports unknown channel targets', async () => {
  const list = [
    { name: 'theme', loops: true, vary: 0, file: 'theme.wav', channel: 'music' },
    { name: 'radio', loops: false, vary: 0, file: 'radio.wav', channel: 'dialogue' },
    { name: 'ping', loops: false, vary: 0, file: 'radio.wav', priority: 2 },
    { name: 'theme', wrong: 'priority' },
    { name: 'missing', wrong: 'channel' },
  ];
  const src = `namespace game\n@export("orc_sounds")\npub fn c_sounds(mut out: [u8]) -> u32 { copy_out(mut out, std.bytes.of_str("${JSON.stringify(list).replaceAll('"', '\\"')}")) }\n@export("orc_sound")\npub fn c_sound(_i: u32, mut _out: [f32]) -> u32 { 0 }\n@export("orc_heard")\npub fn c_heard(_h: u64, mut _out: [u8]) -> u32 { 0 }\n`;
  const g = game(({ write, swap }) => {
    write('game/sounds.blood', src);
    swap('game/web.blood', 'priv fn copy_out', 'fn copy_out');
    write('assets/theme.wav', wav(tone(1, 0.5, 0)));
    write('assets/radio.wav', wav(tone(0.3)));
    write('CREDITS.md', '# Credits\n- assets/theme.wav: by numbers, CC0\n- assets/radio.wav: by numbers, CC0\n');
  });
  try {
    const j = await g.orc('sound', '--json');
    assert.equal(j.json.verdict, 'fail', JSON.stringify(j.json));
    assert.ok(says(j.json, /missing/, /sets a channel/), JSON.stringify(j.json.problems));
    assert.ok(says(j.json, /theme/, /asks for priority/));
    assert.equal(j.json.sounds.find((s) => s.name === 'ping').priority, 2);
    assert.deepEqual(j.json.sounds.map((s) => [s.name, s.channel]), [['theme', 'music'], ['radio', 'dialogue'], ['ping', undefined]]);
    const t = await g.orc('sound');
    assert.match(t.text, /theme\s+.*\(loop\)\s+\(music\)/);
    assert.match(t.text, /radio\s+.*\(dialogue\)/);
    assert.match(t.text, /ping\s+.*\(priority 2\)/);
    assert.doesNotMatch(t.text, /ping\s+.*\(sfx\)/);
  } finally { g.end(); }
});
