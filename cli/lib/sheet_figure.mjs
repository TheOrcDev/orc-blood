// orc sheet FIGURE.glb --clip NAME: a clip of a 3D figure drawn flat into a sheet, at even moments, on clear ground, seen from one side. The
// engine draws it, in the viewer of orc model, from so far away that near and far parts are nearly the same size. Each moment is drawn against
// a black and a white wall far behind it: what differs between the two is the wall, and how much shows through is how clear a point is.
import fs from 'node:fs';
import path from 'node:path';
import { hold, raised } from './clips.mjs';
import { numbered } from './figure.mjs';
import { readGlb } from './glb.mjs';
import { inLine } from './line.mjs';
import { FRONTS, asFigure, viewer } from './model.mjs';
import { colourPng, dotsOf } from './png.mjs';
import { findGame, short } from './project.mjs';
import { stopped } from './say.mjs';
import { SOLID, checkSheet } from './sheet.mjs';
import { Stage } from './stage.mjs';
import { HOME, PARTS, wrong } from './tools.mjs';

/** Where the eye is, from the figure: on its right it looks to the right of the sheet. As the viewer counts them. */
export const SIDES = ['right', 'left', 'front', 'back'];
/** Degrees. From so far that a part half a metre nearer is drawn half a hundredth larger. */
export const LENS = 1.2;
/** Each cell is drawn this many times as large each way, and its points taken together: soft edges, and a clear point is clear. */
const FINE = 4;
/** Cells on one row of the sheet; more begin another row. At most MOST of them. */
const ACROSS = 8, MOST = 64;
/** Steps a second, as the game counts them. */
const RATE = 60;

/** The moments of a clip `long` seconds long in `count` cells: from its beginning on, evenly, and the last leads into the first. */
export const momentsOf = (long, count) => Array.from({ length: count }, (_, k) => long * k / count);
/** How many steps of the game each cell stands, for kit.Sheet.clip: together as many as the clip is long. */
export const stepsOf = (long, count) => Array.from({ length: count }, (_, k) => Math.round((k + 1) * long * RATE / count) - Math.round(k * long * RATE / count));

/** Metres across, along the sheet, and into it, as seen from `side`. */
const AXES = { right: [2, 0], left: [2, 0], front: [0, 2], back: [0, 2] };

/** Where the eye looks from and how much a point is, in metres, so that the whole clip fits every cell, with its feet on one row. */
export function framing(all, cells, side, up = 0) {
  const [across] = AXES[side], lo = (k) => Math.min(...all.map((m) => m.lo[k])), hi = (k) => Math.max(...all.map((m) => m.hi[k]));
  // between two of the moments that were measured a limb reaches a little further
  const bottom = Math.min(0, lo(1) + up), top = hi(1) + up, left = lo(across), right = hi(across), room = 1.08, edge = Math.max(2, Math.round(Math.min(cells.wide, cells.high) * 0.04));
  const metre = Math.max((top - bottom) * room / (cells.high - 2 * edge), (right - left) * room / (cells.wide - 2 * edge));
  // the ground lies on the lower edge of row `feet`, as low as what goes below it allows
  const feet = cells.high - 1 - edge - Math.ceil(Math.max(0, -bottom) * room / metre), middle = [0, 0, 0];
  middle[across] = (left + right) / 2;
  middle[1] = (feet + 1 - cells.high / 2) * metre;
  const way = { right: [1, 0, 0], left: [-1, 0, 0], front: [0, 0, -1], back: [0, 0, 1] }[side], far = cells.high / 2 * metre / Math.tan(LENS / 2 * Math.PI / 180);
  return { metre, feet, middle, eye: middle.map((x, k) => x + way[k] * far) };
}

/** One cell out of four pictures that are FINE times as large: before the white wall and the black one, each with the figure and without. */
export function clearOut({ white, black, whiteWall, blackWall }, cells) {
  const out = Buffer.alloc(cells.wide * cells.high * 4), wide = cells.wide * FINE;
  for (let y = 0; y < cells.high; y++) for (let x = 0; x < cells.wide; x++) {
    let there = 0, r = 0, g = 0, b = 0;
    for (let v = 0; v < FINE; v++) for (let u = 0; u < FINE; u++) {
      const i = ((y * FINE + v) * wide + x * FINE + u) * 3;
      let through = 0;
      for (let c = 0; c < 3; c++) through += (white[i + c] - black[i + c]) / Math.max(1, whiteWall[i + c] - blackWall[i + c]) / 3;
      const a = Math.min(1, Math.max(0, 1 - through));
      if (a <= 0) continue;
      there += a;
      // what is there, less the black wall that shows through it
      r += black[i] - (1 - a) * blackWall[i]; g += black[i + 1] - (1 - a) * blackWall[i + 1]; b += black[i + 2] - (1 - a) * blackWall[i + 2];
    }
    const o = (y * cells.wide + x) * 4, a = Math.round(there * 255 / FINE / FINE);
    if (a < 4) continue;
    out[o] = Math.min(255, Math.max(0, Math.round(r / there)));
    out[o + 1] = Math.min(255, Math.max(0, Math.round(g / there)));
    out[o + 2] = Math.min(255, Math.max(0, Math.round(b / there)));
    out[o + 3] = a > 251 ? 255 : a;
  }
  return out;
}

