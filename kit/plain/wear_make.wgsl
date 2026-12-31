// The patterns of old surfaces, drawn once into a texture of four layers when the first worn thing comes (wear.blood). Each goes on without a
// seam on every side, and wear.wgsl lays them over each other in sizes that never meet again. After a change: node kit/plain/make-shader.mjs
//
// 0 clouds: large, others as large, fine, single grains. 1 pieces: how far from the middle of a stone, how far from a crack, a chance for
// each piece, pits. 2 what runs lengthwise (upwards in the picture): streaks, fibres, splits, drops that ran. 3 what comes off: in which
// order, how far from a crack in the skin, a chance for each plate, round spots.
const LAYER = 0u;
// Pixels on a side.
const SIDE = 1024.0;

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}

fn round_(c: vec2i, many: vec2i) -> vec2i { return ((c % many) + many) % many; }
fn dice(c: vec2i, seed: u32) -> vec3f {
  var h = u32(c.x) * 0x8da6b343u + u32(c.y) * 0xd8163841u + seed * 0xcb1ab31fu;
  h = (h ^ (h >> 13u)) * 0x5bd1e995u;
  h = (h ^ (h >> 15u)) * 0x27d4eb2du;
  h ^= h >> 14u;
  return vec3f(f32(h & 1023u), f32((h >> 10u) & 1023u), f32((h >> 20u) & 1023u)) / 1023.0;
}
// Soft hills between whole numbers, about -1 to 1.
fn hills(p: vec2f, many: vec2i, seed: u32) -> f32 {
  let c = vec2i(floor(p));
  let f = p - floor(p);
  let k = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  var v: array<f32, 4>;
  for (var i = 0; i < 4; i++) {
    let o = vec2i(i & 1, i >> 1);
    let turn = dice(round_(c + o, many), seed).x * 6.2831853;
    v[i] = dot(vec2f(cos(turn), sin(turn)), f - vec2f(o));
  }
  return mix(mix(v[0], v[1], k.x), mix(v[2], v[3], k.x), k.y) * 1.5;
}
fn clouds(at: vec2f, many: vec2i, sizes: i32, keeps: f32, seed: u32) -> f32 {
  var sum = 0.0; var most = 0.0; var part = 1.0; var n = many;
  for (var i = 0; i < sizes; i++) {
    sum += part * hills(at * vec2f(n), n, seed + u32(i));
    most += part * part;
    part *= keeps; n *= 2;
  }
  // as wide for any number of sizes
  return clamp(0.5 + 0.42 * sum / sqrt(most), 0.0, 1.0);
}
// Middle of the nearest piece, of the second nearest, a chance for it, and another one.
fn pieces(at: vec2f, many: vec2i, seed: u32, loose: f32) -> vec4f {
  let p = at * vec2f(many);
  let c = vec2i(floor(p));
  var first = 9.0; var second = 9.0; var own = vec2f(0.0);
  for (var y = -1; y < 2; y++) { for (var x = -1; x < 2; x++) {
    let o = c + vec2i(x, y);
    let r = dice(round_(o, many), seed);
    let far = length(vec2f(o) + 0.5 + (r.xy - 0.5) * loose - p);
    if (far < first) { second = first; first = far; own = vec2f(r.z, fract(r.x * 7.0 + r.y * 13.0)); } else if (far < second) { second = far; }
  } }
  return vec4f(first, second, own);
}
fn bent(at: vec2f, many: i32, much: f32, seed: u32) -> vec2f {
  return at + much * vec2f(clouds(at, vec2i(many), 4, 0.55, seed) - 0.5, clouds(at, vec2i(many), 4, 0.55, seed + 40u) - 0.5);
}

@fragment fn fs(@builtin(position) pixel: vec4f) -> @location(0) vec4f {
  let at = pixel.xy / SIDE;
  if (LAYER == 0u) {
    return vec4f(clouds(at, vec2i(4), 8, 0.56, 1u), clouds(at, vec2i(6), 7, 0.60, 21u), clouds(at, vec2i(40), 4, 0.62, 41u), clouds(at, vec2i(170), 2, 0.8, 61u));
  }
  if (LAYER == 1u) {
    let round = pieces(bent(at, 9, 0.030, 3u), vec2i(11), 5u, 0.9);
    let broken = pieces(bent(at, 6, 0.075, 7u), vec2i(5), 9u, 0.95);
    let less = pieces(bent(at, 14, 0.040, 11u), vec2i(13), 13u, 0.95);
    // small cracks only in some of the large pieces
    let crack = min(broken.y - broken.x, (less.y - less.x) * 0.55 + 0.5 * step(broken.z, 0.55) + 0.03);
    let pit = pieces(at, vec2i(54), 15u, 0.8);
    let hole = (1.0 - smoothstep(0.10, 0.22 + 0.25 * pit.w, pit.x)) * step(0.62, pit.z);
    return vec4f(saturate(round.x), saturate(crack * 1.6), broken.z, hole);
  }
  if (LAYER == 2u) {
    let sway = (clouds(at, vec2i(5), 4, 0.5, 71u) - 0.5) * 0.030;
    let x = at + vec2f(sway, 0.0);
    let streak = clouds(x, vec2i(26, 1), 5, 0.72, 73u);
    let fibre = clouds(at + vec2f(sway * 0.35, 0.0), vec2i(110, 3), 3, 0.75, 77u);
    // a split opens and closes again on its way
    let ridge = abs(hills((at + vec2f(sway * 0.4, 0.0)) * vec2f(26.0, 2.0), vec2i(26, 2), 81u) + 0.35 * hills(at * vec2f(60.0, 6.0), vec2i(60, 6), 82u));
    let split = saturate(ridge * 2.2 + 0.9 * saturate(clouds(at, vec2i(9, 2), 3, 0.6, 85u) - 0.42) * 2.0);
    // drops that ran: each in its own lane, thin, thick at its end
    let lane = at.x * 34.0; let n = i32(floor(lane)); let d = dice(vec2i(n, 3), 87u);
    let far = fract(at.y - d.x);
    let long = 0.12 + 0.5 * d.y;
    let thin = abs(fract(lane) - 0.5 + (clouds(at, vec2i(8), 3, 0.5, 89u) - 0.5) * 0.35);
    let drop = step(0.35, d.z) * (1.0 - smoothstep(0.05, 0.16 + 0.10 * d.z, thin)) * smoothstep(0.0, 0.02, far) * (1.0 - smoothstep(long * 0.7, long, far));
    return vec4f(streak, fibre, split, drop);
  }
  let q = bent(at, 8, 0.045, 91u);
  let plate = pieces(q, vec2i(15), 93u, 0.95);
  let order = clouds(at, vec2i(4), 8, 0.60, 95u) * 0.80 + 0.20 * plate.z;
  let skin = pieces(bent(at, 20, 0.018, 97u), vec2i(26), 99u, 0.95);
  let spot = pieces(bent(at, 24, 0.014, 101u), vec2i(17), 103u, 0.7);
  let size = 0.16 + 0.30 * spot.w;
  return vec4f(order, saturate((skin.y - skin.x) * 1.6), skin.z, step(0.45, spot.z) * (1.0 - smoothstep(size * 0.75, size, spot.x)));
}
