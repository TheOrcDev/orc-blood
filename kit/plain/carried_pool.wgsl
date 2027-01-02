// A deck can carry a pool through level without losing the phase of its waves.
struct Patch {
  @builtin(position) at: vec4f,
  @location(0) place: vec3f,
  @location(1) uv: vec2f,
  @location(2) @interpolate(flat) shape: vec3f,
  @location(3) @interpolate(flat) color: vec4f,
  @location(4) @interpolate(flat) flow: vec3f,
  @location(5) @interpolate(flat) turn: vec4f,
}
fn pool_turn(t: vec4f, v: vec3f) -> vec3f {
  return v + 2.0 * cross(t.xyz, cross(t.xyz, v) + t.w * v);
}
fn pool_corner(at: vec4f, size: vec4f, color: vec4f, flow: vec4f, uv: vec2f) -> Patch {
  if (size.x < 0.0) {
    let turn = vec4f(at.w, size.zw, flow.w);
    let side = uv * abs(size.xy) * 0.5;
    let place = at.xyz + pool_turn(turn, vec3f(side.x, 0.0, side.y));
    return Patch(frame.matrix * vec4f(place, 1.0), place, uv, vec3f(abs(size.xy), select(0.0, 1.0, size.y < 0.0)), color, flow.xyz, turn);
  }
  let place = level_place(at.xyz, size, uv);
  return Patch(frame.matrix * vec4f(place, 1.0), place, uv, vec3f(size.xy, at.w), color, flow.xyz, vec4f(0.0));
}
fn pool_coords(p: Patch) -> vec2f {
  return select(p.place.xz + sun.eye.xz, p.uv * p.shape.xy * 0.5, any(p.turn != vec4f(0.0)));
}
fn pool_axis(p: Patch, v: vec3f) -> vec3f { return pool_turn(p.turn, v); }
