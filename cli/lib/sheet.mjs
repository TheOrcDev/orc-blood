// orc sheet: the pictures of a flat game, one PNG cut into cells of one size. --check judges a sheet that somebody drew or
// painted over, before a game is built round it: each finding names its cell and says what to do. Drawing a figure is in
// sheet_figure.mjs, --mend in sheet_mend.mjs, --ground in sheet_ground.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { dotsOf } from './png.mjs';
import { options, stopped } from './say.mjs';

export const help = `orc sheet FIGURE.glb --clip NAME [--count 8] [--cells 128x160] [--side right] [--out FILE.png] [--json]
  Draws a clip of a 3D figure flat, into a sheet for a flat game: --count cells of one size at even moments from its
  beginning, so that the last leads into the first, eight to a row. On clear ground, with the feet of every cell on one
  row, seen from its right (it looks to the right of the sheet), left, front or back. A foot that the clip sets into the
  ground is lifted onto it. The engine draws it, from so far away that it is nearly without depth. It says how many
  points a metre is and how many steps each cell stands, in the line for the game: kit.sheet(...).clip(...). It writes
  over no file: that may be painted over. Needs what orc model needs: orc doctor --install.
  In a game the file goes to assets/, as FIGURE-CLIP.png; elsewhere into the folder orc runs in.
orc sheet --mend PAINTED.png --like FIRST.png --cells WxH [--out FILE.png] [--json]
  Puts a sheet right that was painted over one of orc sheet, by hand or with any program: lays it back over FIRST, also
  when it grew or moved as a whole, clears its ground, also one that the painting filled, and sets each cell back where
  FIRST has it, the feet on their row. A cell that can't be put right is refused with its number: one that covers less
  than half of the figure in FIRST, also moved by up to 6 points, one that goes over its edge, or one whose colours jump
  from the cell before. Then nothing is written. Else it goes to PAINTED-mended.png, or --out.
orc sheet --check FILE.png --cells WxH [--json]
  Judges a sheet of a flat game: a PNG cut into cells of W by H points. Cells are counted from 0 at the top left, row by
  row, as kit.FlatSprite.cell counts them. For each cell it says what is wrong and what to do:
  - the sheet's size isn't a whole number of cells
  - the ground isn't clear: a PNG without transparency, or one that is filled nearly everywhere
  - a cell between drawn ones is empty. Empty cells at the end are only said
  - something touches the edge of its cell: there it is cut off, and the next cell shows through its edge
  - the feet stand lower than those of the other cells. Higher is only said: it may be a jump
  - a colour jumps from one cell to the next. A game tints and flashes a figure itself (kit.FlatSprite.tint, flash)
  It can't judge whether the legs are right: look at the sheet.
  A point counts as drawn from 16 of 255 on, as solid from 128. The feet stand on the lowest solid point of a cell.
orc sheet --ground FILE.png --cells WxH [--from N] [--json]
  The 16 squares of ground that kit.flat_ground lays, one for each set of neighbours: 1 above, 2 on the right, 4 below,
  8 on the left, added up, for each side where ground lies too. So 0 is a square alone and 15 one with ground all round.
  If FILE isn't there, it writes a guide there to draw over: four by four squares, each with its number, grass where the
  sky is above it and a dark rim at the other open sides. If it is there, it checks it: wherever two squares can lie
  side by side, what is drawn has to go on across their shared edge, in the middle half of it, and be solid up to it.
  A wrong edge is named with its cell and every cell it doesn't fit. --from N: the 16 begin at cell N, not 0.
  It can't judge the corners, where three or four squares meet: the 16 cases don't know what lies across a corner.
  WRONG makes it fail. LOOK may be meant so.`;

/** From here on a point is drawn, and from SOLID on something can stand on it. Out of 255. */
export const FAINT = 16, SOLID = 128;
/** Colours are counted in 4 steps a channel, so that light and shade on one colour stay one colour. */
const STEPS = 4;
/** A cell whose colours differ from the cell before by more than this share has another look. */
export const JUMP = 0.3;
/** So many findings of one kind are said, of the rest only how many there are. */
const MOST = 20;

