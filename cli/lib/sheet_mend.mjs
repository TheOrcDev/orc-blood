// orc sheet --mend: a sheet of orc sheet after somebody painted over it, by hand or with a program, put right again by the sheet it was painted
// from. The painting may have grown or moved as a whole, lie on a ground that isn't clear, and have moved single cells: it is laid back over the
// first sheet, its ground cleared, and each cell set back where the first one has it, with its feet on their row.
import fs from 'node:fs';
import path from 'node:path';
import { colourPng } from './png.mjs';
import { stopped } from './say.mjs';
import { FAINT, SOLID, cellLook, checkSheet, readSheet, sizeProblem } from './sheet.mjs';

/** A painted cell has to cover at least this share of what the first sheet has there, and what covers both of them. */
export const LIKE = 0.5;
/** How far, in points, a single cell may have moved in the painting, after the whole was laid back. */
const NUDGE = 6;
/** Colours this far from the ground, of 255 on average, are still ground; from twice as far on they are what is painted. Skin on paper is not much
 * further, so what the first sheet has is taken in as well: see `mend`. */
const GROUND = 12;

/** Whether each point is drawn: by its transparency where the painting has it, or by how far it is from the colour of its ground. */
export function drawnOf(sheet) {
  const n = sheet.wide * sheet.high, there = new Float32Array(n);
  let clear = 0;
  for (let i = 0; i < n; i++) if (sheet.dots[i * 4 + 3] < FAINT) clear++;
  if (sheet.clear && clear > n / 100) {
    for (let i = 0; i < n; i++) there[i] = sheet.dots[i * 4 + 3] / 255;
    return { there, ground: null };
  }
  // the ground is what lies most along the outer edge of the whole picture
  const edge = [], at = (x, y) => (y * sheet.wide + x) * 4;
  for (let x = 0; x < sheet.wide; x++) edge.push(at(x, 0), at(x, sheet.high - 1));
  for (let y = 0; y < sheet.high; y++) edge.push(at(0, y), at(sheet.wide - 1, y));
  const middle = (c) => edge.map((i) => sheet.dots[i + c]).sort((a, b) => a - b)[edge.length >> 1], ground = [0, 1, 2].map(middle);
  for (let i = 0; i < n; i++) {
    const far = [0, 1, 2].reduce((s, c) => s + Math.abs(sheet.dots[i * 4 + c] - ground[c]), 0) / 3;
    there[i] = Math.min(1, Math.max(0, (far - GROUND) / GROUND)) * (sheet.clear ? sheet.dots[i * 4 + 3] / 255 : 1);
  }
  return { there, ground };
}

/** Where a point of the first sheet lies in the painting: `scale` times as far from the top left, and moved by `x` and `y`. */
const place = (t, u, v) => [t.scale * u + t.x, t.scale * v + t.y];
/** How much the painted and the first drawn points cover each other, 0 to 1, taken at every `every`th point of the first sheet. */
function overlap(first, painted, t, every = 2) {
  let both = 0, either = 0;
  for (let v = 0; v < first.high; v += every) for (let u = 0; u < first.wide; u += every) {
    // the middle of a point, as laidBack takes it
    const [x, y] = place(t, u + 0.5, v + 0.5), px = Math.floor(x), py = Math.floor(y), a = first.there[v * first.wide + u] >= 0.5;
    const b = px >= 0 && py >= 0 && px < painted.wide && py < painted.high && painted.there[py * painted.wide + px] >= 0.5;
    if (a && b) both++;
    if (a || b) either++;
  }
  return either ? both / either : 0;
}

/** How the painting lies over the first sheet: first by the middle and the spread of what is drawn, then by trying round that. */
export function layOver(first, painted) {
  const moments = (s) => {
    let n = 0, mx = 0, my = 0;
    for (let i = 0; i < s.there.length; i++) if (s.there[i] >= 0.5) { n++; mx += i % s.wide; my += Math.floor(i / s.wide); }
    mx /= n || 1; my /= n || 1;
    let spread = 0;
    for (let i = 0; i < s.there.length; i++) if (s.there[i] >= 0.5) spread += (i % s.wide - mx) ** 2 + (Math.floor(i / s.wide) - my) ** 2;
    return { n, mx, my, spread: Math.sqrt(spread / (n || 1)) };
  };
  const a = moments(first), b = moments(painted);
  if (!a.n || !b.n) return null;
  // by the middles of the points
  a.mx += 0.5; a.my += 0.5; b.mx += 0.5; b.my += 0.5;
  let best = { scale: b.spread / a.spread, x: 0, y: 0 };
  best.x = b.mx - best.scale * a.mx; best.y = b.my - best.scale * a.my;
  best.like = overlap(first, painted, best);
  // the painted outline is a little other than the first: the size a little, the place some points
  for (const [step, reach] of [[0.004, 8], [0.001, 4]]) {
    const around = best;
    for (let k = -reach; k <= reach; k++) {
      const scale = around.scale + k * step, t = { scale, x: b.mx - scale * a.mx, y: b.my - scale * a.my };
      t.like = overlap(first, painted, t);
      if (t.like > best.like) best = t;
    }
  }
  for (const step of [1, 0.25]) {
    const around = best;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const t = { scale: around.scale, x: around.x + dx * step, y: around.y + dy * step };
      t.like = overlap(first, painted, t);
      if (t.like > best.like) best = t;
    }
  }
  return best;
}

