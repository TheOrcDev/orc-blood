// The page and the film play the same: the page's own `Sounds` runs inside an OfflineAudioContext that stops at every step, and what comes out is laid
// beside what `mixOffline` makes. 75 steps a second here, for then each falls on a whole block of 128 samples; the page's sound moves only in such blocks.
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { launch } from '../lib/browser.mjs';
import { soundSource } from './sound-source.mjs';

let browser, page;
before(async () => {
  browser = await launch();
  page = await browser.newPage();
  await page.addScriptTag({ type: 'module', content: `${soundSource()}
    const RATE_ = 48000, some = (seed) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 1073741824 - 1; };
    const noise = (sec, amp, rate = RATE_) => { const r = some(7); return Float32Array.from({ length: sec * rate }, () => r() * amp); };
    const sine = (hz, sec, amp, rate = RATE_) => Float32Array.from({ length: sec * rate }, (_, i) => Math.sin(2 * Math.PI * hz * i / rate) * amp);
    const cam = { eye: [0, 0, 0], ahead: [0, 0, -1], up: [0, 1, 0] };
    /** The page's sound over \`seconds\`; \`frames\` says at which second which steps are taken, or every step at its time. */
    window.live = async (list, raw, lines, seconds, stepRate, frames) => {
      const real = new OfflineAudioContext(2, seconds * RATE_, RATE_);
      const ctx = new Proxy(real, { get: (t, k) => k === 'state' ? 'running' : k === 'resume' ? () => Promise.resolve() : typeof t[k] === 'function' ? t[k].bind(t) : t[k] });
      const s = new Sounds(list, async (i) => ({ samples: raw[list[i].name] }), { Context: function () { return ctx; }, store: null, page: null, user: null, session: null, stepRate });
      s.begins(new Set()); await Promise.all(s.loading.values()); s.wake();
      frames ??= Array.from({ length: seconds * stepRate }, (_, k) => [k / stepRate, [k]]);
      const go = (steps) => { for (const k of steps) s.hear(lines[k] ?? '', k, () => cam); };
      for (const [at, steps] of frames) {
        if (at === 0) go(steps);
        // the browser tells of voices that ended between two blocks, as on a real page
        else real.suspend(at).then(async () => { await new Promise((d) => setTimeout(d)); go(steps); real.resume(); });
      }
      const out = await real.startRendering();
      return { left: out.getChannelData(0), right: out.getChannelData(1), stats: s.report() };
    };
    window.film = async (list, raw, lines, seconds, stepRate, begin = 0) => {
      const log = new SoundLog(list, stepRate);
      for (let k = 0; k < (begin + seconds) * stepRate; k++) log.record(lines[k] ?? '', k, () => cam);
      const out = await mixOffline(clipSoundEvents(log.events, { begin: begin * stepRate, duration: seconds, stepRate }), { list, buffers: new Map(Object.entries(raw)), duration: seconds, stepRate });
      return { left: out.getChannelData(0), right: out.getChannelData(1) };
    };
    /** How loud the difference is beside the sound itself, in dB, and the biggest one. */
    window.apart = (a, b) => { let off = 0, all = 0, most = 0; for (const c of ['left', 'right']) for (let i = 0; i < a[c].length; i++) { const d = a[c][i] - b[c][i]; off += d * d; all += a[c][i] ** 2; most = Math.max(most, Math.abs(d)); } return { db: 10 * Math.log10(off / all + 1e-20), most, loud: Math.sqrt(all / a.left.length / 2) }; };
    Object.assign(window, { noise, sine, ready: true });` });
  await page.waitForFunction(() => window.ready);
});
after(() => browser?.close());

const LIST = [{ name: 'hit', vary: 0.03 }, { name: 'bell' }, { name: 'engine', loops: true }, { name: 'air', loops: true }, { name: 'deep', loops: true, rate: 12000 }, { name: 'music', loops: true, channel: 'music' }, { name: 'voice', channel: 'dialogue' }];
/** Runs both over the lines, a list of texts, and says how far apart they are. */
const compare = (lines, seconds) => page.evaluate(async ([list, lines, seconds]) => {
  const raw = { hit: noise(0.2, 0.5).map((x, i, a) => x * (1 - i / a.length)), bell: sine(660, 1, 0.5).map((x, i, a) => x * (1 - i / a.length) ** 3), engine: sine(110, 1, 0.5).map((x, i) => x + Math.sin(2 * Math.PI * 550 * i / 48000) * 0.2), air: noise(2, 0.4), deep: sine(80, 1, 0.6, 12000), music: sine(330, 1, 0.4), voice: noise(0.5, 0.5) };
  const [a, b] = [await live(list, raw, lines, seconds, 75), await film(list, raw, lines, seconds, 75)];
  return { ...apart(a, b), stats: a.stats };
}, [LIST, lines, seconds]);
const rows = (steps, line) => Array.from({ length: steps }, (_, k) => [line(k)].flat().filter(Boolean).map((x) => `${x}\n`).join(''));

