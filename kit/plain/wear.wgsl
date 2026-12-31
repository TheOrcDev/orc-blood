// What has happened to a thing: burnt, cut, wet, frozen. Only things whose `wear` says something are drawn with this, by shaders of
// their own that are made when the first of them comes (wear.blood). It lies over whatever surface a thing has, pictures or patterns,
// and brings none itself. Places are metres in the thing's own axes. After a change: node kit/plain/make-shader.mjs

struct Wear {
  // burnt, embers, wet, frost
  much: vec4f,
  // where the fire began, and how far it comes; 0: everywhere at once
  start: vec4f,
  // from here, how wide, to there, how deep
  cut_a: vec4f,
  cut_b: vec4f,
  // what this part is made of, and the thing's own number
  what: vec4f,
}
@group(0) @binding(1) var<storage, read> wears: array<Wear>;

// Names that only wear knows: nothing said, and one behind those of kit.Stuff.
const UNSAID = 0u;
const TUSK = 16u;

// What lies over the surface, one layer after the other.
struct Worn {
  // so much of the colour below is left, and what comes on top of it
  tint: vec3f,
  color: vec3f,
  // how much of the roughness and the metal below is left, and what comes on top
  rough: vec2f,
  metal: vec2f,
  open: f32,
  // metres
  high: f32,
  glow: vec3f,
  soft: f32,
  // a side of its own, in the thing's axes, and how much of it shows
  face: vec4f,
}
fn lay(w: ptr<function, Worn>, color: vec3f, rough: f32, metal: f32, much: f32) {
  let a = saturate(much);
  (*w).tint *= 1.0 - a;
  (*w).color = mix((*w).color, color, a);
  (*w).rough = vec2f((*w).rough.x * (1.0 - a), mix((*w).rough.y, rough, a));
  (*w).metal = vec2f((*w).metal.x * (1.0 - a), mix((*w).metal.y, metal, a));
}

// Light of something that glows by its heat alone: 0 dark, 0.4 a dull red, 1 nearly yellow.
fn ember(t: f32) -> vec3f { return vec3f(pow(t, 1.7) * 5.2, pow(t, 3.0) * 2.1, pow(t, 5.5) * 0.42); }