/** The painting laid back over the first sheet's points, its ground cleared: red, green, blue and how much is there, a byte each. A point that is
 * hardly there keeps the colour the painting has there, for it may be taken in again. */
function laidBack(painting, painted, size, t) {
  const out = Buffer.alloc(size.wide * size.high * 4);
  for (let v = 0; v < size.high; v++) for (let u = 0; u < size.wide; u++) {
    const [x, y] = place(t, u + 0.5, v + 0.5), fx = x - 0.5, fy = y - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy);
    let there = 0, near = 0;
    const sum = [0, 0, 0], plain = [0, 0, 0];
    for (const [dx, dy, w] of [[0, 0, (1 - (fx - x0)) * (1 - (fy - y0))], [1, 0, (fx - x0) * (1 - (fy - y0))], [0, 1, (1 - (fx - x0)) * (fy - y0)], [1, 1, (fx - x0) * (fy - y0)]]) {
      const px = x0 + dx, py = y0 + dy;
      if (w <= 0 || px < 0 || py < 0 || px >= painting.wide || py >= painting.high) continue;
      const i = py * painting.wide + px, a = painted.there[i] * w;
      there += a; near += w;
      for (let c = 0; c < 3; c++) { sum[c] += painting.dots[i * 4 + c] * a; plain[c] += painting.dots[i * 4 + c] * w; }
    }
    const o = (v * size.wide + u) * 4, a = Math.round(there * 255);
    if (!near) continue;
    for (let c = 0; c < 3; c++) out[o + c] = Math.round(there > 0.01 ? sum[c] / there : plain[c] / near);
    out[o + 3] = a < FAINT ? 0 : a;
  }
  return out;
}

/** Moves a cell's points by whole points within it; what comes from outside it is clear. */
function shifted(dots, wide, box, dx, dy) {
  const [x0, y0, w, h] = box, copy = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) dots.copy(copy, y * w * 4, ((y0 + y) * wide + x0) * 4, ((y0 + y) * wide + x0 + w) * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = x - dx, sy = y - dy, o = ((y0 + y) * wide + x0 + x) * 4;
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) { dots.fill(0, o, o + 4); continue; }
    copy.copy(dots, o, (sy * w + sx) * 4, (sy * w + sx) * 4 + 4);
  }
}