/** `--cells 128x160`: the size of one cell, in points. */
export function cellsOf(text) {
  const m = /^(\d{1,5})x(\d{1,5})$/i.exec(text ?? ''), wide = Number(m?.[1]), high = Number(m?.[2]);
  if (!m || !wide || !high) throw stopped(`--cells ${text} is no size`, 'Give the size of one cell in points, wide x high, such as --cells 128x160.', 'orc sheet');
  return { wide, high };
}

/** The sheet as red, green, blue and how much is there, and whether its file can be clear at all. Throws for a file that
 *  isn't there; a file that can't be read comes back as `problem`. */
export function readSheet(file, shown = file) {
  let bytes;
  try { bytes = fs.readFileSync(path.resolve(file)); } catch { throw stopped(`there is no file ${shown}`, 'Name a .png that is there, from the folder that orc runs in.', shown); }
  try {
    const { wide, high, dots } = dotsOf(bytes, 8192 * 8192, 4);
    // the kind of picture stands in the head: 6 has transparency, 2 has none
    return { wide, high, dots, clear: bytes[25] === 6 };
  } catch (e) { return { problem: `it can't be read: ${e.message}` }; }
}

/** What is in one cell: how many points are drawn and where, which edges they touch, where its feet stand, and its colours. */
export function cellLook(sheet, cells, n) {
  const columns = sheet.wide / cells.wide, column = n % columns, row = Math.floor(n / columns), x0 = column * cells.wide, y0 = row * cells.high;
  let drawn = 0, left = cells.wide, top = cells.high, right = -1, bottom = -1, feet = -1;
  const edges = { top: 0, right: 0, bottom: 0, left: 0 }, weight = new Float64Array(STEPS ** 3), sums = new Float64Array(STEPS ** 3 * 3);
  for (let y = 0; y < cells.high; y++) for (let x = 0; x < cells.wide; x++) {
    const i = ((y0 + y) * sheet.wide + x0 + x) * 4, a = sheet.dots[i + 3];
    if (a < FAINT) continue;
    drawn++;
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
    if (a >= SOLID) feet = Math.max(feet, y);
    if (y === 0) edges.top++;
    if (y === cells.high - 1) edges.bottom++;
    if (x === 0) edges.left++;
    if (x === cells.wide - 1) edges.right++;
    const k = [0, 1, 2].reduce((s, c) => s * STEPS + Math.floor(sheet.dots[i + c] * STEPS / 256), 0), w = a / 255;
    weight[k] += w;
    for (let c = 0; c < 3; c++) sums[k * 3 + c] += sheet.dots[i + c] * w;
  }
  return { cell: n, column, row, drawn, box: drawn ? [left, top, right, bottom] : null, feet: feet < 0 ? null : feet, edges, weight, sums };
}

const hex = (look, k) => `#${[0, 1, 2].map((c) => Math.round(look.sums[k * 3 + c] / look.weight[k]).toString(16).padStart(2, '0')).join('')}`;
/** How much of its colour changed from cell `a` to cell `b`, 0 to 1, and which colour went and came most. */
export function colourJump(a, b) {
  const all = (l) => l.weight.reduce((s, w) => s + w, 0), ta = all(a), tb = all(b);
  if (!ta || !tb) return null;
  let share = 0, went = 0, came = 0, less = 0, more = 0;
  for (let k = 0; k < a.weight.length; k++) {
    const d = b.weight[k] / tb - a.weight[k] / ta;
    share += Math.abs(d) / 2;
    if (d < less) { less = d; went = k; }
    if (d > more) { more = d; came = k; }
  }
  return { share, went: less < 0 ? hex(a, went) : null, came: more > 0 ? hex(b, came) : null };
}

const points = (n) => `${n} point${n === 1 ? '' : 's'}`;
const and = (words) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0]);
const SIDES = { top: 'at the top', right: 'on the right', bottom: 'at the bottom', left: 'on the left' };

