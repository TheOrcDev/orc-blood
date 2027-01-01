// Same axes as the spot's one shadow map (spots.blood).
fn spot_place(i: u32, delta: vec3f) -> vec3f {
  let aim = frame.lamp_cones[i].xyz;
  let pole = select(vec3f(0, 1, 0), vec3f(1, 0, 0), abs(aim.y) > 0.99);
  let right = normalize(cross(aim, pole));
  return vec3f(dot(delta, right), dot(delta, cross(right, aim)), dot(delta, aim));
}

fn spot_light(i: u32, way: vec3f) -> f32 {
  let cone = frame.lamp_cones[i];
  return smoothstep(cone.w, frame.lamp_soft[i].x, dot(way, cone.xyz));
}
