struct Mark {
  @invariant @builtin(position) at: vec4f,
  @location(0) place: vec3f,
  @location(1) normal: vec3f,
  @location(2) @interpolate(flat) colour: vec3f,
}

@fragment fn fs(p: Mark) -> @location(0) vec4f {
  let facing = dot(normalize(p.normal), normalize(-p.place));
  // Otherwise the far side of a visible ball would shine through its own front.
  if (facing < 0.0) { discard; }
  let rim = 1.0 - clamp(facing, 0.0, 1.0);
  return vec4f(p.colour * 1.4, 0.18 + 0.65 * rim * rim);
}
