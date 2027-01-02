// The sprites of a flat game, all in one draw. Each point of a cell is read by hand from the sheet, four of them around where it
// falls, each weighed by how solid it is: so a clear edge gets no rim of the colour behind it, and at its own size a cell comes out
// with the numbers of the file. Only points of its own cell are read, not those of its neighbours.

struct View { half: vec2f }
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var sheet0: texture_2d<f32>;
@group(0) @binding(2) var sheet1: texture_2d<f32>;
@group(0) @binding(3) var sheet2: texture_2d<f32>;
@group(0) @binding(4) var sheet3: texture_2d<f32>;
@group(0) @binding(5) var sheet4: texture_2d<f32>;
@group(0) @binding(6) var sheet5: texture_2d<f32>;
@group(0) @binding(7) var sheet6: texture_2d<f32>;
@group(0) @binding(8) var sheet7: texture_2d<f32>;
@group(0) @binding(9) var sheet8: texture_2d<f32>;
@group(0) @binding(10) var sheet9: texture_2d<f32>;
@group(0) @binding(11) var sheet10: texture_2d<f32>;
@group(0) @binding(12) var sheet11: texture_2d<f32>;
@group(0) @binding(13) var sheet12: texture_2d<f32>;
@group(0) @binding(14) var sheet13: texture_2d<f32>;
@group(0) @binding(15) var sheet14: texture_2d<f32>;
@group(0) @binding(16) var sheet15: texture_2d<f32>;

struct Sprite {
  // the foot, from the middle of the view; metres a point to the right (below 0 when flipped) and up
  @location(0) place: vec4f,
  // the foot in points from the cell's top left, and cos and sin of the turn
  @location(1) foot: vec4f,
  // the cell's left, top, width and height, in points of the sheet
  @location(2) cell: vec4f,
  @location(3) tint: vec4f,
  // flash, the sheet's number
  @location(4) more: vec4f,
}
struct Between {
  @builtin(position) at: vec4f,
  @location(0) dot: vec2f,
  @location(1) @interpolate(flat) cell: vec4f,
  @location(2) @interpolate(flat) tint: vec4f,
  @location(3) @interpolate(flat) more: vec4f,
}

@vertex fn vs(@builtin(vertex_index) i: u32, s: Sprite) -> Between {
  var corners = array<vec2f, 6>(vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(0.0, 1.0), vec2f(0.0, 1.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0));
  let dot = corners[i] * s.cell.zw;
  let off = vec2f((dot.x - s.foot.x) * s.place.z, (s.foot.y - dot.y) * s.place.w);
  let turned = vec2f(off.x * s.foot.z - off.y * s.foot.w, off.x * s.foot.w + off.y * s.foot.z);
  var out: Between;
  out.at = vec4f((s.place.xy + turned) / view.half, 0.0, 1.0);
  out.dot = s.cell.xy + dot;
  out.cell = s.cell;
  out.tint = s.tint;
  out.more = s.more;
  return out;
}

fn flat_tap(t: texture_2d<f32>, at: vec2i, level: i32) -> vec4f {
  let c = textureLoad(t, at, level);
  return vec4f(c.rgb * c.a, c.a);
}
// Solidness times colour, and solidness, between the four points of one size round `dot`, only of the cell from `low` to `high`.
fn flat_four(t: texture_2d<f32>, dot: vec2f, low: vec2f, high: vec2f, level: i32) -> vec4f {
  let k = f32(1 << u32(level));
  let q = dot / k - 0.5;
  let base = floor(q);
  let f = q - base;
  let size = vec2i(textureDimensions(t, level)) - 1;
  let first = min(vec2i(floor(low / k)), size);
  let last = clamp(vec2i(ceil(high / k)) - 1, first, size);
  let a = clamp(vec2i(base), first, last);
  let b = clamp(vec2i(base) + 1, first, last);
  let top = mix(flat_tap(t, vec2i(a.x, a.y), level), flat_tap(t, vec2i(b.x, a.y), level), f.x);
  let bottom = mix(flat_tap(t, vec2i(a.x, b.y), level), flat_tap(t, vec2i(b.x, b.y), level), f.x);
  return mix(top, bottom, f.y);
}
// Between two sizes where the cell is drawn smaller than it is.
fn flat_read(t: texture_2d<f32>, dot: vec2f, cell: vec4f, lod: f32) -> vec4f {
  let most = i32(textureNumLevels(t)) - 1;
  let level = min(i32(floor(lod)), most);
  let c = flat_four(t, dot, cell.xy, cell.xy + cell.zw, level);
  let f = lod - floor(lod);
  if level >= most || f <= 0.0 { return c; }
  return mix(c, flat_four(t, dot, cell.xy, cell.xy + cell.zw, level + 1), f);
}

@fragment fn fs(in: Between) -> @location(0) vec4f {
  // points of the sheet to one of the screen; at its own size and less exactly 0
  let scale = max(length(dpdx(in.dot)), length(dpdy(in.dot)));
  let lod = max(log2(max(scale, 1e-6)), 0.0);
  let sure = select(lod, 0.0, lod < 0.02);
  var c = vec4f(0.0);
  switch u32(in.more.y) {
    case 0u: { c = flat_read(sheet0, in.dot, in.cell, sure); }
    case 1u: { c = flat_read(sheet1, in.dot, in.cell, sure); }
    case 2u: { c = flat_read(sheet2, in.dot, in.cell, sure); }
    case 3u: { c = flat_read(sheet3, in.dot, in.cell, sure); }
    case 4u: { c = flat_read(sheet4, in.dot, in.cell, sure); }
    case 5u: { c = flat_read(sheet5, in.dot, in.cell, sure); }
    case 6u: { c = flat_read(sheet6, in.dot, in.cell, sure); }
    case 7u: { c = flat_read(sheet7, in.dot, in.cell, sure); }
    case 8u: { c = flat_read(sheet8, in.dot, in.cell, sure); }
    case 9u: { c = flat_read(sheet9, in.dot, in.cell, sure); }
    case 10u: { c = flat_read(sheet10, in.dot, in.cell, sure); }
    case 11u: { c = flat_read(sheet11, in.dot, in.cell, sure); }
    case 12u: { c = flat_read(sheet12, in.dot, in.cell, sure); }
    case 13u: { c = flat_read(sheet13, in.dot, in.cell, sure); }
    case 14u: { c = flat_read(sheet14, in.dot, in.cell, sure); }
    default: { c = flat_read(sheet15, in.dot, in.cell, sure); }
  }
  if c.a <= 0.0 { discard; }
  // the colour of the file, then tinted; flash 1 is all of it in the colour of the tint
  let own = c.rgb / c.a;
  let rgb = mix(own * in.tint.rgb, in.tint.rgb, in.more.x);
  return vec4f(rgb, c.a * in.tint.a);
}
