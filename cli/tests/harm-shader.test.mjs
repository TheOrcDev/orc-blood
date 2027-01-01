// Sums of kit/plain/harm.wgsl, done with its own text and without a card: the statements are taken out of the file and run as JavaScript.
// So a number that is packed wrongly in there shows, which no test of the game's side can see.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const WGSL = fs.readFileSync(path.join(import.meta.dirname, '../../kit/plain/harm.wgsl'), 'utf8').replace(/\/\/.*$/gm, '');
const clamp01 = (x) => Math.min(Math.max(x, 0), 1), names = ['x', 'y', 'z', 'w'];
const vector = (...v) => Object.fromEntries(v.map((one, i) => [names[i], one]));
const pack = (many, most) => (v) => names.slice(0, many).map((n) => Math.round(clamp01(v[n]) * most));
const unpack = (most) => (v) => vector(...v.map((one) => one / most));
// what the shader language brings along, as far as these statements use it
const KNOWN = {
  abs: Math.abs, min: Math.min, max: Math.max, floor: Math.floor, fract: (x) => x - Math.floor(x), saturate: clamp01,
  select: (no, yes, when) => (when ? yes : no), step: (edge, x) => (x >= edge ? 1 : 0), mix: (a, b, k) => a + (b - a) * k,
  smoothstep: (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); },
  vec2f: vector, vec3f: vector, vec4f: vector,
  pack4x8unorm: pack(4, 255), unpack4x8unorm: unpack(255), pack2x16unorm: pack(2, 65535), unpack2x16unorm: unpack(65535),
};
const run = (body, given) => new Function(...Object.keys(KNOWN), ...Object.keys(given), body)(...Object.values(KNOWN), ...Object.values(given));
// From `from` to the bracket that closes the one it opens.
function block(from) {
  const start = WGSL.indexOf(from);
  assert.ok(start >= 0 && WGSL.indexOf(from, start + 1) < 0, `harm.wgsl has this once: ${from}`);
  let open = 0;
  for (let i = WGSL.indexOf('{', start); ; i++) { if (WGSL[i] === '{') open++; if (WGSL[i] === '}' && --open === 0) return WGSL.slice(WGSL.indexOf('{', start) + 1, i); }
}

// The frost is worked out before the fire, kept in few numbers, and laid on behind it. What is kept: from the spark on.
const before = block('if (cold > 0.0) {\n    \n    \n    let own_side'), after = block('if (cold > 0.0) {\n    let ice =');
const kept = before.slice(before.indexOf('let spark ='));
// of what is laid on, the spark, what covers, and the height; the colours are sums with vectors, which JavaScript hasn't
const laid = after.split('\n').filter((l) => /^\s*(let |o\.high )/.test(l)).join('\n');
function frost(given) {
  const o = { high: 0 };
  const spark = run(`let ice_a, ice_b, grown = 0.0; let inside; {${kept}; inside = spark; } {${laid}\n return [inside, spark]; }`,
    { o, near: 1, sharp: 1, glint: 0, begun: 1, white: 0.5, film: 0.5, hem: 0, patch_: 1, afar: 0.5, grain: 0.5, is_hide: false, is_metal: false, ...given });
  return { high: o.high, inside: spark[0], spark: spark[1] };
}

test('a spark of half grown frost leaves nothing behind in the height', () => {
  let half = 0;
  for (let rime = 0; rime <= 1.0001; rime += 0.05) for (const sharp of [0, 0.3, 0.7, 1]) for (const dust of [0.2, 0.5, 0.8]) for (const covers of [0, 0.4, 1]) for (const is_metal of [false, true]) {
    const given = { rime, sharp, dust, covers, crystals: 0.5 * rime, is_metal };
    const dull = frost({ ...given, glint: 0 }), bright = frost({ ...given, glint: 1 }), said = `rime ${rime.toFixed(2)}, sharp ${sharp}, dust ${dust}, covers ${covers}`;
    assert.ok(Math.abs(bright.high - dull.high) < 1e-7, `${said}: the spark moves the surface by ${bright.high - dull.high} m`);
    // ice is at most a grain and a crystal high
    assert.ok(Math.abs(bright.high) < 0.0013, `${said}: ${bright.high} m high`);
    assert.ok(Math.abs(bright.spark - bright.inside) <= 0.5 / 255 + 1e-9 && dull.spark === 0, `${said}: a spark of ${bright.inside} comes out as ${bright.spark}`);
    if (bright.inside > 0.1 && bright.inside < 0.9) half++;
  }
  assert.ok(half > 50, 'and there were half sparks among them');
});

test('a cell between two uneven lines has one chance, on both sides of the whole number', () => {
  const body = block('fn rows(y: f32, seed: f32) -> vec3f {');
  // a table of chances as the card reads it: four at once in the order of textureGather, or one
  const at = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
  const four = (c, z) => vector(at(c.x, c.y + 1, z), at(c.x + 1, c.y + 1, z), at(c.x + 1, c.y, z), at(c.x, c.y, z)), luck = (c) => at(c.x, c.y, c.z);
  const chance = new Map();
  let above = 0, below = 0;
  for (let i = 0; i < 20000; i++) {
    const y = i / 500, got = run(body, { y, seed: 3, four, luck });
    if (got.y > Math.floor(y)) above++;
    if (got.y < Math.floor(y)) below++;
    if (!chance.has(got.y)) chance.set(got.y, got.z);
    assert.equal(got.z, chance.get(got.y), `cell ${got.y} has another chance at ${y}`);
  }
  assert.ok(above > 500 && below > 500, 'and there were places beyond both lines');
});
