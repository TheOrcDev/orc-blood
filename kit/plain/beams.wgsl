// Light in dusty air: how much sunlight on the way from the eye to what it sees is scattered towards it. Half the size of the light,
// one ray for each pixel, with looks into the sun's shadow maps along it. Behind frame.wgsl, the sun's functions and air.wgsl; beams.blood
// says what comes after it. After a change: node kit/plain/make-shader.mjs

@group(2) @binding(0) var depth_picture: texture_depth_2d;

struct Ray {
  @builtin(position) at: vec4f,
  // one metre ahead
  @location(0) way: vec3f,
}

@vertex fn vs(@builtin(vertex_index) i: u32) -> Ray {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0;
  return Ray(vec4f(p, 0.0, 1.0), frame.ahead.xyz + frame.right.xyz * p.x + frame.up.xyz * p.y);
}

// Dust is never spread evenly, and what it hides it hides all along the beam: so a beam has streaks. They hang on the place across
// it, in the world, and drift slowly.
fn grain(cell: vec2i) -> f32 {
  var h = u32(cell.x) * 0xc4d1e96bu + u32(cell.y) * 0x8f27b5d3u;
  h = (h ^ (h >> 15u)) * 0x9d3c6f2bu;
  return f32((h ^ (h >> 14u)) >> 8u) / 16777216.0;
}
fn even(q: vec2f) -> f32 {
  let c = vec2i(floor(q));
  let f = fract(q);
  let k = f * f * (3.0 - 2.0 * f);
  return mix(mix(grain(c), grain(c + vec2i(1, 0)), k.x), mix(grain(c + vec2i(0, 1)), grain(c + vec2i(1, 1)), k.x), k.y);
}
fn streaks(place: vec3f) -> f32 {
  let k = sun.cascades[0];
  let at = place + sun.eye.xyz;
  let q = vec2f(dot(at, normalize(k.right.xyz)), dot(at, normalize(k.up.xyz)));
  return 0.45 + 0.70 * even(q * 4.0 + frame.more.w * 0.05) + 0.40 * even(q * 11.0 - frame.more.w * 0.04);
}

// Whether the sun gets there. One look, and past the last map it does, as for surfaces.
fn sunny(place: vec3f) -> f32 {
  let count = u32(sun.maps.x);
  for (var c = 0u; c < count; c++) {
    let k = sun.cascades[c];
    let q = vec3f(dot(place, k.right.xyz) + k.right.w, dot(place, k.up.xyz) + k.up.w, dot(place, k.depth.xyz) + k.depth.w);
    if (q.z < 0.999 && max(abs(q.x), abs(q.y)) < 0.97) {
      return textureSampleCompareLevel(shadows, shadow_sampler, q.xy * vec2f(0.5, -0.5) + 0.5, u32(k.size.z), q.z);
    }
  }
  return 1.0;
}

@group(3) @binding(6) var lamp_maps: texture_depth_2d_array;
@group(3) @binding(7) var lamp_look: sampler_comparison;