/** Puts a painted sheet right by the first one. Gives { sheet, refused: [{ cell, what, fix }], found } */
export function mend(first, painting, cells) {
  const a = drawnOf(first), b = drawnOf(painting), t = layOver({ ...first, ...a }, { ...painting, ...b });
  const size = { wide: first.wide, high: first.high }, columns = first.wide / cells.wide, count = columns * (first.high / cells.high), refused = [];
  if (!t) return { refused: [{ cell: null, what: 'nothing is drawn on one of the two sheets', fix: 'Name the sheet that orc sheet drew, and the one painted over it.' }] };
  const dots = laidBack(painting, b, size, t), sheet = { ...size, dots, clear: true };
  for (let n = 0; n < count; n++) {
    const own = cellLook(first, cells, n), box = [(n % columns) * cells.wide, Math.floor(n / columns) * cells.high, cells.wide, cells.high];
    const solid = (s, dx = 0, dy = 0) => { const m = new Uint8Array(cells.wide * cells.high); for (let y = 0; y < cells.high; y++) for (let x = 0; x < cells.wide; x++) { const sx = x - dx, sy = y - dy; if (sx >= 0 && sy >= 0 && sx < cells.wide && sy < cells.high) m[y * cells.wide + x] = s.dots[((box[1] + sy) * s.wide + box[0] + sx) * 4 + 3] >= SOLID ? 1 : 0; } return m; };
    const want = solid(first);
    if (!own.drawn) {
      // the first sheet has nothing here: nor has the mended one
      for (let y = 0; y < cells.high; y++) dots.fill(0, ((box[1] + y) * size.wide + box[0]) * 4, ((box[1] + y) * size.wide + box[0] + cells.wide) * 4);
      continue;
    }
    const like = (m) => { let both = 0, either = 0; for (let i = 0; i < m.length; i++) { both += m[i] & want[i]; either += m[i] | want[i]; } return either ? both / either : 0; };
    let best = { dx: 0, dy: 0, like: -1 };
    for (let dy = -NUDGE; dy <= NUDGE; dy++) for (let dx = -NUDGE; dx <= NUDGE; dx++) { const l = like(solid(sheet, dx, dy)); if (l > best.like) best = { dx, dy, like: l }; }
    if (best.like < LIKE) {
      refused.push({ cell: n, what: `the painting covers only ${Math.round(best.like * 100)}% of what the first sheet has there, also moved by up to ${NUDGE} points`, fix: `Paint cell ${n} again over the figure of the first sheet, where it stands there. If the figure is meant to be other there, draw it anew with orc sheet.` });
      continue;
    }
    shifted(dots, size.wide, box, best.dx, best.dy);
    // on a ground that isn't clear, a colour near the ground's is lost by the key: where the first sheet has the figure, so has the painting
    if (b.ground) for (let y = 0; y < cells.high; y++) for (let x = 0; x < cells.wide; x++) {
      const o = ((box[1] + y) * size.wide + box[0] + x) * 4;
      if (first.dots[o + 3] > dots[o + 3]) dots[o + 3] = first.dots[o + 3];
    }
    // its feet back on the row where the first sheet has them
    const now = cellLook(sheet, cells, n);
    if (now.feet !== null && own.feet !== null && now.feet !== own.feet && Math.abs(now.feet - own.feet) <= 2) shifted(dots, size.wide, box, 0, own.feet - now.feet);
    // what reaches over the edge of its cell is cut there. Only solid points count: laying back blurs a little of the next cell's paint in
    let edges = 0;
    for (let y = 0; y < cells.high; y++) for (let x = 0; x < cells.wide; x++) if (!x || !y || x === cells.wide - 1 || y === cells.high - 1) {
      const o = ((box[1] + y) * size.wide + box[0] + x) * 4;
      if (dots[o + 3] >= SOLID) edges++;
      dots.fill(0, o, o + 4);
    }
    if (edges > (cells.wide + cells.high) / 4) refused.push({ cell: n, what: `the painting goes over the edge of its cell in ${edges} points`, fix: `Paint cell ${n} smaller, inside its cell, or draw the first sheet with larger cells (--cells) and paint over that.` });
  }
  return { sheet, refused, found: { scale: Number(t.scale.toFixed(4)), moved: [Number(t.x.toFixed(2)), Number(t.y.toFixed(2))], like: Number(t.like.toFixed(3)) } };
}

/** `orc sheet --mend PAINTED.png --like FIRST.png --cells WxH [--out FILE.png]`. */
export function mendFile(paintedName, firstName, cells, wanted) {
  const first = readSheet(firstName), painting = readSheet(paintedName);
  for (const [s, n] of [[first, firstName], [painting, paintedName]]) if (s.problem) return { verdict: 'fail', problems: [{ where: n, kind: 'file', what: s.problem, fix: 'Save it again as a PNG in colour, 8 bits a channel, not interlaced.' }], lines: [] };
  const size = sizeProblem(first, cells, firstName);
  if (size) return { verdict: 'fail', problems: [{ ...size, fix: `${firstName} is the sheet that orc sheet drew: name the size of its cells in --cells.` }], lines: [] };
  const out = wanted ?? `${paintedName.replace(/\.png$/i, '')}-mended.png`;
  if (fs.existsSync(path.resolve(out))) throw stopped(`${out} is there already, and orc sheet writes over nothing`, 'Name another file with --out, or take that one away first.', out);
  const { sheet, refused, found } = mend(first, painting, cells);
  const judged = refused.length ? null : checkSheet(sheet, cells, out), problems = [...refused.map((r) => ({ where: r.cell === null ? paintedName : `${paintedName}, cell ${r.cell}`, kind: 'refused', ...(r.cell !== null && { cell: r.cell }), what: r.what, fix: r.fix }))];
  // a colour that jumps from one cell to the next was painted so: that no laying back mends
  for (const p of judged?.problems ?? []) problems.push({ ...p, where: p.where.replace(out, paintedName), kind: p.kind === 'colour' ? 'refused' : p.kind, fix: p.kind === 'colour' ? `Paint it in the colours of the cell before it, and mend it again. ${p.fix.split('. ').slice(1).join('. ')}` : p.fix });
  if (problems.length) return { verdict: 'fail', file: out, written: null, ...found, problems, lines: [`${paintedName} lies over ${firstName} at ${found?.scale ?? '?'} times its size, moved by ${found?.moved?.join(', ') ?? '?'} points. Nothing was written.`] };
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(path.resolve(out), colourPng(sheet.wide, sheet.high, sheet.dots));
  return {
    verdict: 'pass', file: out, written: out, ...found, feet: judged.found.feet, hints: judged.hints, problems: [],
    lines: [`${out}: ${paintedName} laid back over ${firstName}: it was ${found.scale} times as large and moved by ${found.moved.join(', ')} points. Its ground is clear, and each cell stands where the first one has it, the feet on row ${judged.found.feet}.`],
    unchecked: ['whether the painting looks right, and whether the legs are still right after it: look at the sheet'],
  };
}
