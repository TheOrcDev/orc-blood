// Leaves that live through the year, for a cutout whose material is called season_leaves. Behind frame.wgsl and wind.wgsl, where the pictures are bound.
// The same in the picture, in the depth before it and in the shadow. After a change: node kit/plain/make-shader.mjs
//
// Its pictures have the twig in summer in their upper half and the same twig in spring in the lower one. In the second picture blue says when the
// turn of each leaf comes, 0 for wood and buds, and alpha how far along the leaf a point is. Both are smooth, so that small sizes stay right.

// The year of a thing: 0 and 1 midwinter, 0.5 summer. It stands above the thing's kind and seed, and nothing there is summer (thing_bytes in plain.blood).
fn year_of(kind: f32) -> f32 { return fract(f32(u32(kind) >> 12u) / 4096.0 + 0.5); }

// A number from 0 to 1 for each point of the picture's size that is shown, another one on each twig.
fn chance(uv: vec2f, size: f32, wide: f32, card: f32) -> f32 {
  let point = floor(uv * wide / exp2(floor(max(size, 0.0) + 0.5))) + floor(vec2f(card * 977.0, card * 431.0));
  return fract(sin(dot(point, vec2f(12.9898, 78.233))) * 43758.547);
}

// 0xRRGGBB as light.
fn unpacked(c: f32) -> vec3f { let n = u32(max(c, 0.0)); return pow(vec3f(f32((n >> 16u) & 255u), f32((n >> 8u) & 255u), f32(n & 255u)) / 255.0, vec3f(2.2)); }

// How light a point of a leaf is beside the rest of it: what is left of the green when its colour goes.
fn drawn_on(green: vec3f) -> f32 { return clamp(dot(green, vec3f(0.3, 0.6, 0.1)) / 0.115, 0.45, 1.9); }
// To yellow (0) or to red (1): each twig its own way, and its leaves a little apart.
fn hue_of(own: f32, card: f32) -> f32 { return 0.5 + 0.5 * sin(own * 5.0 + card * 61.0); }
const WITHERED = vec3f(0.42, 0.33, 0.36);
// A brown leaf of last year, as it is at the end of autumn.
fn withered(summer: vec3f, own: f32, leaf: vec3f, full: f32) -> vec4f {
  let any = hue_of(own, leaf.x);
  let base = unpacked(leaf.z) * drawn_on(summer);
  return vec4f(mix(base * mix(vec3f(1.10, 1.48, 0.85), vec3f(0.88, 0.52, 0.50), any), base * WITHERED, 0.85), full);
}

// What one sees of a twig at a place in its pictures. `leaf`: the card's own turn 0 to 1, the year, the colour of autumn. In w how much covers: below a half it is a hole.
fn leaf_look(uv: vec2f, leaf: vec3f) -> vec4f {
  let across = dpdx(uv); let down = dpdy(uv);
  let wide = f32(textureDimensions(color_picture).x);
  let size = 0.5 * log2(max(max(dot(across, across), dot(down, down)) * wide * wide, 1.0));
  // In a smaller size of the picture a point covers only a part. One edge for all would fill a spray or lose it, and a crown would be blocks: so far away
  // each point has an edge of its own, by chance but always the same, and as many are left as are covered. It is tied to the leaf, not to the screen.
  let edge_at = mix(0.5, 0.06 + 0.88 * chance(uv, size, wide, leaf.x), smoothstep(0.7, 2.2, size));
  let shift = 0.5 - edge_at;
  let summer = textureSampleGrad(color_picture, pictures, uv, across, down);
  let full = summer.a + shift;
  let year = leaf.y;
  // most games stay here
  if (year >= 0.46 && year < 0.62) { return vec4f(summer.rgb, full); }

  let says = textureSampleGrad(surface_picture, pictures, uv, across, down);
  let below = uv + vec2f(0.0, 0.5);
  let spring = textureSampleGrad(color_picture, pictures, below, across, down);
  let spring_says = textureSampleGrad(surface_picture, pictures, below, across, down);
  let is_leaf = says.b > 0.04;
  // when its turn comes: first by the card, then by the leaf on it, on every other card the other way round
  var own = saturate(says.b * 1.0625);
  if (fract(leaf.x * 97.0) > 0.5) { own = 1.0 - own; }
  let turn = 0.62 * leaf.x + 0.38 * own;
  let any = hue_of(own, leaf.x);
  // the twig without leaves is the one of spring, and a leaf that is gone shows what was behind it
  var bare = vec4f(spring.rgb, select(spring.a * (1.0 + 0.22 * clamp(size, 0.0, 4.0)), 0.0, spring_says.b > 0.04) + shift);

  if (year >= 0.20 && year < 0.46) {
    let opens = 0.25 + 0.11 * turn;
    let grown = smoothstep(opens, opens + 0.055, year);
    // the last brown ones hang on until the buds push them off
    if (is_leaf && turn > 0.93 && year < opens - 0.02) { return select(bare, withered(summer.rgb, own, leaf, full), full >= 0.5); }
    // on each twig by itself the wood of spring gives way to that of summer
    if (!is_leaf && year > 0.40 + 0.06 * leaf.x) { return vec4f(summer.rgb, full); }
    if (spring_says.b > 0.04 && year > opens - 0.04 && grown < 0.7) { bare = vec4f(spring.rgb, spring.a + shift); }
    if (!is_leaf || grown <= 0.0 || says.a > grown * 1.02) { return bare; }
    let fresh = 1.0 - smoothstep(opens + 0.05, 0.46, year);
    let c = vec4f(summer.rgb * mix(vec3f(1.0), vec3f(1.75, 1.50, 0.80), fresh), full);
    return select(bare, c, c.a >= 0.5);
  }

  // autumn and winter. A few brown ones hang on until the buds push them off, as on real oaks
  let turns = 0.64 + 0.19 * turn;
  let stays = turn > 0.93;
  let falls = turns + 0.07 + 0.07 * any;
  let winter = year < 0.20;
  if (!is_leaf) { return select(bare, vec4f(summer.rgb, full), !winter && year < 0.72 + 0.10 * leaf.x && full >= 0.5); }
  if ((winter || year > falls) && !stays) { return bare; }
  if (winter) { return select(bare, withered(summer.rgb, own, leaf, full), full >= 0.5); }
  let edge = 0.018 * (1.0 - says.a);
  let gold = smoothstep(turns, turns + 0.065, year + edge);
  let brown = smoothstep(turns + 0.05, turns + 0.17, year);
  // its veins and spots stay, and each leaf leans to yellow or to red
  let detail = drawn_on(summer.rgb);
  let base = unpacked(leaf.z);
  let bright = base * mix(vec3f(1.10, 1.48, 0.85), vec3f(0.88, 0.52, 0.50), any);
  var c = mix(summer.rgb, bright * detail, gold);
  c = mix(c, base * WITHERED * detail, brown * 0.85);
  let a = full;
  return select(bare, vec4f(c, a), a >= 0.5);
}