// Charcoal, by what a photo of a burnt wall shows. The wood has shrunk along its grain, so the deep cracks go across it, winding through many
// years of growth and dying out here and there. Between them the soft early wood of each year is burnt away further than the hard late wood,
// which leaves low steps along the grain, and across these go ticks as fine as hairs.
struct Coal { high: f32, crack: f32, heat: f32, groove: f32, tick: f32, top: f32, own: f32, knot: f32, ring: f32 }
// How far the nearest of the uneven lines is, in cells, and which cell it is.
fn rows(y: f32, seed: i32) -> vec2f {
  var r = i32(floor(y));
  var low = f32(r) + 0.62 * (chance(vec3i(r, seed, 71)) - 0.5);
  var top = f32(r + 1) + 0.62 * (chance(vec3i(r + 1, seed, 71)) - 0.5);
  if (y < low) { r -= 1; top = low; low = f32(r) + 0.62 * (chance(vec3i(r, seed, 71)) - 0.5); }
  else if (y >= top) { r += 1; low = top; top = f32(r + 1) + 0.62 * (chance(vec3i(r + 1, seed, 71)) - 0.5); }
  return vec2f(min(y - low, top - y), f32(r));
}
// `uv`: metres across the grain and along it. `coal`: how far burnt, 0 to 1.
fn coal_of(plain: vec2f, coal: f32, near: f32, fine: f32, many: bool) -> Coal {
  // here and there a knot, too hard to burn. The grain flows round it
  let square = floor(plain / vec2f(0.11, 0.19));
  let any = three(vec3i(vec2i(square), 97));
  let eye = (square + 0.25 + 0.5 * any.xy) * vec2f(0.11, 0.19);
  let big = (0.0070 + 0.0075 * any.x) * step(0.45, any.z);
  let to = plain - eye;
  let away = length(to * vec2f(1.0, 0.72)) + (cloudy(vec3f(plain * 190.0, 15.0)) - 0.5) * 0.0035;
  let uv = vec2f(plain.x - to.x * 0.80 * exp(-away * away / max(big * big * 3.2, 1e-7)) * step(0.0001, big), plain.y);

  // the years: 3 to 15 mm wide, each a slope with a drop at its end
  let year_at = uv.x / 0.0082 + 5.4 * cloudy(vec3f(uv * vec2f(21.0, 2.1), 41.0)) + 0.55 * cloudy(vec3f(uv * vec2f(70.0, 19.0), 3.0)) + 0.22 * cloudy(vec3f(uv * vec2f(160.0, 88.0), 9.0));
  let year = floor(year_at);
  let slope = year_at - year;
  let jump = three(vec3i(i32(year), 7, 29));
  // a few years often hold together and break as one
  let bunch = three(vec3i(i32(floor(year / 3.0 + 0.4 * jump.z)), 17, 43));
  // a crack across, every 32 mm or so. It jumps where one year ends and the next begins, and runs a little aslant within each
  let wind = 1.5 * (cloudy(vec3f(year * 0.13, uv.y * 5.0, 2.0)) - 0.5) + 0.40 * (bunch.x - 0.5) + 0.13 * (jump.x - 0.5) + 0.20 * (jump.y - 0.5) * (slope - 0.5) + 0.16 * (cloudy(vec3f(uv * vec2f(260.0, 120.0), 8.0)) - 0.5);
  let first = rows(uv.y / 0.032 + wind, 3);
  let d = first.x * 0.032;
  let lasts = smoothstep(0.24, 0.46, cloudy(vec3f(year * 0.16, first.y * 3.7, 11.0)));
  let wide = (0.0004 + 0.0040 * cloudy(vec3f(uv.x * 85.0, first.y * 5.1, 19.0))) * lasts * (0.35 + 0.65 * coal);
  var crack = (1.0 - smoothstep(wide * 0.5, wide + 0.0004, d)) * step(0.0002, wide);
  // the edges of a block have shrunk back from its crack
  let round_ = (1.0 - smoothstep(0.0, 0.0080, d)) * lasts;
  // shorter ones between them, a few years long
  let second = rows(uv.y / 0.011 + 2.2 * wind + 3.0 * jump.z, 9);
  let short_ = step(0.62, chance(vec3i(i32(floor(year * 0.4)), i32(second.y), 77)));
  crack = max(crack, (1.0 - smoothstep(0.0002, 0.0008, second.x * 0.011)) * short_ * 0.75);
  // no block lies quite as the next one does
  let block = three(vec3i(i32(first.y), i32(floor(year / 3.0)), 33));
  // and long splits with the grain, a hand apart, open here and closed there
  let split = rows(uv.x / 0.046 + 0.9 * cloudy(vec3f(uv * vec2f(9.0, 3.0), 51.0)) + 0.16 * cloudy(vec3f(uv * vec2f(50.0, 34.0), 53.0)), 61);
  let gapes = 0.0030 * smoothstep(0.44, 0.74, cloudy(vec3f(split.y * 7.3, uv.y * 8.0, 57.0))) * (0.35 + 0.65 * coal);
  crack = max(crack, (1.0 - smoothstep(gapes * 0.5, gapes + 0.0004, split.x * 0.046)) * step(0.0004, gapes));
  let own = chance(vec3i(i32(first.y), 13, 5));
  // some years end in a deep dark line, others hardly show
  let strong = 0.12 + 0.88 * smoothstep(0.46, 0.68, cloudy(vec3f(year * 1.7, uv.y * 15.0 + own * 3.0, own * 19.0)));
  let groove = smoothstep(0.66, 0.90, slope) * (1.0 - smoothstep(0.97, 1.0, slope)) * strong;
  var tick = 0.0;
  var fibre = 0.5;
  var crumb = 0.5;
  var line_ = 0.0;
  if (many && near > 0.0) {
    let t = rows(uv.y / 0.0025 + 0.9 * cloudy(vec3f(uv * vec2f(420.0, 90.0), 6.0)) + 9.0 * jump.y, i32(year) + 40);
    tick = (1.0 - smoothstep(0.05, 0.24, t.x)) * smoothstep(0.35, 0.95, chance(vec3i(i32(year), i32(t.y), 3))) * near;
    fibre = mix(0.5, cloudy(vec3f(uv * vec2f(1300.0, 95.0), 7.0)), fine);
    // it is brittle, and falls to crumbs finer than a millimetre
    crumb = mix(0.5, cloudy(vec3f(uv.x * 820.0 + uv.y * 310.0, uv.y * 560.0 - uv.x * 240.0, 9.0)) * 0.6 + cloudy(vec3f(uv * vec2f(1900.0, 1500.0), 12.0)) * 0.4, fine);
    // dark lines between the fibres, none long, close together in some places and rare in others
    let l = rows(uv.x / 0.0021 + 1.6 * cloudy(vec3f(uv * vec2f(60.0, 21.0), 21.0)) + 3.0 * block.y, 5);
    let deep_ = smoothstep(0.40, 0.66, cloudy(vec3f(l.y * 3.1, uv.y * 62.0, 23.0 + first.y)));
    line_ = (1.0 - smoothstep(0.06, 0.30, l.x)) * deep_ * near;
  }
  var c: Coal;
  // cracks go round a knot, and only a thin one runs from its middle outwards
  let hardly = smoothstep(big * 1.25, big * 0.9, away) * step(0.0001, big);
  crack *= 1.0 - 0.9 * hardly;
  let star = abs(dot(to, vec2f(any.y - 0.5, any.x + 0.2))) / max(length(to), 1e-5);
  crack = max(crack, (1.0 - smoothstep(0.02, 0.10, star)) * hardly * 0.8);
  c.crack = crack;
  // what lies beside a hot crack is hot too
  c.heat = max(crack, (1.0 - smoothstep(0.0, 0.0055, d)) * lasts * 0.42);
  let inside = 1.0 - smoothstep(big * 0.86, big, away);
  c.knot = inside * step(0.0001, big);
  c.ring = smoothstep(big * 0.55, big * 0.92, away) * c.knot;
  c.groove = max(groove, line_ * 0.85);
  c.tick = tick;
  c.own = block.z;
  c.top = (0.55 + 0.45 * saturate(slope * 1.3)) * (1.0 - 0.8 * smoothstep(0.62, 0.90, slope) * strong) * (0.30 + 0.75 * smoothstep(0.28, 0.66, crumb * 0.6 + fibre * 0.4)) * (1.0 - 0.7 * round_ * round_);
  c.high = -0.0060 * crack - 0.0026 * round_ * round_ + 0.0015 * strong * (slope * (1.0 - smoothstep(0.70, 0.94, slope)) - 0.4) - 0.0005 * tick + 0.00055 * (fibre - 0.5) + 0.00080 * (crumb - 0.5) - 0.0011 * line_ + (block.x - 0.5) * 0.0016 + (block.x - 0.5) * 0.16 * (uv.x - floor(uv.x / 0.024) * 0.024) + (block.y - 0.5) * 0.14 * (uv.y - floor(uv.y / 0.032) * 0.032);
  c.high = mix(c.high, 0.0004 - 0.0016 * line_ - 0.004 * crack, c.knot);
  return c;
}

