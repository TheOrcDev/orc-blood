struct Patch {
  @builtin(position) at: vec4f,
  @location(0) place: vec3f,
  @location(1) uv: vec2f,
  @location(2) @interpolate(flat) shape: vec3f,
  @location(3) @interpolate(flat) color: vec4f,
  @location(4) @interpolate(flat) flow: vec3f,
}
fn pool_corner(at: vec4f, size: vec4f, color: vec4f, flow: vec4f, uv: vec2f) -> Patch {
  let place = level_place(at.xyz, size, uv);
  return Patch(frame.matrix * vec4f(place, 1.0), place, uv, vec3f(size.xy, at.w), color, flow.xyz);
}
fn pool_coords(p: Patch) -> vec2f { return p.place.xz + sun.eye.xz; }
fn pool_axis(p: Patch, v: vec3f) -> vec3f { return v; }