test('what games asked for until now is the same in the page and in a film', async () => {
  const r = await compare(rows(225, (k) => [k > 4 && k < 150 && `hold engine 0.5 ${0.7 + k / 200}`, k > 30 && `hold air ${0.2 + 0.2 * (k % 40 > 20)} 1 ${k / 20 - 5} 0 -4 20`, k % 25 === 3 && 'play hit 0.8 1', k % 60 === 9 && 'play bell 0.6 1.5 3 0 0 25']), 3);
  assert.ok(r.loud > 0.02 && r.db < -100, JSON.stringify(r));
});
test('filters, resonance, sides, fades and whose a loop is are the same in both', async () => {
  const r = await compare(rows(300, (k) => {
    const two = [`hold engine 0.4 ${1 + k / 300} below=${400 + 20 * k} side=-0.4 who=1 in=0.6`, `hold engine 0.3 ${1.6 - k / 400} above=300 who=2 out=0.5`];
    // the order changes in every step, and each stays whose it is
    return [...(k > 5 && k < 220 ? (k % 2 ? two : [...two].reverse()) : []), k > 40 && `hold air 0.2 1 ring=${300 + 4 * k} narrow=8`, k > 80 && 'hold deep 0.5 1.5', k % 50 === 20 && 'play hit 0.9 1 late=0.0062 in=0.05 long=0.12 out=0.03 side=0.7'];
  }), 4);
  assert.ok(r.loud > 0.02 && r.db < -90, JSON.stringify(r));
});
test('notes are each heard, at their time, the same in both', async () => {
  const r = await compare(rows(225, (k) => [k % 15 === 4 && ['note bell 0.3 1', 'note bell 0.3 1.2599', 'note bell 0.3 1.4983 late=0.004'], k % 3 === 0 && `note hit 0.1 ${1 + (k % 7) / 10} late=0.0101 side=${(k % 5) / 5}`].flat()), 3);
  assert.ok(r.loud > 0.02 && r.db < -100, JSON.stringify(r));
  assert.equal(r.stats.byName.bell.started, 45);
});
test('speech lets music step back in both, also a note of it', async () => {
  const r = await compare(rows(225, (k) => ['hold music 0.6 1', k === 40 && 'play voice 0.8 1', k === 120 && 'note voice 0.8 1']), 3);
  // the page hears of the end of a voice a moment later than it is
  assert.ok(r.db < -30, JSON.stringify(r));
});
test('a film that begins in the middle has its notes and filters', async () => {
  const r = await page.evaluate(async ([list, lines]) => {
    const raw = { bell: sine(660, 0.1, 0.5), engine: sine(110, 1, 0.5) }, few = list.filter((s) => raw[s.name]), whole = await film(few, raw, lines, 3, 75), part = await film(few, raw, lines, 1.6, 75, 1.4);
    const cut = (x) => ({ left: x.left.slice(24000), right: x.right.slice(24000) }), from = (x) => ({ left: x.left.slice(1.4 * 48000), right: x.right.slice(1.4 * 48000) });
    return apart(cut(from(whole)), cut(part));
  }, [LIST, rows(225, (k) => ['hold engine 0.4 1 below=600 ring=400 narrow=6', k % 30 === 0 && 'note bell 0.4 1'])]);
  assert.ok(r.loud > 0.02 && r.db < -80, JSON.stringify(r));
});