// `here`: metres in its own axes. `side`: its own normal. `up`: where the world's up is in its axes. `eye`: from the place to the
// camera. `long`: along which axis its grain runs. `closed`: how closed in the place is already. The rest as in `made_of`.
fn worn_by(w: Wear, given: u32, here: vec3f, side: vec3f, up: vec3f, eye: vec3f, long: vec3f, metal: f32, closed: f32, near: f32, fine: f32, many: bool, time: f32) -> Worn {
  var o = Worn(vec3f(1.0), vec3f(0.0), vec2f(1.0, 0.0), vec2f(1.0, 0.0), 1.0, 0.0, vec3f(0.0), 0.0, vec4f(0.0));
  // another number, another part of the pattern: two equal things don't burn alike
  let at = here + three(vec3i(i32(w.what.y), 11, 5)) * 8.0 * step(0.5, w.what.y);
  // a model that doesn't say what it is made of still says what is metal
  let kind = select(given, METAL, metal > 0.5);
  let is_metal = kind == METAL || kind == RUST;
  let is_wood = kind == WOOD || kind == UNSAID;
  let is_hide = kind == CLOTH;
  let is_tusk = kind == TUSK;
  let burns = is_wood || is_hide || is_tusk || kind == LEAVES || kind == LEAF || kind == GRASS;
  let along = dot(at, long);
  // the coordinate across the grain, on whichever side this is
  let a = abs(side - long * dot(side, long));
  let q = at - long * along;
  let flat_ = select(select(q.x + q.y * (1.0 - long.y), q.y + q.z, a.x > max(a.y, a.z)), q.x + q.z, a.y > max(a.x, a.z));
  let end_ = abs(dot(side, long)) > 0.72;
  let uv = select(vec2f(flat_, along), select(at.xy, select(at.xz, at.yz, long.x > 0.5), long.z < 0.5), end_);
  let long_noise = at - long * (along * 0.62);
  let wide = cloudy(long_noise * 10.0 + 3.0);
  let mid = cloudy(long_noise * 31.0 + 13.0);
  var small = 0.5;
  if (many && near > 0.0) { // turned out of the axes, or one would see its cells as squares
    small = mix(0.5, cloudy(vec3f(at.x * 0.80 + at.y * 0.52 - at.z * 0.30, at.y * 0.81 - at.x * 0.55 + at.z * 0.20, at.z * 0.90 + at.x * 0.24 + at.y * 0.35) * 118.0), near); }
  let ragged = wide * 0.55 + mid * 0.30 + small * 0.15 - 0.5;

  // --- fire
  if (w.much.x > 0.0) {
    var far = 0.0;
    var climbs = 0.0;
    if (w.start.w > 0.0) {
      let way = here - w.start.xyz;
      far = length(way) / w.start.w;
      climbs = max(dot(way, up), 0.0) / max(length(way), 0.001);
    }
    // flames lick upwards, and soot goes further that way than the fire
    let b = (w.much.x * 1.9 - 0.2 - far * (1.0 - 0.32 * climbs) - ragged * 1.05) * smoothstep(0.0, 0.05, w.much.x) - 9.0 * step(w.much.x, 0.0);
    let soot = smoothstep(-0.75 - 0.35 * climbs, 0.15, b + ragged * 0.5) * smoothstep(0.0, 0.12, w.much.x);
    let hot = w.much.y;
    // what lies deep keeps its heat, and it breathes
    let breath = 0.50 + 0.50 * cloudy(at * 13.0 + vec3f(0.0, -time * 0.22, time * 0.31));
    let nest = smoothstep(0.50, 0.78, cloudy(at * 7.0 + 41.0) * 0.72 + cloudy(at.zxy * 19.0 + 5.0) * 0.38 + hot * 0.20 - 0.14);
    if (burns) {
      let toast = smoothstep(-0.12, 0.26, b);
      let black = smoothstep(0.16, 0.40, b);
      let coal = smoothstep(0.32, 0.72, b);
      let ashen = smoothstep(0.75, 1.55, b);
      o.tint *= mix(vec3f(1.0), vec3f(0.40, 0.27, 0.18), toast);
      lay(&o, vec3f(0.016, 0.014, 0.013), 0.80, 0.0, max(black * 0.95, soot * 0.42));
      var gap = 0.0;
      var heat = 0.0;
      var edge = 0.0;
      var own = 0.5;
      var face = vec3f(0.028, 0.028, 0.030);
      var face_rough = 0.6;
      if (is_wood && coal > 0.0) {
        let c = coal_of(uv, coal, near, fine, many);
        gap = c.crack;
        heat = c.heat * (1.0 - 0.6 * c.top * (1.0 - c.crack));
        own = c.own;
        edge = c.top;
        o.high += coal * c.high;
        // brown silk where it is whole, black where it goes down
        let silk = 0.22 + 0.78 * smoothstep(0.30, 0.64, wide * 0.5 + mid * 0.5);
        face = mix(vec3f(0.010, 0.0085, 0.0075), mix(vec3f(0.150, 0.100, 0.064), vec3f(0.270, 0.200, 0.142), own * own), c.top * silk) * (1.0 - 0.93 * c.groove) * (1.0 - 0.62 * c.tick);
        face_rough = 0.88 - 0.16 * c.top * silk * own;
        // a knot is only singed: brown, with a pale rim that has burnt to ash
        let hard = mix(vec3f(0.130, 0.066, 0.032), vec3f(0.460, 0.350, 0.230), c.ring * c.ring) * (0.30 + 0.9 * small * (0.5 + mid)) * (1.0 - 0.85 * c.groove);
        face = mix(face, hard, c.knot);
        o.open *= 1.0 - coal * (0.62 * c.groove + 0.25 * (1.0 - c.top));
      } else if (is_hide) {
        // hide shrivels, blisters and bakes to a crust
        let bent = vec3f(cloudy(at * 41.0 + 61.0), cloudy(at * 41.0 + 63.0), cloudy(at * 41.0 + 67.0)) * 1.5 + vec3f(small, mid, small) * 0.7;
        let crust = pieces(at * 58.0 + bent);
        gap = (1.0 - smoothstep(0.01, 0.03 + 0.14 * mid, crust.y)) * coal * smoothstep(0.50, 0.70, crust.z * 0.5 + wide * 0.6);
        heat = gap * 0.42;
        edge = smoothstep(0.25, 0.75, crust.x);
        own = crust.z;
        o.high += toast * (wide - 0.5) * 0.006 + coal * ((0.7 - crust.x) * 0.0034 - 0.0020 * gap);
        face = mix(vec3f(0.014, 0.010, 0.008), vec3f(0.046, 0.030, 0.021), own);
        face_rough = mix(0.50, 0.92, smoothstep(0.25, 0.55, small * 0.6 + mid * 0.4));
      } else if (is_tusk) {
        // bone goes brown, then black, and white where nothing is left to burn
        let bent = vec3f(cloudy(at * 33.0 + 61.0), cloudy(at * 33.0 + 63.0), cloudy(at * 33.0 + 67.0)) * 1.7;
        let crack = pieces(at * vec3f(120.0, 27.0, 120.0) + bent);
        gap = (1.0 - smoothstep(0.0, 0.025 + 0.05 * small, crack.y)) * coal * smoothstep(0.30, 0.62, crack.z * 0.5 + mid * 0.5);
        heat = gap * 0.12;
        own = crack.z;
        edge = 0.4;
        o.high -= gap * 0.0016;
        face = mix(vec3f(0.030, 0.026, 0.024), vec3f(0.40, 0.41, 0.42), smoothstep(0.95, 1.55, b + 0.7 * (wide - 0.5) + 0.3 * (mid - 0.5)));
        face_rough = 0.72;
      }
      lay(&o, face, face_rough, 0.0, coal);
      // ash stays where it is rough and where an edge has burnt through; wind and falling take it off the rest
      let flakes = smoothstep(0.42, 0.66, small * 0.55 + mid * 0.45 + 0.16 * edge);
      let ash = (ashen * (0.06 + 0.94 * flakes * flakes) * 0.42 * smoothstep(0.40, 0.66, wide) + coal * edge * flakes * 0.12) * (1.0 - gap) * select(0.45, 1.0, is_wood);
      lay(&o, vec3f(0.36, 0.325, 0.285) * (0.70 + 0.5 * small), 0.93, 0.0, ash);
      lay(&o, vec3f(0.004), 0.95, 0.0, gap * coal * 0.92);
      o.open *= mix(1.0, 0.16, gap * coal) * (1.0 - 0.22 * edge * coal);
      if (hot > 0.0) {
        // it lives on in nests, deep in the cracks, and is out nearly everywhere else
        let deep = max(select(heat, max(heat, gap), is_wood), smoothstep(0.62, 0.95, closed) * select(0.35, 1.0, is_wood)) * coal;
        let along_it = 0.45 + 0.55 * cloudy(at.yzx * 57.0 + 3.0);
        // where it eats on into fresh wood runs a thin bright line
        // It goes ahead fibre by fibre
        let strand = cloudy(vec3f(uv.x * 260.0, uv.y * 24.0, 87.0)) * 0.6 + cloudy(vec3f(uv.x * 700.0, uv.y * 60.0, 88.0)) * 0.4;
        let rim = (b + 0.20 * (strand - 0.5) - 0.30) / 0.036;
        let line_ = exp(-rim * rim) * smoothstep(0.34, 0.60, mid) * smoothstep(0.34, 0.70, strand) * (0.55 + 0.40 * small);
        let t = hot * (0.45 + 0.55 * breath) * max(deep * along_it * (0.05 + 1.10 * nest), line_);
        o.glow += ember(saturate(t));
      }
    } else {
      // what can't burn is only black with it, thickest where the flames went
      let patchy = saturate(soot * (0.50 + 0.9 * (mid - 0.3)) + smoothstep(0.1, 0.7, b) * 0.35);
      if (is_metal) {
        // steel that was hot keeps a brown and a blue bloom at the edge of the soot
        let bloom = smoothstep(-0.55, -0.15, b) * (1.0 - smoothstep(-0.05, 0.35, b));
        o.tint *= mix(vec3f(1.0), mix(vec3f(0.95, 0.62, 0.34), vec3f(0.48, 0.55, 0.92), smoothstep(-0.35, 0.0, b)), bloom * 0.55);
        let scale = smoothstep(0.55, 1.1, b) * smoothstep(0.40, 0.62, mid * 0.6 + small * 0.4);
        o.high += scale * 0.0007 + (small - 0.5) * 0.0004 * soot;
        lay(&o, vec3f(0.060, 0.050, 0.046), 0.74, 0.25, scale * 0.8);
        if (hot > 0.0) { o.glow += ember(saturate(hot * smoothstep(1.0, 1.75, b) * (0.13 + 0.12 * breath) * (0.55 + 0.9 * mid))); }
      }
      lay(&o, vec3f(0.016, 0.0145, 0.0135), 0.88, 0.0, patchy * 0.92);
    }
  }

  // --- a cut. It is newer than the fire: it goes through the black and shows what is still sound below
  let way = w.cut_b.xyz - w.cut_a.xyz;
  let size = length(way);
  if (w.cut_a.w > 0.0 && size > 0.001) {
    let t = way / size;
    let s = dot(here - w.cut_a.xyz, t) / size;
    let across = normalize(cross(t, side));
    // a blade goes in broad and leaves in a thin scratch; wood tears beside it
    let shape = smoothstep(-0.02, 0.10, s) * (1.0 - smoothstep(0.42, 1.0, s));
    // wood gives way fibre by fibre: each breaks at a place of its own, further on or sooner
    let fibre_end = cloudy(vec3f(uv.x * 210.0, uv.y * 15.0, 77.0)) * 0.65 + cloudy(vec3f(uv.x * 640.0, uv.y * 22.0, 78.0)) * 0.35 - 0.5;
    let tears = select((small - 0.5) * 0.22 + (mid - 0.5) * 0.35, fibre_end * 1.9, is_wood);
    let half_ = w.cut_a.w * 0.5 * shape * (1.0 + tears);
    let hard = select(1.0, 0.16, is_metal);
    let deep = w.cut_b.w * shape * hard;
    // no arm draws a straight line
    let x = dot(here - w.cut_a.xyz, across) + (cloudy(vec3f(s * size * 13.0, 5.0, 81.0)) - 0.5) * 0.007;
    let facing = max(dot(eye, side), 0.16);
    let k = dot(eye, across) / facing;
    if (is_wood && shape > 0.02) {
      // splits that run on with the grain, away from the blow
      let leans = abs(dot(across, long));
      let run = abs(x) / max(leans, 0.12) - half_;
      let line_ = rows(uv.x / 0.0095 + 0.35 * cloudy(vec3f(uv * vec2f(90.0, 30.0), 83.0)), 91);
      let goes = 0.075 * shape * pow(chance(vec3i(i32(line_.y), 19, 23)), 2.2);
      let open_ = 0.0011 * saturate(1.0 - run / max(goes, 0.0001));
      let split = (1.0 - smoothstep(open_ * 0.4, open_ + 0.00025, line_.x * 0.0095)) * step(0.00012, open_) * step(0.0, run);
      lay(&o, vec3f(0.020, 0.012, 0.007), 0.9, 0.0, split * 0.9);
      o.high -= split * 0.0024;
      o.open *= 1.0 - 0.5 * split;
      o.glow *= 1.0 - split;
    }
    if (half_ > 0.0002 && abs(x) < half_ * 2.6) {
      if (abs(x) < half_) {
        // where the look meets the one or the other wall of the groove, so that it has a real depth also from the side
        let right = deep * (1.0 - x / half_) / max(1.0 - deep * k / half_, 0.05);
        let left = deep * (1.0 + x / half_) / max(1.0 + deep * k / half_, 0.05);
        let on_right = right < left;
        let z = clamp(min(right, left), 0.0, deep);
        let down = z / max(deep, 0.0001);
        let grain = mix(0.5, cloudy(vec3f(dot(at, across) * 60.0, s * size * 26.0 + z * 300.0, 3.0)), near);
        var fresh = vec3f(0.60, 0.37, 0.185) * (0.72 + 0.56 * grain);
        var fresh_rough = 0.66;
        if (is_metal) { fresh = vec3f(0.62, 0.63, 0.65) * (0.80 + 0.4 * grain); fresh_rough = 0.24; }
        else if (is_hide) { fresh = mix(vec3f(0.55, 0.40, 0.27), vec3f(0.56, 0.34, 0.17), smoothstep(0.35, 0.5, down)); fresh_rough = 0.75; }
        else if (is_tusk) { fresh = vec3f(0.78, 0.68, 0.50); fresh_rough = 0.45; }
        lay(&o, fresh, fresh_rough, select(0.0, 1.0, is_metal), 1.0);
        o.glow *= 0.0;
        o.high = (grain - 0.5) * 0.0006;
        o.open = 1.0 - 0.78 * down * down;
        let steep = min(deep / half_, 2.4);
        o.face = vec4f(normalize(side + across * select(steep, -steep, on_right)), 0.92);
      } else {
        // the lip: pressed up, splintered and bare
        let lip = 1.0 - smoothstep(half_, half_ * select(1.35, 2.3, is_wood), abs(x) * (1.0 + 0.5 * tears));
        o.high += lip * min(half_ * 0.34, 0.0028) * select(0.6 + 0.8 * small, saturate(fibre_end * 3.0 + 0.7) * 1.4, is_wood);
        if (!is_metal) { lay(&o, vec3f(0.50, 0.31, 0.16), 0.72, 0.0, lip * smoothstep(0.38, 0.62, small * 0.6 + mid * 0.4) * 0.75); }
      }
    }
  }

  // --- rain
  if (w.much.z > 0.0) {
    let wet = saturate(w.much.z * 1.7 - 0.75 * (0.5 + ragged));
    let drinks = select(select(select(0.70, 0.55, is_hide), 0.30, is_tusk), 0.0, is_metal);
    o.tint *= mix(1.0, 1.0 - drinks, wet);
    o.color *= mix(1.0, 1.0 - drinks * 0.6, wet);
    let film = select(0.27, 0.10, is_metal || is_tusk);
    o.rough = mix(o.rough, vec2f(0.0, film), wet * 0.82);
    // it runs down in threads that find each other
    let g = dot(at, up);
    let c = at - up * g;
    let sways = 0.7 * cloudy(c * 19.0 + up * (g * 9.0)) + 0.35 * cloudy(c * 60.0 + up * (g * 31.0));
    let run = cloudy(c * 52.0 + up * (g * 1.5) + sways);
    let steep_ = 1.0 - smoothstep(0.55, 0.95, abs(dot(side, up)));
    let thread = smoothstep(0.62, 0.72, run) * steep_ * smoothstep(0.35, 0.7, w.much.z);
    // it comes down in pulses
    let bead = smoothstep(0.50, 0.90, cloudy(c * 33.0 + up * (g * 23.0 + time * 3.1)));
    o.high += thread * (0.0007 + 0.0012 * bead) * wet;
    o.tint *= 1.0 - 0.22 * thread * wet;
    var drop = 0.0;
    if (many && near > 0.0) {
      // wood drinks its drops; on iron, tusk and hide they stand, few large ones and many small
      let one = pieces(at * 118.0);
      let big = 0.10 + 0.32 * one.z * one.z * (0.75 + 0.5 * small);
      drop = (1.0 - smoothstep(big * 0.72, big, one.x)) * step(select(0.35, 0.80, is_wood), one.z) * o.tint.y * near * smoothstep(0.1, 0.5, w.much.z);
      o.high += drop * sqrt(max(1.0 - one.x * one.x / (big * big), 0.0)) * big * 0.0028;
    }
    let smooth_ = max(thread * wet, drop);
    o.rough = mix(o.rough, vec2f(0.0, 0.055), smooth_ * 0.92);
    o.metal = mix(o.metal, vec2f(0.0, 0.0), smooth_ * select(0.0, 0.25, is_metal));
  }

  // --- frost
  if (w.much.w > 0.0) {
    // it comes first on iron and on whatever sticks out into the cold air, and last in the gaps
    let cold = select(select(0.0, 0.10, is_tusk), 0.26, is_metal) - closed * 0.45 + 0.16 * dot(side, up);
    let c = w.much.w * 1.65 - 0.62 + cold - ragged * 1.05;
    let glaze = smoothstep(-0.35, 0.05, c);
    let rime = smoothstep(0.0, 0.62, c);
    // needles that stand every which way, each with a flat side of its own
    let tall = pieces(at * 88.0 + (mid - 0.5) * 1.5);
    var needle = vec3f(0.5, 0.2, 0.5);
    if (many && near > 0.0) { needle = mix(needle, pieces(at * 265.0 + tall.z * 9.0), near); }
    let stands = saturate((1.0 - tall.x) * 0.75 + (1.0 - needle.x) * 0.55 - 0.32);
    let covers = rime * smoothstep(0.10, 0.52, stands + rime * 0.55 - 0.18);
    o.rough = mix(o.rough, vec2f(0.0, 0.20), glaze * 0.55);
    lay(&o, vec3f(0.70, 0.78, 0.86) * (0.74 + 0.40 * stands), 0.58, 0.0, max(covers * 0.94, glaze * 0.16));
    o.glow *= 1.0 - covers;
    o.high += rime * (stands * 0.0030 + (needle.z - 0.5) * 0.0009);
    // single sides that catch the light
    let glint = step(0.93, needle.z) * covers * fine;
    o.rough = mix(o.rough, vec2f(0.0, 0.09), glint);
    o.soft = covers * 0.75;
    o.open = mix(o.open, 0.62 + 0.38 * stands, covers);
  }
  return o;
}
