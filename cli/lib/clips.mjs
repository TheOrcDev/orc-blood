// The clips of a figure on one sheet, for orc model: each at some moments from its beginning to its end, drawn as an actor stands there with
// `stay`. So one sees at which second both feet are down, before a game is built round it.
/** The size of one picture on a sheet, and its lens in degrees. */
export const WIDTH = 360, HEIGHT = 270, LENS = 30;
/** So many clips are on one sheet. */
export const MOST_CLIPS = 8;
/** Seen from its right and a little from ahead and above, where one sees best which foot is down. */
const SIDE = [1, 0.25, -0.35].map((v) => v / Math.hypot(1, 0.25, 0.35)), FLAT = Math.hypot(SIDE[0], SIDE[2]);

/** A step of the viewer that holds one of its actions, with the numbers that go with it. */
export const hold = (action, look = [0, 0], point = [0, 0], wheel = 0) => ({ kind: 'hold', held: [action], look: look.map((v) => v * 180 / Math.PI), point, wheel, steps: 1 });

/** The clips of a figure without feet, such as a bird, whose wings go below where its belly lies at rest: each so high that all of it is above the ground, and `up`, how
 *  much that is, in metres. With feet nothing is raised, for there one has to see what goes into the ground. `tall`: of the figure. */
export const raised = (clips, tall) => clips.map((c) => {
  const up = -Math.min(...c.all.map((m) => m.lo[1])), by = (p) => [p[0], p[1] + up, p[2]];
  return up > tall * 1e-6 ? { ...c, up, all: c.all.map((m) => ({ ...m, lo: by(m.lo), hi: by(m.hi) })) } : c;
});

/** How much room a clip takes from there, metres. The figure stays in the middle when a clip carries it off. */
function room({ all }) {
  const most = (f) => Math.max(...all.map(f)), across = (a, c) => most((m) => ((m.hi[0] - m.lo[0]) * Math.abs(a) + (m.hi[2] - m.lo[2]) * Math.abs(c)) / 2 / FLAT);
  const bottom = Math.min(0, -most((m) => -m.lo[1])), top = most((m) => m.hi[1]), deep = across(SIDE[0], SIDE[2]);
  return { bottom, top, wide: across(SIDE[2], SIDE[0]), deep, high: (top - bottom) / 2 + deep * SIDE[1] };
}

/** `clips`: [{ name, index, all: moments, up? }]. Gives { moved: [{ name, up, seconds, width, columns, taken: pictures }], refused }, as far
 *  as the stage came, and what the engine said against it. `alone`: one, larger. */
export async function strips(stage, play, clips, alone) {
  const rooms = clips.map(room), out = [];
  // Twelve beside each other for what stands upright, six for what is long, such as an animal.
  const [width, columns] = alone ? [WIDTH, 4] : rooms.every((r) => r.wide <= r.high * 0.62) ? [164, 12] : [330, 6];
  // Every picture takes a while without a graphics card, and most of that for its size.
  await stage.page.setViewportSize({ width, height: HEIGHT });
  for (const [n, { name, index, all, up = 0 }] of clips.entries()) {
    const r = rooms[n], half = Math.max(r.high, r.wide * HEIGHT / width) * 1.06 || 1, far = half / Math.tan(LENS / 2 * Math.PI / 180) + r.deep, taken = [];
    if (!await play(...all.map((m) => hold('clip', [0, 0], [index, m.second], up)))) return { moved: out, refused: null };
    for (const m of all) {
      const middle = [(m.lo[0] + m.hi[0]) / 2, (r.bottom + r.top) / 2, (m.lo[2] + m.hi[2]) / 2], second = `${Number(m.second.toFixed(2))} s`;
      const seen = await stage.do('go', 1) && await stage.do('look', middle.map((x, k) => x + SIDE[k] * far), middle, LENS) && await stage.do('draw');
      if (!seen || seen.problem) return { moved: out, refused: seen?.problem || null };
      taken.push({ png: await stage.bare(), label: taken.length && !alone ? second : `${name.length > 14 ? `${name.slice(0, 13)}…` : name}  ${second}` });
    }
    // Every clip begins a row of its own.
    while (taken.length % columns) taken.push(null);
    out.push({ name, up, seconds: all.map((m) => Number(m.second.toFixed(4))), width, columns, taken });
  }
  return { moved: out, refused: null };
}