/** The lowest row of a cell with a solid point, as orc sheet --check finds the feet, or null. */
function lowest(cell, cells) {
  for (let y = cells.high - 1; y >= 0; y--) for (let x = 0; x < cells.wide; x++) if (cell[(y * cells.wide + x) * 4 + 3] >= SOLID) return y;
  return null;
}

const fault = (what) => Object.assign(stopped(what, 'This is a fault of the engine and not of the figure. Bring its repository up to date.', 'the engine'), { engine: true });
const tell = (what, fix, where = 'the figure') => ({ verdict: 'fail', problems: [{ where, what, fix }], lines: [] });

/** `orc sheet FIGURE.glb --clip NAME [--count N] [--cells WxH] [--side right] [--out FILE]`. */
export async function figureSheet(name, { clip, count, cells, side, out: wanted }) {
  let game = null;
  try { game = findGame(); } catch { /* it may lie anywhere */ }
  const is = (f) => fs.existsSync(f) && fs.statSync(f).isFile(), here = path.resolve(name);
  const file = !is(here) && game && is(path.join(game, 'assets', name)) ? path.join(game, 'assets', name) : here;
  if (!is(file)) throw stopped(`there is no file ${name}`, 'Name a figure: a .glb file with bones, such as figure/files/strider.glb, or in a game below assets/.', name);
  const bytes = fs.readFileSync(file), stem = path.basename(file).replace(/\.glb$/i, ''), plain = clip.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'clip';
  const out = wanted ? path.resolve(wanted) : path.join(game ? path.join(game, 'assets') : process.cwd(), `${stem}-${plain}.png`), shown = wanted ?? (game ? short(game, out) : path.basename(out));
  if (fs.existsSync(out)) throw stopped(`${shown} is there already, and orc sheet writes over nothing: it may be painted over`, 'Name another file with --out, or take that one away first.', shown);
  let whole;
  try { whole = readGlb(bytes).json; } catch (e) { if (e.name !== 'Stopped') throw e; return tell(e.message, e.fix, name); }
  if (!whole.skins?.length) return tell(`${name} has no bones, and so no clips`, 'A sheet is drawn of a figure with clips. orc model says what a file has.', name);
  const missing = Object.keys(PARTS).map((p) => [PARTS[p].name, wrong(p)]).filter(([, w]) => w).map((x) => x.join(' ')).join(', ');
  if (missing) return { verdict: 'void', problems: [{ where: 'the engine', what: `it has to draw the figure, and there is missing: ${missing}`, fix: 'Run: orc doctor --install' }], lines: [] };

  return inLine(path.join(HOME, 'viewer'), 'orc sheet', async () => {
    const made = await viewer('figure'), figure = asFigure(made.module, bytes, whole);
    if (figure.no) return tell(figure.no.what, figure.no.fix);
    const names = figure.card.clips.map((c) => c.name), index = names.indexOf(clip);
    if (index < 0) return tell(`${name} has no clip ${clip}`, `It has: ${names.join(', ') || 'none'}. The name has to be written as there.`, name);
    let [all] = figure.moments(index, 1);
    if (!all?.length) return tell(`the engine finds nothing of the clip ${clip} to draw`, 'Look at the clip with: orc model FILE.glb --clip NAME');
    const up = figure.card.feetless ? raised([{ all }], figure.tall)[0].up ?? 0 : 0, long = all.at(-1).second;
    if (!(long > 0)) return tell(`the clip ${clip} lasts no time`, 'A sheet needs a clip that moves. For one picture, take --count 1 of a clip that does.');
    const view = framing(all, cells, side, up), seconds = momentsOf(long, count);
    const stage = await Stage.open(made.game, made.bytes, { width: cells.wide * FINE, height: cells.high * FINE, level: 'low', files: { 'figure.glb': numbered(bytes) } });
    try {
      const pose = (second, white, hidden = false) => ({ ...hold('clip', [SIDES.indexOf(side), white ? 1 : 0], [index, second], up), held: ['clip', 'flat', ...(hidden ? ['hide'] : [])] });
      // its own size and place first, as orc model has it: the clip was measured so
      const sized = hold('size', figure.feet, [Math.max(0, FRONTS.indexOf(figure.card.faces)), 0], figure.tall);
      // then the walls alone, and half a second at its first moment: what the clip fades in from is gone then
      const orders = [sized, pose(0, true, true), pose(0, false, true), ...Array.from({ length: 30 }, () => pose(seconds[0], true)), ...seconds.flatMap((s) => [pose(s, true), pose(s, true), pose(s, true), pose(s, false), pose(s, true)])];
      if (!stage.stands || !await stage.do('start', { seed: '1', level: 1, orders })) throw fault(`its viewer doesn't begin: ${(await stage.problems())[0]?.what ?? ''}`);
      await stage.do('go', 1);
      const shot = async () => {
        const seen = await stage.do('go', 1) && await stage.do('look', view.eye, view.middle, LENS) && await stage.do('draw');
        if (!seen || seen.problem) throw fault(`it can't draw the figure: ${seen?.problem ?? (await stage.problems())[0]?.what ?? 'no picture came'}`);
        const png = await stage.bare();
        return dotsOf(png, 8192 * 8192, 3).dots;
      };
      const whiteWall = await shot(), blackWall = await shot();
      for (let k = 0; k < 30; k++) await stage.do('go', 1);
      const columns = Math.min(count, ACROSS), rows = Math.ceil(count / ACROSS), wide = columns * cells.wide, sheet = Buffer.alloc(wide * rows * cells.high * 4);
      let moved = 0;
      const lifted = [];
      for (const [k] of seconds.entries()) {
        // two steps first, so that the moment before is gone from what is drawn between steps
        await stage.do('go', 1); await stage.do('go', 1);
        const white = await shot(), black = await shot(), again = await shot();
        // the same moment twice before the white wall: if the two differ, the figure still moved between them
        let most = 0;
        for (let i = 0; i < white.length; i++) most = Math.max(most, Math.abs(white[i] - again[i]));
        moved = Math.max(moved, most);
        const cell = clearOut({ white, black, whiteWall, blackWall }, cells), low = lowest(cell, cells), x0 = (k % columns) * cells.wide, y0 = Math.floor(k / columns) * cells.high;
        // a clip may set a foot a little into the ground, and the game sets every cell's feet on it: lifted onto it, as one would paint it
        const lift = low !== null && low > view.feet ? low - view.feet : 0;
        if (lift) lifted.push([k, lift]);
        for (let y = 0; y + lift < cells.high; y++) cell.copy(sheet, ((y0 + y) * wide + x0) * 4, (y + lift) * cells.wide * 4, (y + lift + 1) * cells.wide * 4);
      }
      const own = await stage.problems();
      if (own.length) throw fault(`it can't draw the figure: ${own[0].where ? `${own[0].where}: ` : ''}${own[0].what.split('\n')[0]}`);
      if (moved > 24) throw fault(`the figure still moved between two pictures of the same moment, by ${moved} of 255`);
      const drawn = { wide, high: rows * cells.high, dots: sheet, clear: true }, { problems, found } = checkSheet(drawn, cells, shown);
      // cells after the last moment stay empty; the check says so, and that is right here
      if (problems.length) return { verdict: 'fail', file: shown, problems: problems.map((p) => ({ ...p, fix: `This sheet was drawn by orc sheet itself. ${p.fix} Else give the cells more room with --cells.` })), lines: [] };
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, colourPng(drawn.wide, drawn.high, sheet));
      const perMetre = Number((1 / view.metre).toFixed(2)), steps = stepsOf(long, count), round = (x) => Number(x.toFixed(4));
      const forGame = `kit.sheet("${path.basename(out)}", ${cells.wide}, ${cells.high}, ${perMetre}).clip("${plain}", 0, [${steps.join(', ')}])`;
      return {
        verdict: 'pass', file: shown, clip, side, count, cells, columns, rows, seconds: seconds.map(round), long: round(long), steps, feet: found.feet, perMetre, forGame, lifted: lifted.map(([cell, points]) => ({ cell, points })),
        lines: [
          `${shown}: ${clip} of ${path.basename(file)} in ${count} cells of ${cells.wide} x ${cells.high}, ${columns} across and ${rows} down, seen from its ${side}. At ${seconds.map((s) => Number(s.toFixed(2))).join(', ')} s of ${Number(long.toFixed(2))}: the last leads into the first.`,
          `Its feet stand on row ${found.feet} of each cell, and a metre is ${perMetre} points. Each cell stands ${steps.join(', ')} steps.${lifted.length ? ` The clip sets a foot into the ground in ${lifted.length === 1 ? 'cell' : 'cells'} ${lifted.map(([k, d]) => `${k} (${d})`).join(', ')}: lifted by as many points onto it.` : ''}`,
          `For the game: ${forGame}`,
          'Paint over it if you like, then: orc sheet --check it.',
        ],
        unchecked: ['whether it looks right: look at the sheet. It is drawn plainly, in the light of the engine, and meant to be painted over'],
      };
    } finally { await stage.close(); }
  });
}