/** When the clicks in a page's sound begin, in seconds, for a run whose pictures come at `frames`. */
const onsets = (frames, lines, seconds) => page.evaluate(async ([frames, lines, seconds]) => {
  const click = new Float32Array(480).fill(0.8), out = (await live([{ name: 'click' }], { click }, lines, seconds, 60, frames)).left, at = [];
  for (let i = 1; i < out.length; i++) if (Math.abs(out[i]) > 0.01 && (!at.length || i / 48000 - at.at(-1) > 0.03)) at.push(i / 48000);
  return at;
}, [frames, lines, seconds]);
/** Pictures that come unevenly, and the steps each takes: `rate` a second, `shake` seconds to either side, and a break. */
function pictures(rate, shake, seconds, pause = [Infinity, 0]) {
  let owed = 0, last = 0, step = 0, seed = 5;
  const out = [];
  for (let n = 1; n / rate < seconds - 0.1; n++) {
    seed = (seed * 48271) % 2147483647;
    const at = n / rate + (seed / 2147483647 * 2 - 1) * shake;
    if (at > pause[0] && at < pause[0] + pause[1]) { last = at; continue; }      // hidden: the page takes no steps and runs after none
    owed = Math.min(owed + (at - last) * 60, 6);
    last = at;
    const steps = [];
    while (owed >= 1) { steps.push(step++); owed -= 1; }
    const block = Math.ceil(at * 375) / 375;
    if (steps.length && block > (out.at(-1)?.[0] ?? 0)) out.push([block, steps]); else out.at(-1)?.[1].push(...steps);
  }
  return out;
}
test('a beat stays even however unevenly pictures come', async () => {
  // a note every 9 steps and a half, so the half falls between two steps
  const lines = Array.from({ length: 480 }, () => '');
  for (let n = 1; n * 9.5 < 470; n++) lines[Math.floor(n * 9.5)] = `note click 0.8 1${n % 2 ? ' late=0.00833' : ''}\n`;
  for (const [rate, shake] of [[60, 0.002], [59.3, 0.006], [30, 0.004], [144, 0.003]]) {
    const at = await onsets(pictures(rate, shake, 6), lines, 6), gaps = at.slice(1).map((x, i) => x - at[i]), off = gaps.map((g) => Math.abs(g - 9.5 / 60));
    assert.ok(at.length > 30, `${at.length}`);
    // it may have to be set anew once or twice until it knows how late pictures can be
    assert.ok(off.filter((x) => x > 0.0005).length <= 2, `${rate} pictures a second: ${off.map((x) => (x * 1000).toFixed(1)).join(' ')}`);
  }
});
test('after a pause the beat goes on from there', async () => {
  const lines = Array.from({ length: 480 }, (_, k) => (k % 12 === 6 ? 'note click 0.8 1\n' : ''));
  const at = await onsets(pictures(60, 0.002, 6, [2.5, 1.3]), lines, 6), gaps = at.slice(1).map((x, i) => x - at[i]);
  assert.equal(gaps.filter((g) => Math.abs(g - 0.2) > 0.0005).length, 1, gaps.map((g) => g.toFixed(4)).join(' '));
  assert.ok(Math.max(...gaps) > 1.3 && Math.max(...gaps) < 1.7);
});
test('from idle to full load and back there is no jump, and a loop that changes its filters has none', async () => {
  const r = await page.evaluate(async () => {
    const steps = 240, lines = Array.from({ length: steps }, (_, k) => { const load = k > 60 && k < 150 ? 1 : 0; return `hold motor ${0.3 + 0.5 * load} ${load ? 2.6 : 0.7} below=${load ? 9000 : 500}${k > 100 ? ' ring=700 narrow=6' : ''}${k > 130 ? ' above=80' : ''}\n`; });
    const { left } = await live([{ name: 'motor', loops: true }], { motor: sine(100, 1, 0.5) }, lines, 4, 60);
    // the bend between neighbours: a jump is a spike in it, a tone however loud is not
    let most = 0; for (let i = 2; i < left.length; i++) most = Math.max(most, Math.abs(left[i] - 2 * left[i - 1] + left[i - 2]));
    return most;
  });
  assert.ok(r < 0.002, `${r}`);
});
test('a deep sound with a quarter of the numbers leaves no whistle above itself', async () => {
  const r = await page.evaluate(async () => {
    const { left } = await live([{ name: 'deep', loops: true, rate: 12000 }], { deep: sine(900, 1, 0.6, 12000) }, Array(60).fill('hold deep 1 1\n'), 1, 60);
    const at = (hz) => { let re = 0, im = 0; for (let i = 24000; i < 48000; i++) { re += left[i] * Math.cos(2 * Math.PI * hz * i / 48000); im += left[i] * Math.sin(2 * Math.PI * hz * i / 48000); } return 20 * Math.log10(Math.hypot(re, im) + 1e-9); };
    return Math.max(at(11100), at(12900)) - at(900);
  });
  assert.ok(r < -50, `${r} dB`);
});