/** Keeps at least one clear point round what is drawn: how to move it there, or that it is too big for its cell. */
function roomFor({ box }, cells) {
  const [left, top, right, bottom] = box, ways = [];
  for (const [low, high, size, less, more, across] of [[left, right, cells.wide, 'left', 'right', 'wide'], [top, bottom, cells.high, 'up', 'down', 'high']]) {
    if (high - low + 1 > size - 2) ways.push(`draw it smaller: it is ${points(high - low + 1)} ${across}, and a cell of ${size} holds ${size - 2} with a clear point on each side`);
    else if (low < 1) ways.push(`move it ${more} by ${points(1 - low)}`);
    else if (high > size - 2) ways.push(`move it ${less} by ${points(high - size + 2)}`);
  }
  return ways;
}

/** A sheet that is no whole number of cells, or null. */
export function sizeProblem(sheet, cells, shown) {
  if (sheet.wide >= cells.wide && sheet.high >= cells.high && !(sheet.wide % cells.wide) && !(sheet.high % cells.high)) return null;
  const near = (size, cell) => Math.max(1, Math.round(size / cell)) * cell;
  return {
    where: shown, kind: 'size', what: `it is ${sheet.wide} x ${sheet.high} points, and that isn't a whole number of cells of ${cells.wide} x ${cells.high}`,
    fix: `Make the sheet ${near(sheet.wide, cells.wide)} x ${near(sheet.high, cells.high)} points, by adding or taking away clear ground at its right and its bottom, or name the size that its cells really have in --cells.`,
  };
}

/** The findings about one sheet. `cells`: { wide, high } of one cell. */
export function checkSheet(sheet, cells, shown) {
  const problems = [], hints = [], more = {}, said = {};
  const say = (list, kind, cell, what, fix) => {
    said[kind] = (said[kind] ?? 0) + 1;
    if (said[kind] > MOST) more[kind] = (more[kind] ?? 0) + 1;
    else list.push({ where: cell === null ? shown : `${shown}, cell ${cell}`, what, fix, kind, ...(cell !== null && { cell }) });
  };
  const found = { cells, columns: 0, rows: 0, drawn: 0, feet: null, looks: [] };
  // what is about the whole sheet first, then cell by cell
  const order = (list) => list.sort((a, b) => (a.cell ?? -1) - (b.cell ?? -1)), end = () => ({ problems: order(problems), hints: order(hints), more, found });
  const size = sizeProblem(sheet, cells, shown);
  if (size) { problems.push(size); return end(); }
  found.columns = sheet.wide / cells.wide;
  found.rows = sheet.high / cells.high;
  const count = found.columns * found.rows;
  let clear = 0;
  for (let i = 3; i < sheet.dots.length; i += 4) if (sheet.dots[i] < FAINT) clear++;
  if (!sheet.clear || clear < sheet.wide * sheet.high / 100) {
    say(problems, 'ground', null, sheet.clear ? `its ground isn't clear: only ${clear} of ${sheet.wide * sheet.high} points are` : 'its ground isn\'t clear: the PNG has no transparency, so every point of it is drawn',
      'Clear the ground round what is drawn, and save it as a PNG with transparency (RGBA). A game draws the sheet over its world, and there the ground would cover it.');
    return end();
  }
  const looks = Array.from({ length: count }, (_, n) => cellLook(sheet, cells, n)), drawn = looks.filter((l) => l.drawn);
  found.looks = looks.map(({ cell, column, row, drawn: d, box, feet }) => ({ cell, column, row, drawn: d, box, feet }));
  found.drawn = drawn.length;
  if (!drawn.length) {
    say(problems, 'empty', null, `nothing is drawn in any of its ${count} cells`, 'Draw the cells, or name the sheet that has them.');
    return end();
  }
  const last = drawn.at(-1).cell;
  for (const l of looks) if (!l.drawn && l.cell < last) say(problems, 'empty', l.cell, `it is empty, and cell ${last} after it is drawn`, 'Draw it: a clip that comes to it shows nothing for that long. Or move the cells after it one to the front, and count the clips anew.');
  if (last < count - 1) say(hints, 'empty', null, count - last === 2 ? `its last cell, ${last + 1}, is empty` : `its last ${count - 1 - last} cells, ${last + 1} to ${count - 1}, are empty`, 'If no clip comes to them, that is right. Else draw them.');
  for (const l of drawn) {
    const sides = Object.keys(SIDES).filter((s) => l.edges[s]);
    if (sides.length) say(problems, 'edge', l.cell, `what is drawn touches the edge of its cell ${and(sides.map((s) => SIDES[s]))}`, `${and(roomFor(l, cells)).replace(/^./, (c) => c.toUpperCase())}. A cell keeps at least one clear point along its edges: else it is cut off there, and the next cell shows through its edge.`);
  }
  // The feet stand where most cells have their lowest solid point, and of two lines as often the lower one.
  const often = new Map();
  for (const l of drawn) if (l.feet !== null) often.set(l.feet, (often.get(l.feet) ?? 0) + 1);
  const line = [...often].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? null;
  found.feet = line;
  for (const l of drawn) if (l.feet !== null && l.feet !== line) {
    const d = Math.abs(l.feet - line);
    if (l.feet > line) say(problems, 'feet', l.cell, `its feet stand ${points(d)} lower than those of the other cells: on row ${l.feet} of the cell, theirs on row ${line}`, `Move it up by ${points(d)}. Else it sinks into the ground where the game sets its feet.`);
    else say(hints, 'feet', l.cell, `its lowest point is ${points(d)} higher than the feet of the other cells: on row ${l.feet} of the cell, theirs on row ${line}`, `If it is in the air, as in a jump, that is right. Else move it down by ${points(d)}.`);
  }
  for (let n = 1; n < count; n++) {
    if (!looks[n].drawn || !looks[n - 1].drawn) continue;
    const jump = colourJump(looks[n - 1], looks[n]);
    if (jump && jump.share > JUMP) say(problems, 'colour', n, `${Math.round(jump.share * 100)}% of its colour is other than in cell ${n - 1}${jump.went && jump.came ? `: ${jump.went} went, and ${jump.came} came` : ''}`, `Paint it in the colours of cell ${n - 1}. A game makes a flash or another tint itself, out of one cell: kit.FlatSprite.tint and flash.`);
  }
  return end();
}

