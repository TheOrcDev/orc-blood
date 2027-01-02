// orc sheet --ground: the 16 squares that kit.flat_ground lays, one for each set of neighbours that are ground too. A guide to
// draw over, and a check of a drawn one: where two squares can lie side by side, what is drawn has to go on across their edge.
import fs from 'node:fs';
import path from 'node:path';
import { colourPng } from './png.mjs';
import { stopped } from './say.mjs';
import { SOLID, readSheet, sizeProblem } from './sheet.mjs';

/** What kit.flat_ground adds to its first cell when there is ground on that side too. */
export const ABOVE = 1, RIGHT = 2, BELOW = 4, LEFT = 8;
const SIDES = [[ABOVE, 'above'], [RIGHT, 'on the right'], [BELOW, 'below'], [LEFT, 'on the left']];
/** Ground on these sides, in words: 0 is a square alone, 15 one with ground all round. */
export const neighbours = (k) => (k ? SIDES.filter(([bit]) => k & bit).map(([, w]) => w).join(', ') : 'none');

// The guide: earth, with grass where the sky is above it and a dark rim at the other open sides, and its number in the middle.
const EARTH = [138, 90, 52], GRASS = [88, 168, 60], RIM = [74, 46, 26], NUMBER = [240, 224, 192];
const DIGITS = ['111101101101111', '010110010010111', '111001111100111', '111001111001111', '101101111001001', '111100111001111', '111100111101111', '111001001001001', '111101111101111', '111101111001111'];

/** A sheet of `columns` cells across, the 16 squares from cell `from` on, numbered as kit.flat_ground counts them. */
export function guide(cells, from = 0, columns = 4) {
  const { wide: w, high: h } = cells, rows = Math.ceil((from + 16) / columns), all = columns * w, dots = Buffer.alloc(all * rows * h * 4);
  const put = (n, x, y, [r, g, b]) => { const i = ((Math.floor(n / columns) * h + y) * all + (n % columns) * w + x) * 4; dots[i] = r; dots[i + 1] = g; dots[i + 2] = b; dots[i + 3] = 255; };
  const band = Math.max(1, Math.round(Math.min(w, h) / 8)), size = Math.max(1, Math.floor(Math.min(w, h) / 16));
  for (let k = 0; k < 16; k++) {
    const n = from + k;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const open = (bit) => !(k & bit);
      const colour = open(ABOVE) && y < band ? GRASS : (open(BELOW) && y >= h - band) || (open(LEFT) && x < band) || (open(RIGHT) && x >= w - band) ? RIM : EARTH;
      put(n, x, y, colour);
    }
    const text = String(k), long = text.length * 4 - 1;
    if (long * size > w - 2 * band - 2 || 5 * size > h - 2 * band - 2) continue;
    const x0 = Math.floor((w - long * size) / 2), y0 = Math.floor((h - 5 * size) / 2);
    for (const [d, c] of [...text].entries()) for (let p = 0; p < 15; p++) if (DIGITS[c][p] === '1') {
      for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) put(n, x0 + (d * 4 + p % 3) * size + dx, y0 + Math.floor(p / 3) * size + dy, NUMBER);
    }
  }
  return { wide: all, high: rows * h, dots, clear: true };
}

/** The points along one side of cell n, `deep` lines in from its edge, each [red, green, blue, how much is there]. */
function line(sheet, cells, n, side, deep) {
  const columns = sheet.wide / cells.wide, x0 = (n % columns) * cells.wide, y0 = Math.floor(n / columns) * cells.high, out = [];
  const across = side === ABOVE || side === BELOW, long = across ? cells.wide : cells.high;
  for (let i = 0; i < long; i++) {
    const x = across ? i : side === LEFT ? deep : cells.wide - 1 - deep, y = across ? (side === ABOVE ? deep : cells.high - 1 - deep) : i;
    const at = ((y0 + y) * sheet.wide + x0 + x) * 4;
    out.push([...sheet.dots.subarray(at, at + 4)]);
  }
  return out;
}
/** How far two points are apart, 0 to 255: their colours as far as they are there, and how much of each is there. */
const apart = (p, q) => ([0, 1, 2].reduce((s, c) => s + Math.abs(p[c] * p[3] - q[c] * q[3]) / 255, 0) + Math.abs(p[3] - q[3])) / 4;
const mean = (a, b, from, to) => { let s = 0; for (let i = from; i < to; i++) s += apart(a[i], b[i]); return s / (to - from); };

/** Across a shared edge, colours may differ by as much as they do from line to line inside the squares, twice over, and this. */
export const GIVE = 24;

