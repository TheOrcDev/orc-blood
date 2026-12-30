// Share the scene's sun, lamp selection, shadows and mist. Keep the distant cloth matte.
@fragment fn fs(p: MarchPoint) -> @location(0) vec4f {
  let c = coat(p);
  if (!c.visible || (frame.wet.z > 1.5 && p.place.y < frame.wet.x + 0.004)) { discard; }
  var shade = 1.0;
  if (any(sun.sun_light.rgb > vec3f(0.0))) { shade = sun_shadow(p.place, c.normal, p.at.xy); }
  var s: Surface;
  s.albedo = c.color;
  s.roughness = 0.78;
  if (p.turn.w >= 0.0) {
    s.albedo *= textureSampleLevel(color_picture, pictures, p.uv, 0.0).rgb;
    let surface = textureSampleLevel(surface_picture, pictures, p.uv, 0.0);
    s.roughness = mix(clamp(p.surface.x * surface.g, 0.045, 1.0), 0.78, p.turn.w);
    s.metallic = p.surface.y * surface.b * (1.0 - p.turn.w);
  }
  s.normal = c.normal;
  s.occlusion = textureSampleLevel(sky_seen, soft_, p.at.xy * frame.size.zw, 0.0).r;
  let light = lit(s, vec4f(c.normal, 1.0), normalize(-p.place), p.place, shade, c.normal, 0.0);
  return vec4f(in_haze(light, p.place), 1.0);
}
