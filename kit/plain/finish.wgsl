// Light becomes colours of the screen: glow, exposure, tone curve. How bright a pixel looks goes into alpha, for
// edges.wgsl. Behind frame.wgsl and tone.wgsl. After a change: node kit/plain/make-shader.mjs

@group(1) @binding(0) var light: texture_2d<f32>;
@group(1) @binding(1) var glow: texture_2d<f32>;
@group(1) @binding(2) var smooth_: sampler;

struct Spot {
  @builtin(position) at: vec4f,
  @location(0) uv: vec2f,
}

@vertex fn vs(@builtin(vertex_index) i: u32) -> Spot {
  // one triangle over the whole picture; uv from the top left
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return Spot(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y));
}

fn on_screen(c: vec3f) -> vec3f { return select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c < vec3f(0.0031308)); }

// The centre of each drop stays far enough from its cell edges that the bend fades out before the next cell.
fn lens_bend(uv: vec2f, rain: f32, calm: bool) -> vec2f {
  let shape = frame.size.xy / min(frame.size.x, frame.size.y);
  let grid = uv * shape * 12.0;
  let lane = fract(floor(grid.x) * 0.7548777);
  let fall = select(frame.more.w * (0.3 + lane * lane * 2.4), 0.0, calm);
  let place = grid + vec2f(0.0, 17.0 * lane - fall);
  let cell = floor(place);
  let seed = fract(dot(cell, vec2f(0.3183, 0.6735)));
  let pick = fract(seed * vec2f(31.7, 53.9));
  let centre = 0.5 + 0.4 * (pick - 0.5);
  let radius = 0.075 + 0.215 * fract(seed * 71.57);
  let d = (fract(place) - centre) / radius;
  let rim = 1.0 - smoothstep(0.5, 1.0, dot(d, d));
  let wet = smoothstep(0.0, 0.2, rain - fract(seed * 97.13));
  return d * (rim * wet * select(0.015, 0.006, calm)) / shape;
}

fn filtered(light_rgb: vec3f, off: vec2f, pixel: vec2f) -> vec3f {
  let strength = frame.filter_a;
  let luma = vec3f(0.2126, 0.7152, 0.0722);
  let tint = frame.filter_c.rgb;
  var c = light_rgb;
  if (strength.w > 0.0) {
    let phosphor = select(tint, vec3f(0.12, 1.0, 0.23), all(tint == vec3f(1.0)));
    var value = dot(c, luma);
    if (frame.filter_c.w < 0.5) {
      let noise = fract(52.9829189 * fract(dot(floor(pixel), vec2f(0.06711056, 0.00583715))));
      value += (noise - 0.5) * 0.024;
    }
    c = mix(c, phosphor * max(value, 0.0), strength.w);
  }
  c = mix(c, vec3f(dot(c, luma)), strength.y);
  c = mix(c, tint, strength.z);
  let edge = smoothstep(0.055, 0.38, dot(off, off));
  return mix(c, frame.filter_b.rgb, edge * strength.x);
}

@fragment fn fs(p: Spot) -> @location(0) vec4f {
  var uv = p.uv;
  if (frame.filter_b.w > 0.0) {
    uv = clamp(uv + lens_bend(uv, frame.filter_b.w, frame.filter_c.w > 0.5), vec2f(0.0), vec2f(1.0));
  }
  // part: glow composite => let around = vec3f(0.0);
  let around = textureSampleLevel(glow, smooth_, uv, 0.0).rgb * frame.tone.y;
  // end: glow composite
  // a little darker towards the corners, so that the eye stays in the middle
  let off = p.uv - 0.5;
  var gain = frame.tone.x * (1.0 - 0.45 * dot(off, off));
  if (frame.filter_a.w > 0.0) { gain *= 1.0 + 9.0 * frame.filter_a.w; }
  // the light may be worked out larger than the screen. Each look goes through the tone curve before they are averaged:
  // a lamp's edge would stay jagged otherwise, because it is so much brighter than what is beside it
  let pixel = fwidth(p.uv);
  let apart = pixel * select(0.0, 0.25, pixel.x * frame.size.x > 1.1);
  var c = vec3f(0.0);
  if (pixel.x * frame.size.x <= 1.1) {
    // All four samples coincide. Restore contrast later using the edge pass's neighbours.
    let light_here = textureSampleLevel(light, smooth_, uv, 0.0).rgb;
    c = 4.0 * toned(clamp((light_here + around) * gain, vec3f(0.0), vec3f(60000.0)), frame.up.w);
  } else {
    for (var y = -1.0; y < 2.0; y += 2.0) {
      for (var x = -1.0; x < 2.0; x += 2.0) {
        c += toned(clamp((textureSampleLevel(light, smooth_, uv + apart * vec2f(x, y), 0.0).rgb + around) * gain, vec3f(0.0), vec3f(60000.0)), frame.up.w);
      }
    }
  }
  var rgb = c * 0.25;
  if (any(frame.filter_a > vec4f(0.0))) { rgb = filtered(rgb, off, p.at.xy); }
  let s = on_screen(clamp(rgb, vec3f(0.0), vec3f(1.0)));
  // half a step of the screen's 256, in a fixed pattern, or wide skies show bands
  let at = vec2u(p.at.xy);
  let grain = f32(((at.x * 7u + at.y * 11u + (at.x ^ at.y) * 5u) & 15u)) / 16.0 - 0.47;
  // For enlarged pictures the grain comes after sharpening instead.
  let enlarged = frame.size.y < round(1.0 / pixel.y);
  return vec4f(s + select(grain / 255.0, 0.0, enlarged), dot(s, vec3f(0.299, 0.587, 0.114)));
}
