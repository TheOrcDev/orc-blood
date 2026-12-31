// A model from the side, from the front and from above over a grid in metres, with its joints as numbered points: so that whoever writes `points`
// can read where they go. Drawn from the triangles alone, without the engine and without a browser: it has to be there when the figure's program refuses.
import { png } from './png.mjs';

/** Letters of five by seven dots, a row a number; only what stands on the picture. */
const LETTERS = {
  0: [14, 17, 19, 21, 25, 17, 14], 1: [4, 12, 4, 4, 4, 4, 14], 2: [14, 17, 1, 2, 4, 8, 31], 3: [31, 2, 4, 2, 1, 17, 14], 4: [2, 6, 10, 18, 31, 2, 2], 5: [31, 16, 30, 1, 1, 17, 14], 6: [6, 8, 16, 30, 17, 17, 14],
  7: [31, 1, 2, 4, 8, 8, 8], 8: [14, 17, 17, 14, 17, 17, 14], 9: [14, 17, 17, 15, 1, 2, 12], '.': [0, 0, 0, 0, 0, 12, 12], '-': [0, 0, 0, 31, 0, 0, 0], ' ': [0, 0, 0, 0, 0, 0, 0],
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], D: [28, 18, 17, 17, 17, 18, 28], E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16], I: [14, 4, 4, 4, 4, 4, 14], N: [17, 17, 25, 21, 19, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14], R: [30, 17, 17, 30, 20, 18, 17], S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4], V: [17, 17, 17, 17, 17, 10, 4], X: [17, 17, 10, 4, 10, 17, 17], Y: [17, 17, 17, 10, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31],
};
/** Which way each picture looks: what goes to the right, what goes up, and what comes nearer, each as the number of an axis and a sign. */
const VIEWS = [{ name: 'SIDE', right: [2, 1], up: [1, 1], near: [0, -1], across: 'Z', tall: 'Y' }, { name: 'FRONT', right: [0, 1], up: [1, 1], near: [2, 1], across: 'X', tall: 'Y' }, { name: 'ABOVE', right: [2, 1], up: [0, 1], near: [1, 1], across: 'Z', tall: 'X' }];
/** `MOST`: the longest side in dots. `WORK`: so many dots are looked at for triangles in all three pictures; a real skin needs a few millions, and one that lies over itself a thousand times
 *  would never come to an end. */
const EDGE = 84, MOST = 1100, WORK = 150e6;

/** A step of 1, 2 or 5 and noughts that gives about ten lines. */
export function gridStep(long) {
  const raw = long / 10, ten = 10 ** Math.floor(Math.log10(raw)), by = raw / ten;
  return (by < 1.5 ? 1 : by < 3.5 ? 2 : by < 7.5 ? 5 : 10) * ten;
}
const written = (x, step) => (Math.abs(x) < step / 1e6 ? '0' : x.toFixed(Math.max(0, -Math.floor(Math.log10(step) + 1e-9))));

/** `places`: three numbers a corner, metres, on the ground, front to +z. `corners`: three a triangle. `joints`: { up, at, name }, or none yet. `drawn`: where each joint
 *  stands in each of the three pictures. */