// Intersect the eye ray with the lamp's reach, then the forward half of the cone.
// For a ray parallel to the rim the quadratic becomes a line.
fn shaft(i: u32, ray: vec3f, end: f32, first: f32) -> vec3f {
  let lamp = frame.lamps[2u * i];
  let cone = frame.lamp_cones[i];
  let o = -lamp.xyz;
  let along = dot(o, ray);
  let radius2 = lamp.w * lamp.w - dot(o, o) + along * along;
  if (radius2 <= 0.0) { return vec3f(0); }
  var lo = max(0.0, -along - sqrt(radius2));
  var hi = min(end, -along + sqrt(radius2));
  let z = dot(o, cone.xyz);
  let v = dot(ray, cone.xyz);
  if (v > 0.0) { lo = max(lo, -z / v); }
  else if (v < 0.0) { hi = min(hi, -z / v); }
  else if (z <= 0.0) { return vec3f(0); }
  if (hi <= lo) { return vec3f(0); }

  // Inside when a*t*t + 2*b*t + c >= 0. For a positive a only one root faces forward.
  let k = cone.w * cone.w;
  let a = v * v - k;
  let b = v * z - k * along;
  let c = z * z - k * dot(o, o);
  let d = b * b - a * c;
  if (abs(a) < 0.000001) {
    if (b > 0.0) { lo = max(lo, -0.5 * c / b); }
    else if (b < 0.0) { hi = min(hi, -0.5 * c / b); }
    else if (c <= 0.0) { return vec3f(0); }
  } else if (d > 0.0) {
    if (a < 0.0 || v > 0.0) { lo = max(lo, (-b + sqrt(d)) / a); }
    if (a < 0.0 || v < 0.0) { hi = min(hi, (-b - sqrt(d)) / a); }
  } else if (a < 0.0) { return vec3f(0); }
  if (hi <= lo) { return vec3f(0); }

  let shade = frame.lamp_shades[i];
  let looks = 6 + 3 * i32(frame.right.w);
  let step_size = (hi - lo) / f32(looks);
  var sum = 0.0;
  for (var j = 0; j < looks; j++) {
    let place = ray * (lo + (f32(j) + first) * step_size);
    let delta = o + place;
    let r2 = dot(delta, delta);
    let edge = saturate(1.0 - pow(r2 / (lamp.w * lamp.w), 2.0));
    var lit = spot_light(i, delta * inverseSqrt(max(r2, 0.000001)));
    if (shade.x >= 0.0) {
      let q = spot_place(i, delta);
      let uv = q.xy / (max(q.z, 0.0001) * frame.lamp_soft[i].z) * 0.97 * vec2f(0.5, -0.5) + 0.5;
      lit *= textureSampleCompareLevel(lamp_maps, lamp_look, uv, i32(shade.x), shade.y + shade.z / max(q.z, 0.0001));
    }
    sum += lit * edge * edge * (1.0 - haze_at(place)) / (r2 + 0.15);
  }
  // Dust sends little light back to the person holding the flashlight.
  let back = smoothstep(0.0, 0.95, dot(cone.xyz, ray));
  let scatter = mix(0.035, 0.0007, back);
  return frame.lamps[2u * i + 1u].rgb * (sum * step_size * frame.lamp_soft[i].y * scatter);
}

@fragment fn fs(p: Ray) -> @location(0) vec4f {
  // the one of the four pixels here that is farthest; the edges are put right when it is laid over the picture
  let at = vec2i(p.at.xy) * 2;
  let last = vec2i(textureDimensions(depth_picture)) - 1;
  let deep = min(min(textureLoad(depth_picture, min(at, last), 0), textureLoad(depth_picture, min(at + vec2i(1, 0), last), 0)),
                 min(textureLoad(depth_picture, min(at + vec2i(0, 1), last), 0), textureLoad(depth_picture, min(at + vec2i(1, 1), last), 0)));
  let ahead = min(frame.matrix[3].z / max(deep, 0.0000001), 60000.0);
  // part: light beams => return vec4f(0.0, 0.0, 0.0, ahead);
  let long = length(p.way);
  let far = min(ahead * long, frame.beams.y);
  let looks = i32(frame.beams.z);
  // sixteen places in a square of four by four begin differently, and the step after this one takes their mean
  let cell = vec2u(p.at.xy) & vec2u(3u);
  let mixed = cell.x ^ cell.y;
  let first = (f32(((mixed & 1u) << 3u) | ((cell.y & 1u) << 2u) | ((mixed & 2u)) | ((cell.y & 2u) >> 1u)) + 0.5) / 16.0;
  let way = p.way / long;
  var sum = 0.0;
  for (var i = 0; i < looks; i++) {
    // nearer looks stand closer together, for there a beam is wide in the picture
    let t = (f32(i) + first) / f32(looks);
    let d = far * t * (0.4 + 0.6 * t);
    let lit = sunny(way * d);
    if (lit > 0.0) { sum += lit * cloud_shade(way * d) * streaks(way * d) * (0.4 + 1.2 * t) * exp(-d * frame.beams.x * 0.15); }
  }
  // dust throws most of the light on, less to the side and back (Henyey and Greenstein, 0.45)
  let c = dot(way, sun.to_sun.xyz);
  let thrown = 0.0635 / pow(1.2025 - 0.9 * c, 1.5) + 0.02;
  var light = sun.sun_light.rgb * (sum / f32(max(looks, 1)) * far * frame.beams.x * thrown);
  if (frame.beams.w > 0.0) {
    for (var i = 0u; i < u32(frame.nebula.w); i++) {
      if (frame.lamp_soft[i].y > 0.0) { light += shaft(i, way, ahead * long, first); }
    }
  }
  return vec4f(light, ahead);
  // end: light beams
}
