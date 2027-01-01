// From where a tile was drawn into its place in the store, each of its three sizes as the mean of what it covers (store_fill.blood). After a change:
// node kit/plain/make-shader.mjs

@group(0) @binding(0) var fresh_a: texture_2d<f32>;
@group(0) @binding(1) var fresh_b: texture_2d<f32>;
@group(0) @binding(2) var smooth_: sampler;
// How many looks along each side, each at four points: 1, 2 or 4.
const LOOKS = 1;
// How many tiles the store has below each other.
const HIGH = 21.0;

struct Way { @builtin(position) at: vec4f, @location(0) from_: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32, @location(11) spot: vec4f) -> Way {
  let c = vec2f(f32((0x1Au >> i) & 1u), f32((0x34u >> i) & 1u));
  let to = (spot.zw + c) / vec2f(16.0, HIGH);
  return Way(vec4f(to.x * 2.0 - 1.0, 1.0 - to.y * 2.0, 0.0, 1.0), (spot.xy + c) * 0.25);
}
struct Kept { @location(0) a: vec4f, @location(1) b: vec4f }
@fragment fn fs(way: Way) -> Kept {
  var out = Kept(vec4f(0.0), vec4f(0.0));
  let step_ = 2.0 / vec2f(textureDimensions(fresh_a));
  for (var y = 0; y < LOOKS; y++) { for (var x = 0; x < LOOKS; x++) {
    let at = way.from_ + (vec2f(f32(x), f32(y)) - f32(LOOKS - 1) * 0.5) * step_;
    out.a += textureSampleLevel(fresh_a, smooth_, at, 0.0); out.b += textureSampleLevel(fresh_b, smooth_, at, 0.0);
  } }
  return Kept(out.a / f32(LOOKS * LOOKS), out.b / f32(LOOKS * LOOKS));
}