/** The findings about a drawn ground sheet whose 16 squares begin at cell `from`. */
export function checkGround(sheet, cells, from, shown) {
  const problems = [], count = (sheet.wide / cells.wide) * (sheet.high / cells.high), where = (k) => `${shown}, cell ${from + k}`;
  if (from + 16 > count) return { problems: [{ where: shown, kind: 'size', what: `it has ${count} cells of ${cells.wide} x ${cells.high}, and the 16 squares from cell ${from} on need ${from + 16}`, fix: 'Draw all 16, or name the cell where they begin in --from.' }], pairs: 0 };
  // what lies next to ground has to be ground up to its edge, or a gap shows between two squares
  for (let k = 0; k < 16; k++) for (const [bit, words] of SIDES) {
    if (!(k & bit)) continue;
    const clear = line(sheet, cells, from + k, bit, 0).filter((p) => p[3] < SOLID).length;
    if (clear) problems.push({ where: where(k), cell: from + k, kind: 'gap', what: `${clear} points along its edge ${words} are not solid, and there lies ground too (case ${k}: ground ${neighbours(k)})`, fix: `Draw it solid up to that edge: else the sky shows between it and the square ${words}.` });
  }
  // Only the middle half of an edge is compared: towards its corners the square across the corner has its say too, and the 16 cases don't know it.
  const failed = [];
  let pairs = 0;
  for (const [first, second, long] of [[RIGHT, LEFT, cells.high], [BELOW, ABOVE, cells.wide]]) {
    const from4 = Math.floor(long / 4), to4 = Math.ceil(long * 3 / 4);
    for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) {
      if (!(a & first) || !(b & second)) continue;
      pairs++;
      const [ea, eb] = [[a, first], [b, second]].map(([k, side]) => [0, 1, 2].map((deep) => line(sheet, cells, from + k, side, deep)));
      const joint = mean(ea[0], eb[0], from4, to4), inside = (mean(ea[1], ea[2], from4, to4) + mean(eb[1], eb[2], from4, to4)) / 2;
      if (joint > inside * 2 + GIVE) failed.push({ a, b, first, second, joint, inside });
    }
  }
  // An edge that fits none of the squares beside it is the one that is wrong; of a pair that alone doesn't fit, both are named.
  const tally = new Map(), key = (k, side) => `${k} ${side}`;
  for (const f of failed) for (const [k, side] of [[f.a, f.first], [f.b, f.second]]) tally.set(key(k, side), (tally.get(key(k, side)) ?? 0) + 1);
  const blamed = new Map();
  for (const f of failed) {
    const ta = tally.get(key(f.a, f.first)), tb = tally.get(key(f.b, f.second));
    const [k, side, other, otherSide] = ta >= tb ? [f.a, f.first, f.b, f.second] : [f.b, f.second, f.a, f.first];
    const it = blamed.get(key(k, side)) ?? { k, side, otherSide, others: [], worst: 0, inside: 0 };
    it.others.push(other);
    if (f.joint > it.worst) { it.worst = f.joint; it.inside = f.inside; }
    blamed.set(key(k, side), it);
  }
  const words = Object.fromEntries(SIDES), opposite = { [ABOVE]: 'top', [RIGHT]: 'right', [BELOW]: 'bottom', [LEFT]: 'left' };
  for (const { k, side, otherSide, others, worst, inside } of [...blamed.values()].sort((x, y) => x.k - y.k || x.side - y.side)) {
    const them = others.sort((x, y) => x - y).map((o) => from + o), many = them.length > 1;
    problems.push({
      where: where(k), cell: from + k, kind: 'edge', with: them,
      what: `its ${opposite[side]} edge doesn't go on into the ${opposite[otherSide]} edge of cell${many ? 's' : ''} ${them.join(', ')}, which can lie ${words[side]} of it: along the middle of that edge the colours differ by ${Math.round(worst)} of 255, and inside the squares by ${Math.round(inside)} from line to line`,
      fix: `Draw the ${opposite[side]} edge of cell ${from + k} so that it goes on into the ${opposite[otherSide]} edge of ${many ? 'those cells' : `cell ${them[0]}`}, as if the two were one picture.`,
    });
  }
  return { problems: problems.sort((x, y) => x.cell - y.cell), pairs };
}

/** `orc sheet --ground FILE --cells WxH [--from N]`: checks FILE, or writes a guide there when there is none. */
export function ground(file, cells, from) {
  const whole = path.resolve(file);
  if (!fs.existsSync(whole)) {
    const g = guide(cells, from);
    try { fs.mkdirSync(path.dirname(whole), { recursive: true }); fs.writeFileSync(whole, colourPng(g.wide, g.high, g.dots)); } catch (e) { throw stopped(`orc can't write ${file} (${e.code})`, 'Name a file in a folder that may be written to.', file); }
    return {
      verdict: 'pass', file, written: file, cells, from, lines: [
        `${file} wasn't there, so it is a guide now: the 16 squares of kit.flat_ground, cells ${from} to ${from + 15}, ${g.wide} x ${g.high} points. Each square bears its number: ground lies too on its sides 1 above, 2 on the right, 4 below, 8 on the left, added up.`,
        'Draw over it, keep the cells where they are, and run the same command again: then it checks that the squares fit each other.',
      ],
    };
  }
  const sheet = readSheet(file);
  if (sheet.problem) return { verdict: 'fail', file, problems: [{ where: file, kind: 'file', what: sheet.problem, fix: 'Save it again as a PNG in colour, 8 bits a channel, not interlaced.' }], lines: [] };
  const size = sizeProblem(sheet, cells, file);
  if (size) return { verdict: 'fail', file, problems: [size], lines: [] };
  const { problems, pairs } = checkGround(sheet, cells, from, file);
  return {
    verdict: problems.length ? 'fail' : 'pass', file, cells, from, pairs, problems,
    lines: [`${file}: the 16 squares of kit.flat_ground, cells ${from} to ${from + 15}, of ${cells.wide} x ${cells.high} points. ${pairs} shared edges compared, the middle half of each.`],
    unchecked: ['the corners, where three or four squares meet: which square lies across a corner the 16 cases don\'t know', 'the open edges, against the sky: nothing lies beside them', 'whether it looks like ground: look at it, and at a level built of it'],
  };
}