export function pointsPicture(places, corners, joints = []) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const grow = (x, k) => { lo[k] = Math.min(lo[k], x); hi[k] = Math.max(hi[k], x); };
  for (let i = 0; i < places.length; i++) grow(places[i], i % 3);
  // a point that lies far off is wrong, and has to be seen, too: up to half the body further out
  const size = hi.map((x, k) => x - lo[k]), long = Math.max(...size, 1e-6), limits = [0, 1, 2].map((k) => [lo[k] - long / 2, hi[k] + long / 2]);
  const inside = joints.map((j) => j.at.map((x, k) => Math.min(limits[k][1], Math.max(limits[k][0], x))));
  for (const at of inside) at.forEach(grow);
  let budget = WORK;
  const drawn = [];
  const step = gridStep(long), from = lo.map((x) => Math.floor(x / step + 0.001) * step), to = hi.map((x, k) => Math.max(Math.ceil(x / step - 0.001) * step, from[k] + step)), room = to.map((x, k) => x - from[k]);
  const scale = Math.min(MOST / Math.max(room[2], room[0], room[1]), 4000 / (room[2] + room[0])), px = room.map((x) => Math.round(x * scale));
  // the side and what is seen from above lie over each other, with one and the same Z
  const spots = [[EDGE, EDGE], [EDGE * 2 + px[2], EDGE], [EDGE, EDGE * 2 + px[1]]], width = EDGE * 3 + px[2] + px[0], height = EDGE * 3 + px[1] + px[0];
  const paper = new Uint8Array(width * height).fill(255), dot = (x, y, v) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < width && y < height) paper[y * width + x] = v; };
  const text = (words, x, y, big = 2, v = 0, halo = false) => {
    const all = [...String(words)];
    for (const round of halo ? [1, 0] : [0]) all.forEach((c, n) => (LETTERS[c] ?? LETTERS[' ']).forEach((row, r) => { for (let b = 0; b < 5; b++) if (row >> (4 - b) & 1) for (let i = -round * 2; i < big + round * 2; i++) for (let k = -round * 2; k < big + round * 2; k++) dot(x + (n * 6 + b) * big + i, y + r * big + k, round ? 255 : v); }));
  };
  VIEWS.forEach(({ name, right, up, near, across, tall }, n) => {
    const [left, top] = spots[n], w = px[right[0]], h = px[up[0]], deep = new Float32Array(w * h).fill(-Infinity), shade = new Uint8Array(w * h);
    const flat = (p, [k, way]) => (way > 0 ? p - from[k] : to[k] - p) * scale, spot = (at) => [flat(at[right[0]], right), h - flat(at[up[0]], up), at[near[0]] * near[1]];
    for (let t = 0; t + 2 < corners.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => { const i = corners[t + k] * 3; return spot([places[i], places[i + 1], places[i + 2]]); });
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (!Number.isFinite(area) || Math.abs(area) < 1e-9) continue;
      const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], (b[2] - a[2]) * scale, c[0] - a[0], c[1] - a[1], (c[2] - a[2]) * scale], nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, light = 150 + 75 * Math.abs(area) / (Math.hypot(nx, ny, area) || 1);
      const x0 = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]))), x1 = Math.min(w - 1, Math.max(a[0], b[0], c[0])), y0 = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]))), y1 = Math.min(h - 1, Math.max(a[1], b[1], c[1]));
      if (x1 < x0 || y1 < y0) continue;
      const looks = (x1 - x0 + 1) * (y1 - y0 + 1);
      if (!(looks <= budget)) continue;
      budget -= looks;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const q = ((c[1] - a[1]) * (x - a[0]) - (c[0] - a[0]) * (y - a[1])) / area, r = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / area;
        if (q < -1e-6 || r < -1e-6 || q + r > 1 + 1e-6) continue;
        const z = a[2] + q * (b[2] - a[2]) + r * (c[2] - a[2]);
        if (z > deep[y * w + x]) { deep[y * w + x] = z; shade[y * w + x] = light; }
      }
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (shade[y * w + x]) dot(left + x, top + y, shade[y * w + x]);
    // the grid lies over the body, darker there, so that a place in the middle of it can be read, too
    const line = (x, y, strong) => { const at = Math.round(y) * w + Math.round(x), body = shade[at]; dot(left + x, top + y, body ? body - (strong ? 70 : 34) : strong ? 120 : 214); };
    for (const [k, way, vertical, letter] of [[...right, true, across], [...up, false, tall]]) {
      const last = Math.round(room[k] / step);
      let free = -Infinity;
      for (let i = 0; i <= last; i++) {
        const v = from[k] + i * step, where = flat(v, [k, way]), strong = Math.abs(v) < step / 1e3, label = written(v, step);
        for (let s = 0; s < (vertical ? h : w); s++) line(vertical ? Math.min(w - 1, where) : s, vertical ? s : Math.min(h - 1, h - where), strong);
        // no number over another
        const at = vertical ? where - label.length * 6 : h - where - 6;
        if (vertical && at < free) continue;
        text(label, left + (vertical ? at : -10 - label.length * 12), top + (vertical ? h + 8 : at), 2, 70);
        if (vertical) free = at + label.length * 12 + 10;
      }
      text(letter, left + (vertical ? w / 2 - 5 : 6), top + (vertical ? h + 27 : 6), 2, 0, !vertical);
    }
    text(name, left, top - 34, 3);
    const spots2d = inside.map((at) => spot(at));
    drawn.push(spots2d.map(([x, y]) => [left + x, top + y]));
    joints.forEach((j, i) => { if (j.up < 0) return; const [a, b] = [spots2d[j.up], spots2d[i]], many = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])) + 1; for (let s = 0; s <= many; s++) for (const o of [0, 1]) dot(left + a[0] + (b[0] - a[0]) * s / many + o, top + a[1] + (b[1] - a[1]) * s / many, 40); });
    joints.forEach((_, i) => { const [x, y] = spots2d[i]; for (let r = -6; r <= 6; r++) for (let c = -6; c <= 6; c++) { const d = Math.hypot(r, c); if (d <= 6) dot(left + x + c, top + y + r, d <= 4 ? 0 : 255); } });
    // two joints in one place of the picture share it: 4 and 8 stand beside each other
    const taken = [];
    // from the front a whole back and tail lie in one place: what finds no room beside its point has its number in the other two
    joints.forEach((_, i) => { const [x, y] = spots2d[i], word = String(i + 1); let at = x + 9; for (const t of taken) if (Math.abs(t.y - y) < 16 && at < t.to && at + word.length * 12 > t.from) at = t.to + 4; if (n === 1 && at > x + 40) return; taken.push({ y, from: at, to: at + word.length * 12 }); text(word, left + at, top + y - 7, 2, 0, true); });
  });
  return { bytes: png(width, height, (x, y) => paper[y * width + x]), step, width, height, drawn };
}
/** The numbers of the picture in words: which joint each is, and where. */
export const pointsList = (joints) => joints.map((j, i) => `  ${String(i + 1).padStart(2)} ${j.name.padEnd(18)} ${j.at.map((x) => x.toFixed(3).padStart(8)).join(' ')}`);