async function check(file, cells) {
  const sheet = readSheet(file);
  if (sheet.problem) return { verdict: 'fail', file, problems: [{ where: file, what: sheet.problem, fix: 'Save it again as a PNG in colour with transparency (RGBA), 8 bits a channel, not interlaced.', kind: 'file' }], lines: [] };
  const { problems, hints, more, found } = checkSheet(sheet, cells, file), { columns, rows, drawn, feet } = found;
  const lines = [columns ? `${file}: ${columns * rows} cells of ${cells.wide} x ${cells.high} points, ${columns} across and ${rows} down. ${drawn} drawn${feet === null ? '' : `, the feet on row ${feet} of each cell`}.` : `${file}: ${sheet.wide} x ${sheet.high} points.`];
  for (const [kind, n] of Object.entries(more)) lines.push(`${n} more cells have the same as the last "${kind}" finding.`);
  return {
    verdict: problems.length ? 'fail' : 'pass', file, size: { wide: sheet.wide, high: sheet.high }, ...found, more, problems, hints, lines,
    unchecked: ['whether the legs are right, and whether a clip moves well: look at the sheet itself', 'which cells belong to which clip: the game says that, with kit.Sheet.clip'],
  };
}

export async function sheet(argv) {
  const { named, plain } = options(argv, { check: true, ground: true, mend: true, like: true, cells: true, from: true, clip: true, count: true, side: true, out: true });
  const modes = ['check', 'ground', 'mend'].filter((k) => named[k] !== undefined);
  if (modes.length > 1) throw stopped(`--${modes[0]} and --${modes[1]} don't go together`, 'One of them at a time. More: orc help sheet', 'orc sheet');
  if (named.like !== undefined && named.mend === undefined) throw stopped('--like goes only with --mend', 'It names the sheet that orc sheet drew, which the painting was made over.', 'orc sheet');
  if (named.mend !== undefined) {
    if (plain.length) throw stopped(`orc sheet doesn't know what ${plain[0]} is for`, 'orc sheet --mend PAINTED.png --like FIRST.png --cells 128x160', 'orc sheet');
    if (named.like === undefined) throw stopped('--mend needs --like', 'Name the sheet that orc sheet drew and that was painted over: orc sheet --mend painted.png --like strider-walk.png --cells 128x160', 'orc sheet');
    if (!named.cells) throw stopped('--mend needs --cells', 'Say how big one cell of the first sheet is: --cells 128x160, as orc sheet drew it.', 'orc sheet');
    for (const k of ['from', 'clip', 'count', 'side']) if (named[k] !== undefined) throw stopped(`--${k} doesn't go with --mend`, 'Leave it out.', 'orc sheet');
    const { mendFile } = await import('./sheet_mend.mjs');
    return mendFile(named.mend, named.like, cellsOf(named.cells), named.out);
  }
  const drawing = ['clip', 'count', 'side', 'out'].filter((k) => named[k] !== undefined);
  if (plain.length > 1) throw stopped(`orc sheet draws one figure at a time, and here are ${plain.length} files`, 'One after the other: orc sheet figure.glb --clip Walk', 'orc sheet');
  if (plain.length && (named.check !== undefined || named.ground !== undefined)) throw stopped(`orc sheet doesn't know what ${plain[0]} is for`, 'Name the file after --check or --ground: orc sheet --check orc.png --cells 128x160', 'orc sheet');
  if (!plain.length && drawing.length) throw stopped(`--${drawing[0]} is for drawing a figure, and no figure is named`, 'Name its .glb first: orc sheet figure.glb --clip Walk', 'orc sheet');
  if (plain.length) {
    if (named.clip === undefined) throw stopped('orc sheet needs the clip to draw', `Name it: orc sheet ${plain[0]} --clip Walk. orc model ${plain[0]} says which clips it has.`, 'orc sheet');
    if (named.from !== undefined) throw stopped('--from goes only with --ground', 'It names the cell where the 16 squares of ground begin.', 'orc sheet');
    const count = named.count ?? '8', { SIDES, figureSheet } = await import('./sheet_figure.mjs'), side = named.side ?? 'right';
    if (!/^\d{1,3}$/.test(count) || Number(count) < 1 || Number(count) > 64) throw stopped(`--count ${count} is no number of cells from 1 to 64`, 'Say how many moments of the clip, such as --count 8.', 'orc sheet');
    if (!SIDES.includes(side)) throw stopped(`--side ${side} is no side`, `It is one of: ${SIDES.join(', ')}. From its right it looks to the right of the sheet.`, 'orc sheet');
    return figureSheet(plain[0], { clip: named.clip, count: Number(count), cells: cellsOf(named.cells ?? '128x160'), side, out: named.out });
  }
  if (named.from !== undefined && named.ground === undefined) throw stopped('--from goes only with --ground', 'It names the cell where the 16 squares of ground begin.', 'orc sheet');
  if (named.ground !== undefined) {
    if (!named.cells) throw stopped('--ground needs --cells', 'Say how big one square is, wide x high in points: orc sheet --ground tiles.png --cells 64x64', 'orc sheet');
    const from = named.from ?? '0';
    if (!/^\d{1,5}$/.test(from)) throw stopped(`--from ${from} is no cell`, 'Give the number of the cell where the 16 squares begin, counted from 0 at the top left: --from 16.', 'orc sheet');
    const { ground } = await import('./sheet_ground.mjs');
    return ground(named.ground, cellsOf(named.cells), Number(from));
  }
  if (named.check !== undefined) {
    if (!named.cells) throw stopped('--check needs --cells', 'Say how big one cell is, wide x high in points: orc sheet --check orc.png --cells 128x160', 'orc sheet');
    return check(named.check, cellsOf(named.cells));
  }
  throw stopped('orc sheet needs something to do', 'To draw a figure: orc sheet figure.glb --clip Walk. To put a painted one right: orc sheet --mend painted.png --like first.png --cells 128x160. To judge a sheet: orc sheet --check orc.png --cells 128x160. For ground: orc sheet --ground tiles.png --cells 64x64. More: orc help sheet', 'orc sheet');
}
