// The next smaller size of the patterns of old surfaces: four become one. After a change: node kit/plain/make-shader.mjs

@group(0) @binding(0) var picture: texture_2d<f32>;
@group(0) @binding(1) var smooth_: sampler;

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  // right between four pixels, so that the sampler takes their mean
  return textureSampleLevel(picture, smooth_, at.xy * 2.0 / vec2f(textureDimensions(picture)), 0.0);
}
