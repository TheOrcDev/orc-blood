// Only in a game with moving decks. Blue also holds the metal (or glass);
// its place in surface.y holds the root's rhythm, two units away from zero.
const CARRIED_WIND = 2.0;
fn plant_finish(rgb: vec3f, metal: f32) -> vec4f {
  if (abs(metal) < CARRIED_WIND) { return vec4f(rgb, metal); }
  let steps = floor(rgb.b * 0.5);
  return vec4f(rgb.rg, rgb.b - 2.0 * steps, steps / 1023.0);
}

// Only the rhythm goes along. The gust still passes through world metres.
fn plant_rhythm(metal: f32, world: f32) -> f32 {
  if (abs(metal) < CARRIED_WIND) { return world; }
  return metal - sign(metal) * CARRIED_WIND;
}
